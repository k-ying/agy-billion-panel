import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildDefaultAntigravityBiliConfig, resolvePaths, sanitizeSettings, writeJsonAtomic } from './config.mjs';

const NPM_REGISTRY_LATEST_URL = 'https://registry.npmjs.org/billion-context/latest';
const UPDATE_CHECK_TTL_MS = 10 * 60 * 1000;
const MAX_JOB_LOG_LINES = 120;
const VALID_VERSION_RE = /^(?:latest|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

export function parseSemver(raw) {
  const cleaned = String(raw || '').trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || '',
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export function validateInstallTargetVersion(raw = 'latest') {
  const candidate = String(raw || 'latest').trim();
  if (!VALID_VERSION_RE.test(candidate)) {
    throw new Error(`Invalid target version: ${candidate}`);
  }
  return candidate;
}

function buildCandidateBinDirs({ biliPrefixDir, env = process.env, execPath = process.execPath, homeDir }) {
  const dirs = [];
  const push = (dir) => {
    if (!dir) return;
    if (!dirs.includes(dir)) dirs.push(dir);
  };

  if (biliPrefixDir) {
    push(join(biliPrefixDir, 'bin'));
    if (process.platform === 'win32') push(biliPrefixDir);
  }
  if (execPath) push(dirname(execPath));
  if (homeDir) {
    push(join(homeDir, '.local', 'bin'));
    push(join(homeDir, '.npm-global', 'bin'));
  }
  if (process.platform !== 'win32') {
    push('/opt/homebrew/bin');
    push('/usr/local/bin');
    push('/usr/bin');
    push('/bin');
  }
  const envPath = String(env?.PATH || '');
  const sep = process.platform === 'win32' ? ';' : ':';
  for (const part of envPath.split(sep)) {
    if (part.trim()) push(part.trim());
  }
  return dirs;
}

export function findExecutable(name, candidateDirs, platform = process.platform) {
  const names = platform === 'win32' ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  for (const dir of candidateDirs) {
    for (const fileName of names) {
      const fullPath = join(dir, fileName);
      if (existsSync(fullPath)) return fullPath;
    }
  }
  return '';
}

export function readBiliPackageVersionFromBin(binPath) {
  if (!binPath || !existsSync(binPath)) return '';
  try {
    const resolved = realpathSync(binPath);
    let cur = dirname(resolved);
    for (let i = 0; i < 4; i += 1) {
      const pkgPath = join(cur, 'package.json');
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        if (pkg?.name === 'billion-context' && typeof pkg?.version === 'string') {
          return pkg.version.trim();
        }
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {
    // ignore
  }
  return '';
}

function readBiliVersionViaCli(biliBin, nodeBin, env) {
  return new Promise((resolveVersion) => {
    const cmd = nodeBin && process.platform !== 'win32' ? nodeBin : biliBin;
    const args = cmd === nodeBin ? [biliBin, '--version'] : ['--version'];
    execFile(cmd, args, { env, timeout: 4000 }, (err, stdout, stderr) => {
      if (err) {
        resolveVersion('');
        return;
      }
      const text = `${stdout || ''} ${stderr || ''}`;
      const match = text.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
      resolveVersion(match ? match[1] : '');
    });
  });
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

export function createBiliManager({
  getSettings,
  fetchImpl = globalThis.fetch,
  spawnImpl = spawn,
  platform = process.platform,
  env = process.env,
  execPath = process.execPath,
} = {}) {
  let latestCache = { checkedAt: 0, latestVersion: '', publishedAt: '', error: '' };
  let activeChild = null;
  let job = {
    state: 'idle', // idle | running | succeeded | failed
    action: '',
    targetVersion: '',
    startedAt: 0,
    finishedAt: 0,
    exitCode: null,
    error: '',
    logs: [],
  };

  const appendJobLogs = (chunk) => {
    const lines = String(chunk || '')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trimEnd())
      .filter(Boolean);
    if (!lines.length) return;
    job.logs.push(...lines);
    if (job.logs.length > MAX_JOB_LOG_LINES) {
      job.logs = job.logs.slice(-MAX_JOB_LOG_LINES);
    }
  };

  const getRuntimeContext = () => {
    const settings = sanitizeSettings(typeof getSettings === 'function' ? getSettings() : undefined);
    const paths = resolvePaths({ settings, platform, env });
    const binDirs = buildCandidateBinDirs({
      biliPrefixDir: paths.biliPrefixDir,
      env,
      execPath,
      homeDir: paths.homeDir,
    });
    const sep = platform === 'win32' ? ';' : ':';
    const augmentedEnv = {
      ...env,
      PATH: binDirs.join(sep),
    };
    const biliBin = findExecutable('bili', binDirs, platform);
    const npmBin = findExecutable('npm', binDirs, platform);
    const nodeBin = existsSync(execPath) ? execPath : findExecutable('node', binDirs, platform);

    return { settings, paths, binDirs, augmentedEnv, biliBin, npmBin, nodeBin };
  };

  const fetchHealth = async (biliBase, timeoutMs = 1500) => {
    try {
      const res = await fetchImpl(`${biliBase}/__bili/health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  const fetchStatus = async (biliBase, timeoutMs = 1500) => {
    try {
      const res = await fetchImpl(`${biliBase}/__bili/status`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };

  async function checkLatestVersion({ force = false } = {}) {
    const now = Date.now();
    if (!force && latestCache.latestVersion && now - latestCache.checkedAt < UPDATE_CHECK_TTL_MS) {
      return { ...latestCache, cached: true };
    }
    try {
      const res = await fetchImpl(NPM_REGISTRY_LATEST_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`npm registry HTTP ${res.status}`);
      const data = await res.json();
      const latestVersion = String(data?.version || '').trim();
      if (!latestVersion) throw new Error('Missing version in npm registry response');
      latestCache = {
        checkedAt: Date.now(),
        latestVersion,
        publishedAt: String(data?.time || ''),
        error: '',
      };
      return { ...latestCache, cached: false };
    } catch (err) {
      latestCache = {
        checkedAt: Date.now(),
        latestVersion: latestCache.latestVersion || '',
        publishedAt: latestCache.publishedAt || '',
        error: err?.message || 'Update check failed',
      };
      return { ...latestCache, cached: false };
    }
  }

  async function getInfo({ checkUpdates = false } = {}) {
    const { paths, augmentedEnv, biliBin, npmBin, nodeBin } = getRuntimeContext();
    let installedVersion = readBiliPackageVersionFromBin(biliBin);
    if (!installedVersion && biliBin) {
      installedVersion = await readBiliVersionViaCli(biliBin, nodeBin, augmentedEnv);
    }

    const [health, status] = await Promise.all([
      fetchHealth(paths.biliBase),
      fetchStatus(paths.biliBase),
    ]);

    if (checkUpdates) {
      await checkLatestVersion({ force: true });
    }

    const runningVersion = String(status?.version || health?.version || '').trim();
    const running = Boolean(health?.ok || status);
    const updateAvailable = Boolean(
      installedVersion &&
        latestCache.latestVersion &&
        compareSemver(latestCache.latestVersion, installedVersion) > 0
    );
    const restartRequired = Boolean(
      running && installedVersion && runningVersion && installedVersion !== runningVersion
    );

    const managedPid = (() => {
      try {
        if (!existsSync(paths.biliPidPath)) return 0;
        const n = Number(readFileSync(paths.biliPidPath, 'utf8').trim());
        return Number.isInteger(n) && n > 0 && isPidAlive(n) ? n : 0;
      } catch {
        return 0;
      }
    })();

    return {
      installed: Boolean(biliBin),
      installedVersion,
      biliBin,
      npmBin,
      nodeBin,
      prefixDir: paths.biliPrefixDir,
      configPath: existsSync(paths.biliConfigPath)
        ? paths.biliConfigPath
        : existsSync(paths.biliLegacyConfigPath)
          ? paths.biliLegacyConfigPath
          : paths.biliConfigPath,
      hasAntigravityConfig: existsSync(paths.biliConfigPath),
      sessionsDir: paths.biliSessionsDir,
      logPath: paths.biliLogPath,
      proxyBase: paths.biliBase,
      running,
      runningVersion,
      runningPid: Number(health?.pid || managedPid || 0),
      managedPid,
      inFlight: Number(status?.inFlight || 0),
      latestVersion: latestCache.latestVersion,
      latestCheckedAt: latestCache.checkedAt,
      latestError: latestCache.error,
      updateAvailable,
      restartRequired,
      job: getJob(),
    };
  }

  function getJob() {
    return {
      ...job,
      logs: job.logs.slice(),
    };
  }

  function startInstallOrUpdate({ version = 'latest', action = 'install' } = {}) {
    if (job.state === 'running' && activeChild) {
      return { ok: true, alreadyRunning: true, job: getJob() };
    }

    const targetVersion = validateInstallTargetVersion(version);
    const { paths, augmentedEnv, npmBin } = getRuntimeContext();
    if (!npmBin) {
      return {
        ok: false,
        error: '未找到 npm 可执行文件，请先安装 Node.js / npm。',
        job: getJob(),
      };
    }

    mkdirSync(paths.biliPrefixDir, { recursive: true });
    const pkgSpec = `billion-context@${targetVersion}`;
    const args = ['install', '-g', pkgSpec, '--prefix', paths.biliPrefixDir, '--no-fund', '--no-audit'];

    job = {
      state: 'running',
      action: action === 'update' ? 'update' : 'install',
      targetVersion,
      startedAt: Date.now(),
      finishedAt: 0,
      exitCode: null,
      error: '',
      logs: [`$ npm ${args.join(' ')}`],
    };

    try {
      const child = spawnImpl(npmBin, args, {
        env: augmentedEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
      });
      activeChild = child;

      child.stdout?.on('data', appendJobLogs);
      child.stderr?.on('data', appendJobLogs);

      child.once('error', (err) => {
        activeChild = null;
        job.state = 'failed';
        job.finishedAt = Date.now();
        job.error = err?.message || 'Failed to spawn npm';
        appendJobLogs(`ERROR: ${job.error}`);
      });

      child.once('close', (code) => {
        activeChild = null;
        job.exitCode = code;
        job.finishedAt = Date.now();
        if (code === 0) {
          job.state = 'succeeded';
          job.error = '';
          appendJobLogs('Done.');
        } else {
          job.state = 'failed';
          job.error = `npm exited with code ${code}`;
          appendJobLogs(`FAILED: ${job.error}`);
        }
      });

      return { ok: true, alreadyRunning: false, job: getJob() };
    } catch (err) {
      activeChild = null;
      job.state = 'failed';
      job.finishedAt = Date.now();
      job.error = err?.message || 'Unable to run npm';
      appendJobLogs(`ERROR: ${job.error}`);
      return { ok: false, error: job.error, job: getJob() };
    }
  }

  function initDefaultConfig({ overwrite = false } = {}) {
    const { paths } = getRuntimeContext();
    if (existsSync(paths.biliConfigPath) && !overwrite) {
      return {
        ok: true,
        created: false,
        path: paths.biliConfigPath,
        message: '配置文件已存在，保留原配置。',
      };
    }
    writeJsonAtomic(paths.biliConfigPath, buildDefaultAntigravityBiliConfig());
    return {
      ok: true,
      created: true,
      path: paths.biliConfigPath,
      message: '已生成默认 Antigravity 专属配置文件。',
    };
  }

  async function startProxy() {
    const { settings, paths, augmentedEnv, biliBin, nodeBin } = getRuntimeContext();
    const existing = await fetchHealth(paths.biliBase, 1000);
    if (existing?.ok) {
      return { ok: true, alreadyRunning: true, pid: Number(existing.pid || 0) };
    }
    if (!biliBin) {
      return { ok: false, error: '尚未安装 billion-context (bili)，请先点击安装。' };
    }

    mkdirSync(paths.biliSessionsDir, { recursive: true });
    mkdirSync(paths.biliStateDir, { recursive: true });
    if (!existsSync(paths.biliConfigPath)) {
      initDefaultConfig({ overwrite: false });
    }

    const stdoutFd = openSync(paths.biliStdoutLogPath, 'a');
    let child;
    try {
      const cmd = nodeBin && platform !== 'win32' ? nodeBin : biliBin;
      const args =
        cmd === nodeBin
          ? [biliBin, 'start', '--host', settings.biliHost, '--port', String(settings.biliPort)]
          : ['start', '--host', settings.biliHost, '--port', String(settings.biliPort)];

      child = spawnImpl(cmd, args, {
        detached: true,
        stdio: ['ignore', stdoutFd, stdoutFd],
        shell: false,
        env: {
          ...augmentedEnv,
          BILI_CONFIG_FILE: paths.biliConfigPath,
          BILI_SESSIONS_DIR: paths.biliSessionsDir,
          ACP_LOG_FILE: paths.biliLogPath,
        },
      });
      child.unref();
    } finally {
      closeSync(stdoutFd);
    }

    if (child?.pid) {
      writeFileSync(paths.biliPidPath, `${child.pid}\n`, 'utf8');
    }

    for (let i = 0; i < 30; i += 1) {
      const health = await fetchHealth(paths.biliBase, 500);
      if (health?.ok) {
        return { ok: true, alreadyRunning: false, pid: Number(health.pid || child?.pid || 0) };
      }
      await sleep(120);
    }

    return { ok: false, error: '代理进程已拉起，但健康检查超时，请查看日志。' };
  }

  async function stopProxy() {
    const { paths } = getRuntimeContext();
    const health = await fetchHealth(paths.biliBase, 1000);
    let pid = Number(health?.pid || 0);
    if (!pid && existsSync(paths.biliPidPath)) {
      const raw = Number(readFileSync(paths.biliPidPath, 'utf8').trim());
      if (Number.isInteger(raw) && raw > 0) pid = raw;
    }

    if (!pid || !isPidAlive(pid)) {
      try {
        if (existsSync(paths.biliPidPath)) unlinkSync(paths.biliPidPath);
      } catch {
        // ignore
      }
      return { ok: true, stopped: false, message: '代理未运行。' };
    }

    try {
      process.kill(pid, 'SIGTERM');
    } catch (err) {
      return { ok: false, error: `无法停止进程 ${pid}: ${err?.message || 'unknown'}` };
    }

    for (let i = 0; i < 25; i += 1) {
      if (!isPidAlive(pid)) break;
      await sleep(100);
    }

    if (isPidAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // ignore
      }
    }

    try {
      if (existsSync(paths.biliPidPath)) unlinkSync(paths.biliPidPath);
    } catch {
      // ignore
    }

    return { ok: true, stopped: true, pid };
  }

  async function restartProxy({ force = false } = {}) {
    const { paths } = getRuntimeContext();
    const status = await fetchStatus(paths.biliBase, 1000);
    if (!force && Number(status?.inFlight || 0) > 0) {
      return {
        ok: false,
        busy: true,
        inFlight: Number(status.inFlight),
        error: `当前有 ${status.inFlight} 个进行中的模型请求，请等待完成或选择强制重启。`,
      };
    }
    const stopRes = await stopProxy();
    if (!stopRes.ok) return stopRes;
    await sleep(150);
    return startProxy();
  }

  return {
    getInfo,
    getJob,
    checkLatestVersion,
    startInstallOrUpdate,
    initDefaultConfig,
    startProxy,
    stopProxy,
    restartProxy,
  };
}
