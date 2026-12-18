import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePaths, sanitizeSettings } from './config.mjs';
import {
  buildCandidateBinDirs,
  buildCommandInvocation,
  findExecutable,
  getPlatformLauncherHint,
  isNodeBinaryPath,
  mergeEnvWithPath,
  resolveNodeExecutable,
} from './platform-utils.mjs';

function defaultPluginRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

export function getLauncherDescriptor({
  platform = process.platform,
  homeDir = homedir(),
  env = process.env,
  pluginRoot = defaultPluginRoot(),
} = {}) {
  const paths = resolvePaths({ homeDir, platform, env });

  if (platform === 'darwin') {
    const primaryPath = join(homeDir, 'Applications', 'Antigravity (CDP).app');
    const appCandidates = ['/Applications/Antigravity.app', join(homeDir, 'Applications', 'Antigravity.app')];
    const detectedApp = appCandidates.find((p) => existsSync(p)) || '';
    return {
      platform,
      platformLabel: 'macOS',
      supported: true,
      launcherName: 'Antigravity (CDP).app',
      primaryPath,
      secondaryPath: '',
      secondaryPaths: [],
      exists: existsSync(primaryPath),
      detectedApp,
      scriptPath: join(pluginRoot, 'scripts', 'create-macos-launcher.sh'),
      hint: getPlatformLauncherHint(platform),
    };
  }

  if (platform === 'linux') {
    const xdgData = String(env?.XDG_DATA_HOME || '').trim() || join(homeDir, '.local', 'share');
    const wrapperPath = join(homeDir, '.local', 'bin', 'antigravity-cdp');
    const desktopPath = join(xdgData, 'applications', 'antigravity-cdp.desktop');
    const appCandidates = [
      '/usr/bin/antigravity',
      '/usr/local/bin/antigravity',
      '/opt/Antigravity/antigravity',
      '/opt/antigravity/antigravity',
      join(homeDir, '.local', 'bin', 'antigravity'),
    ];
    const detectedApp = appCandidates.find((p) => existsSync(p)) || '';
    return {
      platform,
      platformLabel: 'Linux',
      supported: true,
      launcherName: 'Antigravity (CDP) (.desktop)',
      primaryPath: desktopPath,
      secondaryPath: wrapperPath,
      secondaryPaths: [wrapperPath],
      exists: existsSync(wrapperPath) && existsSync(desktopPath),
      detectedApp,
      scriptPath: join(pluginRoot, 'scripts', 'create-linux-launcher.sh'),
      hint: getPlatformLauncherHint(platform),
    };
  }

  if (platform === 'win32') {
    const appData = String(env?.APPDATA || '').trim() || join(homeDir, 'AppData', 'Roaming');
    const localAppData = String(env?.LOCALAPPDATA || '').trim() || join(homeDir, 'AppData', 'Local');
    const programFiles = String(env?.ProgramFiles || 'C:\\Program Files').trim();
    const desktopLnk = join(homeDir, 'Desktop', 'Antigravity (CDP).lnk');
    const startMenuLnk = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Antigravity (CDP).lnk');
    const runtimeScript = join(paths.biliStateDir, 'launch-antigravity-cdp.mjs');
    const appCandidates = [
      join(localAppData, 'Programs', 'Antigravity', 'Antigravity.exe'),
      join(programFiles, 'Antigravity', 'Antigravity.exe'),
    ];
    const detectedApp = appCandidates.find((p) => existsSync(p)) || '';
    return {
      platform,
      platformLabel: 'Windows',
      supported: true,
      launcherName: 'Antigravity (CDP).lnk',
      primaryPath: desktopLnk,
      secondaryPath: startMenuLnk,
      secondaryPaths: [startMenuLnk, runtimeScript],
      exists: existsSync(runtimeScript) && (existsSync(desktopLnk) || existsSync(startMenuLnk)),
      detectedApp,
      scriptPath: join(pluginRoot, 'scripts', 'create-windows-launcher.ps1'),
      hint: getPlatformLauncherHint(platform),
    };
  }

  return {
    platform,
    platformLabel: platform,
    supported: false,
    launcherName: 'Antigravity (CDP)',
    primaryPath: '',
    secondaryPath: '',
    secondaryPaths: [],
    exists: false,
    detectedApp: '',
    scriptPath: '',
    hint: getPlatformLauncherHint(platform),
  };
}

