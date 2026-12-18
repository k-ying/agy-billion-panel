import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export function isWindowsPlatform(platform = process.platform) {
  return platform === 'win32';
}

export function normalizePathForCompare(rawPath, platform = process.platform) {
  const str = String(rawPath || '').trim();
  if (!str) return '';
  if (platform === 'win32') {
    return str.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  }
  return str.replace(/\/+$/, '') || '/';
}

/**
 * Reads PATH from an env object case-insensitively (handles Windows `Path` vs `PATH`).
 */
export function getEnvPath(env = process.env) {
  if (!env || typeof env !== 'object') return '';
  if (typeof env.PATH === 'string' && env.PATH.length > 0) return env.PATH;
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === 'path' && typeof v === 'string') {
      return v;
    }
  }
  return '';
}

/**
 * Returns a copy of `env` with `PATH` cleanly merged (prepends `dirs`, appends any existing
 * `PATH`/`Path` entries deduplicated, and removes duplicate case-variants on Windows).
 */
export function mergeEnvWithPath(env = process.env, dirs = [], platform = process.platform) {
  const next = {};
  const existingPathValues = [];
  if (env && typeof env === 'object') {
    for (const [k, v] of Object.entries(env)) {
      if (k.toLowerCase() === 'path') {
        if (typeof v === 'string' && v.trim()) existingPathValues.push(v);
        continue;
      }
      next[k] = v;
    }
  }
  const sep = platform === 'win32' ? ';' : ':';
  const merged = [];
  const seen = new Set();
  const push = (entry) => {
    const clean = String(entry || '').trim();
    if (!clean) return;
    const key = platform === 'win32' ? clean.toLowerCase() : clean;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(clean);
  };
  for (const dir of dirs) push(dir);
  for (const val of existingPathValues) {
    for (const part of val.split(sep)) push(part);
  }
  next.PATH = merged.join(sep);
  return next;
}

export function buildCandidateBinDirs({
  biliPrefixDir = '',
  env = process.env,
  execPath = process.execPath,
  homeDir = homedir(),
  platform = process.platform,
} = {}) {
  const dirs = [];
  const seen = new Set();
  const push = (dir) => {
    const clean = String(dir || '').trim();
    if (!clean) return;
    const key = platform === 'win32' ? clean.toLowerCase() : clean;
    if (seen.has(key)) return;
    seen.add(key);
    dirs.push(clean);
  };

  if (biliPrefixDir) {
    if (platform === 'win32') {
      // npm -g --prefix <dir> places shims directly in <dir> on Windows
      push(biliPrefixDir);
      push(join(biliPrefixDir, 'bin'));
    } else {
      push(join(biliPrefixDir, 'bin'));
    }
  }
  if (execPath) push(dirname(execPath));
  if (homeDir) {
    push(join(homeDir, '.local', 'bin'));
    push(join(homeDir, '.npm-global', 'bin'));
    push(join(homeDir, '.antigravity', 'antigravity', 'bin'));
  }

  if (platform === 'win32') {
    const appData = String(env?.APPDATA || (homeDir ? join(homeDir, 'AppData', 'Roaming') : '')).trim();
    const localAppData = String(env?.LOCALAPPDATA || (homeDir ? join(homeDir, 'AppData', 'Local') : '')).trim();
    const programFiles = String(env?.ProgramFiles || 'C:\\Program Files').trim();
    const programFilesX86 = String(env?.['ProgramFiles(x86)'] || '').trim();
    const systemRoot = String(env?.SystemRoot || env?.WINDIR || 'C:\\Windows').trim();

    if (appData) push(join(appData, 'npm'));
    if (localAppData) {
      push(join(localAppData, 'Programs', 'Antigravity', 'bin'));
      push(join(localAppData, 'Programs', 'Antigravity', 'resources', 'app', 'bin'));
      push(join(localAppData, 'Programs', 'nodejs'));
    }
    if (programFiles) {
      push(join(programFiles, 'nodejs'));
      push(join(programFiles, 'Git', 'cmd'));
      push(join(programFiles, 'Git', 'bin'));
      push(join(programFiles, 'Antigravity', 'bin'));
      push(join(programFiles, 'Antigravity', 'resources', 'app', 'bin'));
    }
    if (programFilesX86) {
      push(join(programFilesX86, 'Git', 'cmd'));
    }
    if (systemRoot) {
      push(join(systemRoot, 'System32'));
      push(join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0'));
    }
  } else {
    push('/opt/homebrew/bin');
    push('/usr/local/bin');
    push('/usr/bin');
    push('/bin');
  }

  const envPath = getEnvPath(env);
  const sep = platform === 'win32' ? ';' : ':';
  for (const part of envPath.split(sep)) {
    if (part.trim()) push(part.trim());
  }
  return dirs;
}

export function findExecutable(name, candidateDirs, platform = process.platform) {
  const names =
    platform === 'win32' ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name] : [name];
  for (const dir of candidateDirs) {
    for (const fileName of names) {
      const fullPath = join(dir, fileName);
      if (existsSync(fullPath)) return fullPath;
    }
  }
  return '';
}

