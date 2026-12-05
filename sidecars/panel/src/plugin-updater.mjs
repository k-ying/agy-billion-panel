import { execFile, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareSemver, parseSemver } from './bili-manager.mjs';
import { PLUGIN_ID, PLUGIN_VERSION } from './config.mjs';
import {
  buildCandidateBinDirs,
  buildCommandInvocation,
  findExecutable,
  mergeEnvWithPath,
  normalizePathForCompare,
} from './platform-utils.mjs';

export const DEFAULT_REPO_SLUG = 'k-ying/agy-billion-panel';
const UPDATE_CHECK_TTL_MS = 10 * 60 * 1000;
const MAX_JOB_LOG_LINES = 140;
const ALLOWED_GIT_BRANCH_RE = /^(?:main|master|release\/[0-9A-Za-z._-]+)$/;

export const COPY_BUNDLE_ENTRIES = Object.freeze([
  'plugin.json',
  'mcp_config.json',
  'package.json',
  'assets',
  'sidecars',
  'scripts',
  'install.sh',
  'install.ps1',
  'README.md',
  'README.zh-CN.md',
  'AInstall.md',
  'CHANGELOG.md',
  'LICENSE',
]);

export const INSTALL_MODE_LABELS = Object.freeze({
  'git-symlink': 'Git 开发软链 (--link)',
  'git-clone': 'Git 仓库安装',
  copy: '目录拷贝安装 (无 .git)',
  'symlink-copy': '软链目录 (无 .git)',
});

function defaultPluginRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

export function readDiskPluginManifest(pluginDir) {
  const manifestPath = join(pluginDir, 'plugin.json');
  if (!existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function detectPluginInstallMode({
  pluginRoot = defaultPluginRoot(),
  installedDir = join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_ID),
  platform = process.platform,
} = {}) {
  const resolvedRoot = existsSync(pluginRoot) ? realpathSync(pluginRoot) : resolve(pluginRoot);
  const normRoot = normalizePathForCompare(resolvedRoot, platform);
  let isSymlink = false;
  let linkPath = '';

  try {
    if (installedDir && existsSync(installedDir)) {
      const stat = lstatSync(installedDir);
      if (stat.isSymbolicLink()) {
        const target = realpathSync(installedDir);
        if (normalizePathForCompare(target, platform) === normRoot) {
          isSymlink = true;
          linkPath = installedDir;
        }
      }
    }
  } catch {
    // ignore stat errors
  }

  if (!isSymlink) {
    try {
      const rootStat = lstatSync(pluginRoot);
      if (rootStat.isSymbolicLink()) {
        isSymlink = true;
        linkPath = pluginRoot;
      }
    } catch {
      // ignore
    }
  }

  const hasGit = existsSync(join(resolvedRoot, '.git'));
  let mode = 'copy';
  if (isSymlink && hasGit) {
    mode = 'git-symlink';
  } else if (!isSymlink && hasGit) {
    mode = 'git-clone';
  } else if (isSymlink && !hasGit) {
    mode = 'symlink-copy';
  }

  const strategy = hasGit ? 'git-ff' : 'tarball-swap';

  return {
    mode,
    modeLabel: INSTALL_MODE_LABELS[mode] || mode,
    strategy,
    isSymlink,
    hasGit,
    pluginRoot: resolvedRoot,
    installedPath: linkPath || resolvedRoot,
  };
}

function runExecFile(execFileImpl, cmd, args, options = {}, { platform = process.platform } = {}) {
  const invocation = buildCommandInvocation(cmd, args, { platform, env: options.env || process.env });
  return new Promise((resolveExec, rejectExec) => {
    execFileImpl(
      invocation.command,
      invocation.args,
      { maxBuffer: 4 * 1024 * 1024, ...invocation.options, ...options },
      (err, stdout, stderr) => {
        if (err) {
          const detail = String(stderr || stdout || err.message || '').trim();
          const wrapped = new Error(detail || err.message || `${cmd} failed`);
          wrapped.code = err.code;
          wrapped.stdout = String(stdout || '');
          wrapped.stderr = String(stderr || '');
          rejectExec(wrapped);
          return;
        }
        resolveExec({
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      }
    );
  });
}

export async function inspectGitState(
  repoDir,
  { gitBin = 'git', env = process.env, execFileImpl = execFile, platform = process.platform } = {}
) {
  try {
    const [branchRes, statusRes, headRes, remoteRes] = await Promise.all([
      runExecFile(execFileImpl, gitBin, ['-C', repoDir, 'rev-parse', '--abbrev-ref', 'HEAD'], { env, timeout: 4000 }, { platform }),
      runExecFile(execFileImpl, gitBin, ['-C', repoDir, 'status', '--porcelain'], { env, timeout: 4000 }, { platform }),
      runExecFile(execFileImpl, gitBin, ['-C', repoDir, 'rev-parse', '--short', 'HEAD'], { env, timeout: 4000 }, { platform }),
      runExecFile(execFileImpl, gitBin, ['-C', repoDir, 'remote', 'get-url', 'origin'], { env, timeout: 4000 }, { platform }).catch(
        () => ({ stdout: '' })
      ),
    ]);
    const branch = branchRes.stdout.trim();
    const dirtyLines = statusRes.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const dirty = dirtyLines.length > 0;
    const commitShort = headRes.stdout.trim();
    const remoteUrl = remoteRes.stdout.trim();
    const branchAllowed = ALLOWED_GIT_BRANCH_RE.test(branch);

    return {
      ok: true,
      branch,
      branchAllowed,
      dirty,
      dirtyCount: dirtyLines.length,
      commitShort,
      remoteUrl,
    };
  } catch (err) {
    return {
      ok: false,
      branch: '',
      branchAllowed: false,
      dirty: false,
      dirtyCount: 0,
      commitShort: '',
      remoteUrl: '',
      error: err?.message || 'git inspection failed',
    };
  }
}

export function collectJsFiles(rootDir) {
  const found = [];
  const sidecarsDir = join(rootDir, 'sidecars');
  if (!existsSync(sidecarsDir)) return found;

  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = extname(entry.name);
        if (ext === '.mjs' || ext === '.js') found.push(fullPath);
      }
    }
  };
  walk(sidecarsDir);
  return found.sort();
}

