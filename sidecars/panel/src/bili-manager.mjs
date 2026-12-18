import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { buildDefaultAntigravityBiliConfig, resolvePaths, sanitizeSettings, writeJsonAtomic } from './config.mjs';
import {
  buildCandidateBinDirs,
  buildCommandInvocation,
  findExecutable,
  isNodeBinaryPath,
  isWindowsBatchFile,
  mergeEnvWithPath,
  readBiliPackageInfo,
  resolveNodeExecutable,
  resolveNpmCliScript,
} from './platform-utils.mjs';

export { findExecutable };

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

export function readBiliPackageVersionFromBin(binPath, { biliPrefixDir = '' } = {}) {
  return readBiliPackageInfo({ biliBin: binPath, biliPrefixDir }).version;
}

function buildNodeChildEnv(baseEnv, nodeBin, platform) {
  const next = { ...(baseEnv || {}) };
  if (nodeBin && !isNodeBinaryPath(nodeBin, platform)) {
    next.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete next.ELECTRON_RUN_AS_NODE;
  }
  return next;
}

function readBiliVersionViaCli({ biliBin, biliEntryScript, nodeBin, env, platform }) {
  return new Promise((resolveVersion) => {
    let invocation;
    let execEnv = env;
    if (nodeBin && biliEntryScript) {
      invocation = {
        command: nodeBin,
        args: [biliEntryScript, '--version'],
        options: { shell: false, windowsHide: true },
      };
      execEnv = buildNodeChildEnv(env, nodeBin, platform);
    } else if (nodeBin && platform !== 'win32' && biliBin) {
      invocation = {
        command: nodeBin,
        args: [biliBin, '--version'],
        options: { shell: false, windowsHide: true },
      };
      execEnv = buildNodeChildEnv(env, nodeBin, platform);
    } else if (biliBin) {
      invocation = buildCommandInvocation(biliBin, ['--version'], { platform, env });
    } else {
      resolveVersion('');
      return;
    }

    execFile(
      invocation.command,
      invocation.args,
      { ...invocation.options, env: execEnv, timeout: 4000 },
      (err, stdout, stderr) => {
        if (err) {
          resolveVersion('');
          return;
        }
        const text = `${stdout || ''} ${stderr || ''}`;
        const match = text.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/);
        resolveVersion(match ? match[1] : '');
      }
    );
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
  homeDir = undefined,
  onCacheUpdated = null,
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
    const paths = resolvePaths({
      settings,
      platform,
      env,
      ...(homeDir ? { homeDir } : {}),
    });
    const binDirs = buildCandidateBinDirs({
      biliPrefixDir: paths.biliPrefixDir,
      env,
      execPath,
      homeDir: paths.homeDir,
      platform,
    });
    const augmentedEnv = mergeEnvWithPath(env, binDirs, platform);
    const biliBin = findExecutable('bili', binDirs, platform);
    const npmBin = findExecutable('npm', binDirs, platform);
    const nodeBin = resolveNodeExecutable({
      candidateDirs: binDirs,
      execPath,
      platform,
      allowExecPathFallback: true,
    });
    const biliPkgInfo = readBiliPackageInfo({ biliBin, biliPrefixDir: paths.biliPrefixDir });

    return {
      settings,
      paths,
      binDirs,
      augmentedEnv,
      biliBin,
      biliEntryScript: biliPkgInfo.entryScript,
      biliPkgVersion: biliPkgInfo.version,
      npmBin,
      nodeBin,
    };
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

  function hydrateLatestCache(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const checkedAt = Number(entry.checkedAt);
    const latestVersion = typeof entry.latestVersion === 'string' ? entry.latestVersion.trim() : '';
    if (!Number.isFinite(checkedAt) || checkedAt <= 0 || !parseSemver(latestVersion)) return false;
    if (latestCache.checkedAt && checkedAt <= latestCache.checkedAt) return false;
    latestCache = {
      checkedAt,
      latestVersion,
      publishedAt: typeof entry.publishedAt === 'string' ? entry.publishedAt.trim() : '',
      error: '',
    };
    return true;
  }

  function notifyCacheUpdated(entry) {
    if (typeof onCacheUpdated !== 'function') return;
    try {
      onCacheUpdated({ ...entry });
    } catch {
      // ignore persistence hook failures
    }
  }

  async function checkLatestVersion({ force = false, silent = false, timeoutMs = 6000 } = {}) {
    const now = Date.now();
    if (!force && latestCache.latestVersion && now - latestCache.checkedAt < UPDATE_CHECK_TTL_MS) {
      return { ...latestCache, cached: true };
    }
    try {
      const res = await fetchImpl(NPM_REGISTRY_LATEST_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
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
      notifyCacheUpdated(latestCache);
      return { ...latestCache, cached: false };
    } catch (err) {
      const errorMessage = err?.message || 'Update check failed';
      if (silent) {
        return {
          ...latestCache,
          error: errorMessage,
          cached: false,
          failed: true,
        };
      }
      latestCache = {
        checkedAt: Date.now(),
        latestVersion: latestCache.latestVersion || '',
        publishedAt: latestCache.publishedAt || '',
        error: errorMessage,
      };
      return { ...latestCache, cached: false };
    }
  }

  async function getInfo({ checkUpdates = false } = {}) {
    const { paths, augmentedEnv, biliBin, biliEntryScript, biliPkgVersion, npmBin, nodeBin } = getRuntimeContext();
    let installedVersion = biliPkgVersion;
    if (!installedVersion && (biliBin || biliEntryScript)) {
      installedVersion = await readBiliVersionViaCli({
        biliBin,
        biliEntryScript,
        nodeBin,
        env: augmentedEnv,
        platform,
      });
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
      installed: Boolean(biliBin || biliEntryScript),
      installedVersion,
      biliBin: biliBin || biliEntryScript,
      biliEntryScript,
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
    const { paths, augmentedEnv, npmBin, nodeBin } = getRuntimeContext();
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
      let invocation;
      let spawnEnv = augmentedEnv;
      const npmCliScript = platform === 'win32' && isWindowsBatchFile(npmBin) ? resolveNpmCliScript(npmBin) : '';
      if (npmCliScript && nodeBin) {
        invocation = {
          command: nodeBin,
          args: [npmCliScript, ...args],
          options: { shell: false, windowsHide: true },
        };
        spawnEnv = buildNodeChildEnv(augmentedEnv, nodeBin, platform);
      } else {
        invocation = buildCommandInvocation(npmBin, args, { platform, env: augmentedEnv });
      }

      const child = spawnImpl(invocation.command, invocation.args, {
        ...invocation.options,
        env: spawnEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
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
    const { settings, paths, augmentedEnv, biliBin, biliEntryScript, nodeBin } = getRuntimeContext();
    const existing = await fetchHealth(paths.biliBase, 1000);
    if (existing?.ok) {
      return { ok: true, alreadyRunning: true, pid: Number(existing.pid || 0) };
    }
    if (!biliBin && !biliEntryScript) {
      return { ok: false, error: '尚未安装 billion-context (bili)，请先点击安装。' };
    }

    mkdirSync(paths.biliSessionsDir, { recursive: true });
    mkdirSync(paths.biliStateDir, { recursive: true });
    if (!existsSync(paths.biliConfigPath)) {
      initDefaultConfig({ overwrite: false });
    }

    const startArgs = ['start', '--host', settings.biliHost, '--port', String(settings.biliPort)];
    let invocation;
    let baseProxyEnv = augmentedEnv;
    // Prefer running the JS entrypoint directly with standalone `node` on ALL platforms (avoids Windows
    // .cmd EINVAL, prevents flashing console windows, keeps child.pid accurate, and avoids spawning bili
    // under the Antigravity Electron binary name which would deadlock launcher exit watchers).
    if (nodeBin && biliEntryScript) {
      invocation = {
        command: nodeBin,
        args: [biliEntryScript, ...startArgs],
        options: { shell: false, windowsHide: true },
      };
      baseProxyEnv = buildNodeChildEnv(augmentedEnv, nodeBin, platform);
    } else if (nodeBin && platform !== 'win32' && biliBin) {
      invocation = {
        command: nodeBin,
        args: [biliBin, ...startArgs],
        options: { shell: false, windowsHide: true },
      };
      baseProxyEnv = buildNodeChildEnv(augmentedEnv, nodeBin, platform);
    } else {
      invocation = buildCommandInvocation(biliBin, startArgs, { platform, env: augmentedEnv });
    }

    const stdoutFd = openSync(paths.biliStdoutLogPath, 'a');
    let child;
    try {
      child = spawnImpl(invocation.command, invocation.args, {
        ...invocation.options,
        detached: true,
        stdio: ['ignore', stdoutFd, stdoutFd],
        env: {
          ...baseProxyEnv,
          BILI_CONFIG_FILE: paths.biliConfigPath,
          BILI_SESSIONS_DIR: paths.biliSessionsDir,
          ACP_LOG_FILE: paths.biliLogPath,
        },
      });
      child.unref?.();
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
    hydrateLatestCache,
    getLatestCache: () => ({ ...latestCache }),
    startInstallOrUpdate,
    initDefaultConfig,
    startProxy,
    stopProxy,
    restartProxy,
  };
}