/**
 * Returns true when `binPath` looks like a standalone Node.js executable (`node`, `node.exe`, `node22`, etc.)
 * rather than an Electron host binary (e.g., `/opt/Antigravity/antigravity` or `Antigravity.exe`).
 */
export function isNodeBinaryPath(binPath, platform = process.platform) {
  const clean = String(binPath || '').trim();
  if (!clean) return false;
  const parts = platform === 'win32' ? clean.split(/[\\/]/) : clean.split('/');
  const base = (parts[parts.length - 1] || '').toLowerCase();
  if (platform === 'win32') {
    return base === 'node.exe' || base === 'node';
  }
  return base === 'node' || /^node\d+(?:\.\d+)*$/.test(base);
}

/**
 * Resolves a standalone Node.js binary for spawning external processes (`bili`, launcher generators).
 * When running inside Antigravity's Electron sidecar (`process.execPath` points to the Antigravity
 * Electron binary), prefers a standalone `node` from `candidateDirs` so spawned proxies do not run
 * under the Antigravity executable name (which otherwise deadlocks launcher exit watchers and breaks
 * generated standalone launchers that lack `ELECTRON_RUN_AS_NODE=1`).
 */
export function resolveNodeExecutable({
  candidateDirs = [],
  execPath = process.execPath,
  platform = process.platform,
  allowExecPathFallback = true,
} = {}) {
  if (execPath && isNodeBinaryPath(execPath, platform) && existsSync(execPath)) {
    return execPath;
  }
  const standaloneNode = findExecutable('node', candidateDirs, platform);
  if (standaloneNode) return standaloneNode;
  if (allowExecPathFallback && execPath && existsSync(execPath)) {
    return execPath;
  }
  return '';
}

export function isWindowsBatchFile(filePath) {
  return /\.(?:cmd|bat)$/i.test(String(filePath || '').trim());
}

/**
 * Quotes a single argument for `cmd.exe /d /s /c "..."` on Windows without shell metacharacter leakage.
 */