export async function verifyPluginSyntax(
  rootDir,
  { nodeBin = process.execPath, env = process.env, execFileImpl = execFile, platform = process.platform } = {}
) {
  const files = collectJsFiles(rootDir);
  if (files.length === 0) {
    throw new Error('未找到可校验的插件脚本文件 (sidecars/**/*.mjs)');
  }
  for (const file of files) {
    await runExecFile(execFileImpl, nodeBin, ['--check', file], { env, timeout: 6000 }, { platform });
  }
  return files.length;
}

export function findExtractedBundleRoot(extractDir) {
  if (existsSync(join(extractDir, 'plugin.json'))) return extractDir;
  for (const entry of readdirSync(extractDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(extractDir, entry.name);
    if (existsSync(join(candidate, 'plugin.json'))) return candidate;
  }
  return '';
}

/**
 * Overwrites files recursively in-place without deleting active parent directories.
 * This avoids Windows `EBUSY` when the running sidecar's CWD sits inside `sidecars/panel`.
 */
function mergeDirectoryInPlace(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  const srcEntries = readdirSync(srcDir, { withFileTypes: true });
  const srcNames = new Set(srcEntries.map((e) => e.name));

  for (const entry of srcEntries) {
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);
    if (entry.isDirectory()) {
      mergeDirectoryInPlace(srcPath, destPath);
    } else {
      cpSync(srcPath, destPath, { force: true });
    }
  }

  // Best-effort removal of stale files that were removed in the new release
  for (const existing of readdirSync(destDir, { withFileTypes: true })) {
    if (srcNames.has(existing.name)) continue;
    const stalePath = join(destDir, existing.name);
    try {
      rmSync(stalePath, { recursive: true, force: true });
    } catch {
      // Ignore EBUSY/EPERM on locked directories (e.g. Windows active CWD)
    }
  }
}

function applyBundleEntry(srcPath, destPath) {
  const st = statSync(srcPath);
  if (st.isDirectory()) {
    mergeDirectoryInPlace(srcPath, destPath);
  } else {
    mkdirSync(dirname(destPath), { recursive: true });
    cpSync(srcPath, destPath, { force: true });
  }
}