export function createLauncherService({
  getSettings,
  platform = process.platform,
  homeDir = homedir(),
  env = process.env,
  execPath = process.execPath,
  pluginRoot = defaultPluginRoot(),
  execFileImpl = execFile,
} = {}) {
  function getInfo() {
    return getLauncherDescriptor({ platform, homeDir, env, pluginRoot });
  }

  function createLauncher() {
    const desc = getInfo();
    if (!desc.supported) {
      return Promise.resolve({
        ok: false,
        error: `当前平台 (${platform}) 暂不支持自动生成启动器。`,
        info: desc,
      });
    }
    if (!existsSync(desc.scriptPath)) {
      return Promise.resolve({
        ok: false,
        error: `未找到启动器生成脚本：${desc.scriptPath}`,
        info: desc,
      });
    }

    const settings = sanitizeSettings(typeof getSettings === 'function' ? getSettings() : undefined);
    const paths = resolvePaths({ homeDir, settings, platform, env });
    const binDirs = buildCandidateBinDirs({
      biliPrefixDir: paths.biliPrefixDir,
      env,
      execPath,
      homeDir,
      platform,
    });
    const envNodeBin =
      env?.AGY_NODE_BIN && isNodeBinaryPath(env.AGY_NODE_BIN, platform) ? env.AGY_NODE_BIN : '';
    const resolvedNodeBin =
      envNodeBin ||
      resolveNodeExecutable({
        candidateDirs: binDirs,
        execPath,
        platform,
        allowExecPathFallback: false,
      }) ||
      (isNodeBinaryPath(execPath, platform) ? execPath : '');
    const launcherEnv = {
      ...env,
      BILI_HOST: settings.biliHost,
      BILI_PORT: String(settings.biliPort),
      BILI_PREFIX: paths.biliPrefixDir,
    };
    if (resolvedNodeBin) {
      launcherEnv.AGY_NODE_BIN = resolvedNodeBin;
    } else {
      delete launcherEnv.AGY_NODE_BIN;
    }
    delete launcherEnv.ELECTRON_RUN_AS_NODE;
    const mergedEnv = mergeEnvWithPath(launcherEnv, binDirs, platform);

    let cmd = '';
    let args = [];
    if (platform === 'win32') {
      const psBin = findExecutable('powershell', binDirs, platform) || findExecutable('pwsh', binDirs, platform) || 'powershell.exe';
      cmd = psBin;
      args = [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        desc.scriptPath,
        '-HostAddr',
        settings.biliHost,
        '-Port',
        String(settings.biliPort),
        '-PrefixDir',
        paths.biliPrefixDir,
      ];
      if (resolvedNodeBin) {
        args.push('-NodeExe', resolvedNodeBin);
      }
    } else {
      const bashBin = findExecutable('bash', binDirs, platform) || '/bin/bash';
      cmd = bashBin;
      args = [desc.scriptPath];
    }

    const invocation = buildCommandInvocation(cmd, args, { platform, env: mergedEnv });

    return new Promise((resolveCreate) => {
      execFileImpl(
        invocation.command,
        invocation.args,
        {
          ...invocation.options,
          env: mergedEnv,
          timeout: 30_000,
          maxBuffer: 2 * 1024 * 1024,
        },
        (err, stdout, stderr) => {
          const updatedInfo = getInfo();
          const outText = String(stdout || '').trim();
          const errText = String(stderr || '').trim();
          if (err) {
            resolveCreate({
              ok: false,
              error: errText || outText || err.message || '生成启动器失败',
              output: outText,
              info: updatedInfo,
            });
            return;
          }
          resolveCreate({
            ok: true,
            message: `已生成 ${updatedInfo.platformLabel} 独立启动器：${updatedInfo.launcherName}`,
            output: outText,
            info: updatedInfo,
          });
        }
      );
    });
  }

  return {
    getInfo,
    createLauncher,
  };
}