export function quoteWindowsCmdArg(arg) {
  const raw = String(arg ?? '');
  if (/[\0\r\n]/.test(raw)) {
    throw new Error('Command argument contains forbidden control characters');
  }
  const escaped = raw.replace(/"/g, '""').replace(/%/g, '%%');
  return `"${escaped}"`;
}

/**
 * Builds a Node `spawn` / `execFile` invocation that avoids CVE-2024-27980 `EINVAL`
 * when executing `.cmd`/`.bat` shims on Windows Node.js >= 20.12.2, and always sets `windowsHide: true`.
 */
export function buildCommandInvocation(cmd, args = [], { platform = process.platform, env = process.env } = {}) {
  const argList = Array.isArray(args) ? args.map((a) => String(a ?? '')) : [];
  if (platform === 'win32' && isWindowsBatchFile(cmd)) {
    const comSpec = String(env?.ComSpec || env?.COMSPEC || 'cmd.exe').trim() || 'cmd.exe';
    const cmdLine = `${quoteWindowsCmdArg(cmd)}${argList.length ? ` ${argList.map(quoteWindowsCmdArg).join(' ')}` : ''}`;
    return {
      command: comSpec,
      args: ['/d', '/s', '/c', `"${cmdLine}"`],
      options: {
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments: true,
      },
    };
  }
  return {
    command: cmd,
    args: argList,
    options: {
      shell: false,
      windowsHide: true,
    },
  };
}

/**
 * Resolves `npm-cli.js` adjacent to an `npm` / `npm.cmd` binary so Windows can invoke Node directly
 * without going through `cmd.exe`.
 */
export function resolveNpmCliScript(npmBin) {
  if (!npmBin) return '';
  const binDir = dirname(npmBin);
  const candidates = [
    join(binDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(binDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(binDir, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return '';
}

function readBillionContextManifest(pkgDir) {
  const pkgPath = join(pkgDir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    if (pkg?.name !== 'billion-context') return null;
    const version = typeof pkg?.version === 'string' ? pkg.version.trim() : '';
    let relBin = '';
    if (typeof pkg.bin === 'string') {
      relBin = pkg.bin;
    } else if (pkg.bin && typeof pkg.bin === 'object') {
      relBin = pkg.bin.bili || Object.values(pkg.bin)[0] || '';
    }
    const candidates = [
      relBin ? resolve(pkgDir, relBin) : '',
      join(pkgDir, 'dist', 'index.js'),
    ].filter(Boolean);
    const entryScript = candidates.find((p) => existsSync(p)) || '';
    return { version, entryScript, packageDir: pkgDir };
  } catch {
    return null;
  }
}

/**
 * Locates the `billion-context` package metadata and JS entry script on both POSIX (symlinked `bin/bili`)
 * and Windows (`<prefix>\bili.cmd` + `<prefix>\node_modules\billion-context`).
 */
export function readBiliPackageInfo({ biliBin = '', biliPrefixDir = '' } = {}) {
  const candidatePkgDirs = [];
  const pushPkgDir = (dir) => {
    if (!dir) return;
    const resolved = resolve(dir);
    if (!candidatePkgDirs.includes(resolved)) candidatePkgDirs.push(resolved);
  };

  if (biliBin && existsSync(biliBin)) {
    try {
      const resolved = realpathSync(biliBin);
      let cur = dirname(resolved);
      for (let i = 0; i < 4; i += 1) {
        pushPkgDir(cur);
        const parent = dirname(cur);
        if (parent === cur) break;
        cur = parent;
      }
      const binDir = dirname(resolved);
      pushPkgDir(join(binDir, 'node_modules', 'billion-context'));
      pushPkgDir(join(binDir, '..', 'lib', 'node_modules', 'billion-context'));
      pushPkgDir(join(binDir, '..', 'node_modules', 'billion-context'));
    } catch {
      // ignore realpath errors
    }
    const rawBinDir = dirname(biliBin);
    pushPkgDir(join(rawBinDir, 'node_modules', 'billion-context'));
    pushPkgDir(join(rawBinDir, '..', 'lib', 'node_modules', 'billion-context'));
  }

  if (biliPrefixDir) {
    pushPkgDir(join(biliPrefixDir, 'node_modules', 'billion-context'));
    pushPkgDir(join(biliPrefixDir, 'lib', 'node_modules', 'billion-context'));
  }

  for (const pkgDir of candidatePkgDirs) {
    const found = readBillionContextManifest(pkgDir);
    if (found) return found;
  }

  return { version: '', entryScript: '', packageDir: '' };
}

export function getPlatformLauncherHint(platform = process.platform) {
  if (platform === 'win32') {
    return '请通过桌面/开始菜单的 Antigravity (CDP) 快捷方式启动，或在「⚙️ 设置」中一键生成启动器';
  }
  if (platform === 'linux') {
    return '请通过应用菜单的 Antigravity (CDP) 启动器启动，或在「⚙️ 设置」中一键生成启动器';
  }
  return '请通过 ~/Applications/Antigravity (CDP).app 启动，或在「⚙️ 设置」中一键生成启动器';
}

/**
 * Opens a URL, file, or reveals a file in the OS file manager without blocking on child stdio handles
 * (Linux `xdg-open`) or truncating `&` in URLs / flashing console windows (Windows `cmd /c start`).
 */
export function openExternalTarget(
  target,
  {
    reveal = false,
    platform = process.platform,
    env = process.env,
    execFileImpl = execFile,
    spawnImpl = spawn,
  } = {}
) {
  const cleanTarget = String(target || '').trim();
  if (!cleanTarget) {
    return Promise.resolve({ ok: false, error: 'Empty target' });
  }

  if (platform === 'darwin') {
    return new Promise((resolveOpen) => {
      execFileImpl('/usr/bin/open', reveal ? ['-R', cleanTarget] : [cleanTarget], { timeout: 5000 }, (err) => {
        resolveOpen(err ? { ok: false, error: err.message } : { ok: true });
      });
    });
  }

  if (platform === 'linux') {
    const isWsl = Boolean(env?.WSL_DISTRO_NAME || env?.WSL_INTEROP);
    const candidateDirs = buildCandidateBinDirs({ env, platform });
    const opener = (isWsl && findExecutable('wslview', candidateDirs, platform)) || 'xdg-open';
    const openArg = reveal ? dirname(cleanTarget) : cleanTarget;

    return new Promise((resolveOpen) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolveOpen(result);
      };
      try {
        const child = spawnImpl(opener, [openArg], {
          env,
          detached: true,
          stdio: 'ignore',
        });
        child.once?.('error', (err) => done({ ok: false, error: err?.message || `Failed to run ${opener}` }));
        child.once?.('spawn', () => {
          child.unref?.();
          done({ ok: true });
        });
        // Fallback for mock spawn implementations that don't emit 'spawn'
        setTimeout(() => {
          child.unref?.();
          done({ ok: true });
        }, 120).unref?.();
      } catch (err) {
        done({ ok: false, error: err?.message || `Failed to run ${opener}` });
      }
    });
  }

  if (platform === 'win32') {
    return new Promise((resolveOpen) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolveOpen(result);
      };
      try {
        if (reveal) {
          // explorer.exe often exits with code 1 even on success; resolve once spawned.
          const child = spawnImpl('explorer.exe', [`/select,${cleanTarget}`], {
            env,
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          });
          child.once?.('error', (err) => done({ ok: false, error: err?.message || 'Failed to launch explorer.exe' }));
          child.once?.('spawn', () => {
            child.unref?.();
            done({ ok: true });
          });
          setTimeout(() => {
            child.unref?.();
            done({ ok: true });
          }, 150).unref?.();
          return;
        }

        // Pass target via environment variable to avoid PowerShell/cmd quoting issues with `&` or quotes.
        const psEnv = { ...env, AGY_BP_OPEN_TARGET: cleanTarget };
        const child = spawnImpl(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-WindowStyle',
            'Hidden',
            '-Command',
            'Start-Process -FilePath $env:AGY_BP_OPEN_TARGET',
          ],
          {
            env: psEnv,
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
          }
        );
        child.once?.('error', (err) => done({ ok: false, error: err?.message || 'Failed to launch Start-Process' }));
        child.once?.('spawn', () => {
          child.unref?.();
          done({ ok: true });
        });
        setTimeout(() => {
          child.unref?.();
          done({ ok: true });
        }, 150).unref?.();
      } catch (err) {
        done({ ok: false, error: err?.message || 'Unable to open target on Windows' });
      }
    });
  }

  return Promise.resolve({ ok: false, error: `Unsupported platform: ${platform}` });
}