export function swapCopyBundleAtomically({ stagedRoot, targetRoot, tempBaseDir }) {
  const backupDir = join(tempBaseDir, 'backup');
  mkdirSync(backupDir, { recursive: true });

  const entriesToApply = COPY_BUNDLE_ENTRIES.filter((entry) => existsSync(join(stagedRoot, entry)));
  if (!entriesToApply.includes('plugin.json') || !entriesToApply.includes('sidecars')) {
    throw new Error('下载的更新包缺少必要文件 (plugin.json 或 sidecars)');
  }

  const backedUp = [];
  try {
    for (const entry of entriesToApply) {
      const destPath = join(targetRoot, entry);
      if (existsSync(destPath)) {
        cpSync(destPath, join(backupDir, entry), { recursive: true, force: true });
        backedUp.push(entry);
      }
    }

    for (const entry of entriesToApply) {
      const srcPath = join(stagedRoot, entry);
      const destPath = join(targetRoot, entry);
      applyBundleEntry(srcPath, destPath);
    }
  } catch (err) {
    // Best-effort rollback on partial failure
    for (const entry of backedUp) {
      const bakPath = join(backupDir, entry);
      const destPath = join(targetRoot, entry);
      try {
        applyBundleEntry(bakPath, destPath);
      } catch {
        // ignore rollback error
      }
    }
    throw err;
  }

  return entriesToApply;
}

export function createPluginUpdater({
  pluginRoot = defaultPluginRoot(),
  installedDir = join(homedir(), '.gemini', 'config', 'plugins', PLUGIN_ID),
  runningVersion = PLUGIN_VERSION,
  repoSlug = DEFAULT_REPO_SLUG,
  homeDir = homedir(),
  env = process.env,
  execPath = process.execPath,
  platform = process.platform,
  fetchImpl = fetch,
  execFileImpl = execFile,
  spawnImpl = spawn,
  onCacheUpdated = null,
} = {}) {
  let latestCache = {
    checkedAt: 0,
    version: '',
    source: '',
    error: '',
  };

  let job = {
    id: 0,
    state: 'idle', // idle | running | succeeded | failed
    mode: '',
    strategy: '',
    previousVersion: '',
    newVersion: '',
    startedAt: 0,
    finishedAt: 0,
    error: '',
    logs: [],
  };

  function appendLog(line) {
    const text = String(line || '').trimEnd();
    if (!text) return;
    job.logs.push(text);
    if (job.logs.length > MAX_JOB_LOG_LINES) {
      job.logs.splice(0, job.logs.length - MAX_JOB_LOG_LINES);
    }
  }

  function buildEnvWithPath() {
    const dirs = buildCandidateBinDirs({ env, execPath, homeDir, platform });
    return mergeEnvWithPath(env, dirs, platform);
  }

  function resolveTool(name) {
    const dirs = buildCandidateBinDirs({ env, execPath, homeDir, platform });
    return findExecutable(name, dirs, platform);
  }

  function resolveArchiveExtractor() {
    if (platform === 'win32') {
      const ps = resolveTool('powershell') || resolveTool('pwsh');
      if (ps) return { kind: 'powershell-zip', bin: ps };
    }
    const tarBin = resolveTool('tar');
    if (tarBin) return { kind: 'tar-gz', bin: tarBin };
    return null;
  }

  function hydrateLatestCache(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const checkedAt = Number(entry.checkedAt);
    const version = typeof entry.version === 'string' ? entry.version.trim() : '';
    if (!Number.isFinite(checkedAt) || checkedAt <= 0 || !parseSemver(version)) return false;
    if (latestCache.checkedAt && checkedAt <= latestCache.checkedAt) return false;
    latestCache = {
      checkedAt,
      version,
      source: typeof entry.source === 'string' ? entry.source.trim() : 'cache',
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

  async function fetchRemoteLatest(force = false, { silent = false, timeoutMs = 6000 } = {}) {
    const now = Date.now();
    if (!force && latestCache.checkedAt && now - latestCache.checkedAt < UPDATE_CHECK_TTL_MS) {
      return latestCache;
    }

    const rawUrl = `https://raw.githubusercontent.com/${repoSlug}/main/plugin.json`;
    try {
      const res = await fetchImpl(rawUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = await res.json();
      const ver = typeof manifest?.version === 'string' ? manifest.version.trim() : '';
      if (!parseSemver(ver)) throw new Error('invalid remote plugin.json version');
      latestCache = { checkedAt: now, version: ver, source: 'raw', error: '' };
      notifyCacheUpdated(latestCache);
      return latestCache;
    } catch (rawErr) {
      const apiUrl = `https://api.github.com/repos/${repoSlug}/releases/latest`;
      try {
        const res = await fetchImpl(apiUrl, {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': `${PLUGIN_ID}/${runningVersion}` },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = await res.json();
        const ver = String(payload?.tag_name || '').trim().replace(/^v/i, '');
        if (!parseSemver(ver)) throw new Error('invalid release tag');
        latestCache = { checkedAt: now, version: ver, source: 'releases', error: '' };
        notifyCacheUpdated(latestCache);
        return latestCache;
      } catch (apiErr) {
        const errorMessage = rawErr?.message || apiErr?.message || 'fetch failed';
        if (silent) {
          return {
            ...latestCache,
            error: errorMessage,
            failed: true,
          };
        }
        latestCache = {
          checkedAt: now,
          version: latestCache.version || '',
          source: latestCache.source || '',
          error: errorMessage,
        };
        return latestCache;
      }
    }
  }

  async function getInfo({ checkUpdates = false } = {}) {
    const install = detectPluginInstallMode({ pluginRoot, installedDir, platform });
    const manifest = readDiskPluginManifest(install.pluginRoot);
    const diskVersion = String(manifest?.version || runningVersion || '').trim();
    const runtimeVersion = String(runningVersion || diskVersion || '').trim();
    const mergedEnv = buildEnvWithPath();
    const gitBin = resolveTool('git');
    const agyBin = resolveTool('agy');
    const extractor = resolveArchiveExtractor();

    const [gitState, latest] = await Promise.all([
      install.hasGit && gitBin
        ? inspectGitState(install.pluginRoot, { gitBin, env: mergedEnv, execFileImpl, platform })
        : Promise.resolve(null),
      checkUpdates ? fetchRemoteLatest(true) : Promise.resolve(latestCache),
    ]);

    const latestVersion = latest.version || '';
    const updateAvailable = Boolean(latestVersion && diskVersion && compareSemver(latestVersion, diskVersion) > 0);
    const reloadRequired = Boolean(diskVersion && runtimeVersion && diskVersion !== runtimeVersion);

    let canAutoUpdate = true;
    let blockReason = '';
    if (install.hasGit) {
      if (!gitBin) {
        canAutoUpdate = false;
        blockReason = '未找到 git 命令，无法执行 Git 方式更新。';
      } else if (gitState && !gitState.ok) {
        canAutoUpdate = false;
        blockReason = `读取 Git 状态失败：${gitState.error || 'unknown'}`;
      } else if (gitState?.dirty) {
        canAutoUpdate = false;
        blockReason =
          install.mode === 'git-symlink'
            ? `开发软链仓库存在 ${gitState.dirtyCount} 处未提交改动，已锁定自动更新以避免覆盖本地代码。`
            : `插件目录存在 ${gitState.dirtyCount} 处未提交改动，已跳过自动更新。`;
      } else if (gitState && !gitState.branchAllowed) {
        canAutoUpdate = false;
        blockReason = `当前分支为 "${gitState.branch}"（仅允许在 main / master / release/* 分支自动更新）。`;
      }
    } else if (!extractor) {
      canAutoUpdate = false;
      blockReason =
        platform === 'win32'
          ? '未找到 PowerShell 或 tar 解压工具，请重新运行 install.ps1 更新。'
          : '未找到 tar 解压工具，请重新运行安装脚本更新。';
    }

    return {
      pluginId: PLUGIN_ID,
      runningVersion: runtimeVersion,
      diskVersion,
      latestVersion,
      latestCheckedAt: latest.checkedAt || 0,
      latestError: latest.error || '',
      updateAvailable,
      reloadRequired,
      installMode: install.mode,
      installModeLabel: install.modeLabel,
      updateStrategy: install.strategy,
      isSymlink: install.isSymlink,
      hasGit: install.hasGit,
      pluginRoot: install.pluginRoot,
      installedPath: install.installedPath,
      git: gitState,
      canAutoUpdate,
      blockReason,
      canReloadViaCli: Boolean(agyBin),
      repoUrl: `https://github.com/${repoSlug}`,
      changelogUrl: `https://github.com/${repoSlug}/blob/main/CHANGELOG.md`,
      job: { ...job, logs: [...job.logs] },
    };
  }

  async function runGitUpdate({ install, mergedEnv, gitBin, agyBin }) {
    appendLog(`[mode] ${install.modeLabel} (${install.pluginRoot})`);
    const gitState = await inspectGitState(install.pluginRoot, { gitBin, env: mergedEnv, execFileImpl, platform });
    if (!gitState.ok) {
      throw new Error(`无法读取 Git 状态：${gitState.error}`);
    }
    if (gitState.dirty) {
      throw new Error(
        install.mode === 'git-symlink'
          ? `开发软链仓库存在 ${gitState.dirtyCount} 处未提交改动，已中止自动更新以防覆盖代码`
          : `插件目录存在 ${gitState.dirtyCount} 处未提交改动，已中止自动更新`
      );
    }
    if (!gitState.branchAllowed) {
      throw new Error(`当前分支 "${gitState.branch}" 不在自动更新允许范围 (main/master/release/*)`);
    }

    const branch = gitState.branch;
    appendLog(`[git] 当前分支: ${branch} @ ${gitState.commitShort}`);
    appendLog(`[git] 正在拉取远端更新: git fetch origin ${branch} --tags`);
    await runExecFile(
      execFileImpl,
      gitBin,
      ['-C', install.pluginRoot, 'fetch', 'origin', branch, '--tags'],
      { env: mergedEnv, timeout: 60_000 },
      { platform }
    );

    const remoteRef = `origin/${branch}`;
    let isAncestor = false;
    try {
      await runExecFile(
        execFileImpl,
        gitBin,
        ['-C', install.pluginRoot, 'merge-base', '--is-ancestor', 'HEAD', remoteRef],
        { env: mergedEnv, timeout: 10_000 },
        { platform }
      );
      isAncestor = true;
    } catch {
      isAncestor = false;
    }

    if (!isAncestor) {
      throw new Error(`本地分支与 ${remoteRef} 已分叉（存在未推送提交），已跳过自动更新，请手动 git pull/rebase`);
    }

    appendLog(`[git] 执行快进合并: git pull --ff-only origin ${branch}`);
    const pullRes = await runExecFile(
      execFileImpl,
      gitBin,
      ['-C', install.pluginRoot, 'pull', '--ff-only', 'origin', branch],
      { env: mergedEnv, timeout: 60_000 },
      { platform }
    );
    for (const line of `${pullRes.stdout}\n${pullRes.stderr}`.split(/\r?\n/)) {
      if (line.trim()) appendLog(`[git] ${line.trim()}`);
    }

    appendLog('[check] 校验插件脚本语法…');
    const checkedCount = await verifyPluginSyntax(install.pluginRoot, {
      nodeBin: execPath,
      env: mergedEnv,
      execFileImpl,
      platform,
    });
    appendLog(`[check] ${checkedCount} 个 JS/MJS 文件语法校验通过`);

    if (agyBin) {
      appendLog('[validate] 执行 agy plugin validate --strict…');
      await runExecFile(
        execFileImpl,
        agyBin,
        ['plugin', 'validate', '--strict', install.installedPath],
        { env: mergedEnv, timeout: 15_000 },
        { platform }
      );
      appendLog('[validate] 插件清单校验通过 ✔');
    }
  }

  async function runArchiveUpdate({ install, mergedEnv, extractor, agyBin, targetVersion }) {
    appendLog(`[mode] ${install.modeLabel} (${install.pluginRoot})`);
    const tempBaseDir = mkdtempSync(join(tmpdir(), 'agy-billion-panel-update-'));
    try {
      const useZip = extractor.kind === 'powershell-zip';
      const archiveFormat = useZip ? 'zip' : 'tar.gz';
      const archivePath = join(tempBaseDir, useZip ? 'bundle.zip' : 'bundle.tar.gz');
      const extractDir = join(tempBaseDir, 'extract');
      mkdirSync(extractDir, { recursive: true });

      const candidateUrls = [];
      if (targetVersion && parseSemver(targetVersion)) {
        candidateUrls.push(`https://codeload.github.com/${repoSlug}/${archiveFormat}/refs/tags/v${targetVersion}`);
      }
      candidateUrls.push(`https://codeload.github.com/${repoSlug}/${archiveFormat}/refs/heads/main`);

      let downloadedFrom = '';
      let lastErr = null;
      for (const url of candidateUrls) {
        appendLog(`[archive] 正在下载源码包: ${url}`);
        try {
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(45_000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length < 100) throw new Error(`下载内容异常过小 (${buf.length} bytes)`);
          writeFileSync(archivePath, buf);
          downloadedFrom = url;
          appendLog(`[archive] 下载完成 (${(buf.length / 1024).toFixed(1)} KiB)`);
          break;
        } catch (err) {
          lastErr = err;
          appendLog(`[archive] 下载失败 (${err?.message || 'unknown'})，尝试备用地址…`);
        }
      }

      if (!downloadedFrom) {
        throw new Error(`下载更新包失败：${lastErr?.message || 'network error'}`);
      }

      appendLog('[archive] 正在解压到临时目录…');
      if (useZip) {
        const psEnv = {
          ...mergedEnv,
          AGY_BP_ZIP: archivePath,
          AGY_BP_DEST: extractDir,
        };
        await runExecFile(
          execFileImpl,
          extractor.bin,
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            'Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:AGY_BP_ZIP, $env:AGY_BP_DEST)',
          ],
          { env: psEnv, timeout: 45_000 },
          { platform }
        );
      } else {
        await runExecFile(
          execFileImpl,
          extractor.bin,
          ['-xzf', archivePath, '-C', extractDir],
          { env: mergedEnv, timeout: 30_000 },
          { platform }
        );
      }

      const stagedRoot = findExtractedBundleRoot(extractDir);
      if (!stagedRoot) {
        throw new Error('解压后的更新包中未找到 plugin.json');
      }

      const stagedManifest = readDiskPluginManifest(stagedRoot);
      if (!stagedManifest || stagedManifest.name !== PLUGIN_ID) {
        throw new Error(`更新包身份校验失败（期望 ${PLUGIN_ID}，实际 ${stagedManifest?.name || 'unknown'}）`);
      }

      appendLog(`[check] 替换前预检 v${stagedManifest.version || '?'} 脚本语法…`);
      const checkedCount = await verifyPluginSyntax(stagedRoot, {
        nodeBin: execPath,
        env: mergedEnv,
        execFileImpl,
        platform,
      });
      appendLog(`[check] ${checkedCount} 个 JS/MJS 文件语法校验通过`);

      appendLog('[swap] 正在安全替换插件目录文件（保留用户个人设置与代理配置）…');
      const applied = swapCopyBundleAtomically({
        stagedRoot,
        targetRoot: install.pluginRoot,
        tempBaseDir,
      });
      appendLog(`[swap] 已更新 ${applied.length} 个条目: ${applied.join(', ')}`);

      if (agyBin) {
        appendLog('[validate] 执行 agy plugin validate --strict…');
        await runExecFile(
          execFileImpl,
          agyBin,
          ['plugin', 'validate', '--strict', install.installedPath],
          { env: mergedEnv, timeout: 15_000 },
          { platform }
        );
        appendLog('[validate] 插件清单校验通过 ✔');
      }
    } finally {
      try {
        rmSync(tempBaseDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  }

  function startUpdate() {
    if (job.state === 'running') {
      return { ok: false, error: '插件更新任务正在进行中', job: { ...job, logs: [...job.logs] } };
    }

    const install = detectPluginInstallMode({ pluginRoot, installedDir, platform });
    const prevManifest = readDiskPluginManifest(install.pluginRoot);
    const previousVersion = String(prevManifest?.version || runningVersion || '');
    const mergedEnv = buildEnvWithPath();
    const gitBin = resolveTool('git');
    const extractor = resolveArchiveExtractor();
    const agyBin = resolveTool('agy');

    if (install.hasGit && !gitBin) {
      return { ok: false, error: '未找到 git 命令，无法自动更新', job: { ...job, logs: [...job.logs] } };
    }
    if (!install.hasGit && !extractor) {
      return {
        ok: false,
        error:
          platform === 'win32'
            ? '未找到 PowerShell 或 tar 命令，请使用 install.ps1 更新'
            : '未找到 tar 命令，请使用安装脚本更新',
        job: { ...job, logs: [...job.logs] },
      };
    }

    job = {
      id: job.id + 1,
      state: 'running',
      mode: install.mode,
      strategy: install.strategy,
      previousVersion,
      newVersion: '',
      startedAt: Date.now(),
      finishedAt: 0,
      error: '',
      logs: [`[start] 开始更新 ${PLUGIN_ID}（当前磁盘版本 v${previousVersion || '?'}）`],
    };

    (async () => {
      try {
        const latest = await fetchRemoteLatest(true);
        if (latest.version) {
          appendLog(`[remote] 远端最新版本: v${latest.version}`);
        } else if (latest.error) {
          appendLog(`[remote] 远端版本号预检失败 (${latest.error})，将继续尝试直接同步 main`);
        }

        if (install.hasGit) {
          await runGitUpdate({ install, mergedEnv, gitBin, agyBin });
        } else {
          await runArchiveUpdate({
            install,
            mergedEnv,
            extractor,
            agyBin,
            targetVersion: latest.version,
          });
        }

        const nextManifest = readDiskPluginManifest(install.pluginRoot);
        const newVersion = String(nextManifest?.version || previousVersion || '');
        job.newVersion = newVersion;
        job.state = 'succeeded';
        job.finishedAt = Date.now();
        if (newVersion && newVersion !== previousVersion) {
          appendLog(`[done] 更新完成：v${previousVersion || '?'} → v${newVersion}。请点击「重载插件」或重启 Antigravity 生效。`);
        } else {
          appendLog(`[done] 已同步到最新代码（v${newVersion || '?'}）。如有后端代码变更，请重载插件或重启 Antigravity。`);
        }
      } catch (err) {
        job.state = 'failed';
        job.finishedAt = Date.now();
        job.error = err?.message || '更新失败';
        appendLog(`[error] ${job.error}`);
      }
    })();

    return { ok: true, job: { ...job, logs: [...job.logs] } };
  }

  function reloadPlugin() {
    const agyBin = resolveTool('agy');
    if (!agyBin) {
      return {
        ok: false,
        error: '未检测到 agy CLI，请在 Antigravity 插件列表中关闭再开启 agy-billion-panel（或重启 Antigravity）。',
      };
    }

    const mergedEnv = buildEnvWithPath();
    // Spawn a detached Node one-liner so HTTP response returns cleanly before sidecar shuts down.
    // Handles Windows `.cmd`/`.bat` shims via ComSpec without shell-injection or CVE-2024-27980 EINVAL.
    const script = `
      const { execFileSync } = require('node:child_process');
      const agy = process.argv[1];
      const pluginId = process.argv[2];
      const isWinBatch = process.platform === 'win32' && /\\.(?:cmd|bat)$/i.test(agy);
      const runSub = (sub) => {
        if (isWinBatch) {
          const comSpec = process.env.ComSpec || 'cmd.exe';
          const cmd = '""' + agy.replace(/"/g, '""') + '" plugin ' + sub + ' "' + pluginId.replace(/"/g, '""') + '""';
          execFileSync(comSpec, ['/d', '/s', '/c', cmd], { stdio: 'ignore', timeout: 15000, windowsHide: true, windowsVerbatimArguments: true });
        } else {
          execFileSync(agy, ['plugin', sub, pluginId], { stdio: 'ignore', timeout: 15000, windowsHide: true });
        }
      };
      setTimeout(() => {
        try { runSub('disable'); } catch {}
        try { runSub('enable'); } catch {}
      }, 450);
    `;

    try {
      const child = spawnImpl(execPath, ['-e', script, agyBin, PLUGIN_ID], {
        env: mergedEnv,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref?.();
      return {
        ok: true,
        message: '已触发插件重载，请稍候 2 秒重新打开或刷新侧栏。',
      };
    } catch (err) {
      return {
        ok: false,
        error: `触发重载失败：${err?.message || 'unknown'}`,
      };
    }
  }

  return {
    getInfo,
    getJob: () => ({ ...job, logs: [...job.logs] }),
    checkLatest: ({ force = false, silent = false, timeoutMs } = {}) =>
      fetchRemoteLatest(force, { silent, timeoutMs }),
    hydrateLatestCache,
    getLatestCache: () => ({ ...latestCache }),
    startUpdate,
    reloadPlugin,
  };
}
