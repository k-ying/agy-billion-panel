import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createLauncherService,
  getLauncherDescriptor,
} from '../sidecars/panel/src/launcher-service.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('getLauncherDescriptor resolves macOS, Linux, and Windows independent launcher paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-launcher-'));
  try {
    const mac = getLauncherDescriptor({ platform: 'darwin', homeDir: root, env: {} });
    assert.equal(mac.supported, true);
    assert.equal(mac.platformLabel, 'macOS');
    assert.equal(mac.primaryPath, join(root, 'Applications', 'Antigravity (CDP).app'));
    assert.equal(mac.exists, false);

    mkdirSync(mac.primaryPath, { recursive: true });
    const macAfter = getLauncherDescriptor({ platform: 'darwin', homeDir: root, env: {} });
    assert.equal(macAfter.exists, true);

    const linux = getLauncherDescriptor({
      platform: 'linux',
      homeDir: root,
      env: { XDG_DATA_HOME: join(root, 'xdg-data') },
    });
    assert.equal(linux.supported, true);
    assert.equal(linux.platformLabel, 'Linux');
    assert.equal(linux.primaryPath, join(root, 'xdg-data', 'applications', 'antigravity-cdp.desktop'));
    assert.equal(linux.secondaryPath, join(root, '.local', 'bin', 'antigravity-cdp'));
    assert.equal(linux.exists, false);

    const win = getLauncherDescriptor({
      platform: 'win32',
      homeDir: root,
      env: { APPDATA: join(root, 'Roaming'), XDG_STATE_HOME: join(root, 'state') },
    });
    assert.equal(win.supported, true);
    assert.equal(win.platformLabel, 'Windows');
    assert.equal(win.primaryPath, join(root, 'Desktop', 'Antigravity (CDP).lnk'));
    assert.equal(win.exists, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLauncherService invokes platform generator script with configured bili settings', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-launcher-run-'));
  try {
    const fakePluginRoot = join(root, 'plugin');
    mkdirSync(join(fakePluginRoot, 'scripts'), { recursive: true });
    const psScript = join(fakePluginRoot, 'scripts', 'create-windows-launcher.ps1');
    const shScript = join(fakePluginRoot, 'scripts', 'create-linux-launcher.sh');
    writeFileSync(psScript, '# win script\n');
    writeFileSync(shScript, '#!/usr/bin/env bash\n');

    // 1. Windows PowerShell invocation
    let winCall = null;
    const winSvc = createLauncherService({
      platform: 'win32',
      homeDir: root,
      env: { APPDATA: join(root, 'Roaming'), PATH: '' },
      pluginRoot: fakePluginRoot,
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 19999, biliPrefix: join(root, '.local') }),
      execFileImpl: (cmd, args, opts, cb) => {
        winCall = { cmd, args, opts };
        cb(null, 'Created Antigravity (CDP).lnk\n', '');
      },
    });
    const winRes = await winSvc.createLauncher();
    assert.equal(winRes.ok, true);
    assert.match(winCall.cmd, /powershell/i);
    assert.ok(winCall.args.includes('-ExecutionPolicy'));
    assert.ok(winCall.args.includes(psScript));
    assert.ok(winCall.args.includes('19999'));
    assert.equal(winCall.opts.windowsHide, true);

    // 2. Linux bash invocation
    let linuxCall = null;
    const linuxSvc = createLauncherService({
      platform: 'linux',
      homeDir: root,
      env: { PATH: '/usr/bin:/bin' },
      pluginRoot: fakePluginRoot,
      execPath: '/usr/bin/node',
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: join(root, '.local') }),
      execFileImpl: (cmd, args, opts, cb) => {
        linuxCall = { cmd, args, opts };
        cb(null, 'Created Linux launcher\n', '');
      },
    });
    const linuxRes = await linuxSvc.createLauncher();
    assert.equal(linuxRes.ok, true);
    assert.match(linuxCall.cmd, /bash/i);
    assert.deepEqual(linuxCall.args, [shScript]);
    assert.equal(linuxCall.opts.env.BILI_PORT, '18789');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createLauncherService avoids passing Electron host binary as AGY_NODE_BIN / -NodeExe', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-launcher-electron-'));
  try {
    const fakePluginRoot = join(root, 'plugin');
    const prefixDir = join(root, '.local');
    const binDir = join(prefixDir, 'bin');
    const appDir = join(root, 'Antigravity');
    mkdirSync(join(fakePluginRoot, 'scripts'), { recursive: true });
    mkdirSync(binDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });

    const shScript = join(fakePluginRoot, 'scripts', 'create-linux-launcher.sh');
    const psScript = join(fakePluginRoot, 'scripts', 'create-windows-launcher.ps1');
    const fakeNode = join(binDir, 'node');
    const fakeElectronLinux = join(appDir, 'antigravity');
    const fakeElectronWin = join(appDir, 'Antigravity.exe');
    writeFileSync(shScript, '#!/usr/bin/env bash\n');
    writeFileSync(psScript, '# win script\n');
    writeFileSync(fakeNode, '#!/bin/sh\n');
    writeFileSync(fakeElectronLinux, '#!/bin/sh\n');
    writeFileSync(fakeElectronWin, '');

    // Linux: resolves standalone node from prefix/PATH instead of Electron execPath
    let linuxCall = null;
    const linuxSvc = createLauncherService({
      platform: 'linux',
      homeDir: root,
      env: { PATH: binDir, ELECTRON_RUN_AS_NODE: '1' },
      pluginRoot: fakePluginRoot,
      execPath: fakeElectronLinux,
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      execFileImpl: (cmd, args, opts, cb) => {
        linuxCall = { cmd, args, opts };
        cb(null, 'Created Linux launcher\n', '');
      },
    });
    const linuxRes = await linuxSvc.createLauncher();
    assert.equal(linuxRes.ok, true);
    assert.equal(linuxCall.opts.env.AGY_NODE_BIN, fakeNode);
    assert.equal(Object.prototype.hasOwnProperty.call(linuxCall.opts.env, 'ELECTRON_RUN_AS_NODE'), false);

    // Windows: when no standalone node.exe exists, omits -NodeExe rather than passing Antigravity.exe
    const winHome = join(root, 'win-home');
    const winPrefix = join(winHome, '.local');
    mkdirSync(winHome, { recursive: true });
    let winCall = null;
    const winSvc = createLauncherService({
      platform: 'win32',
      homeDir: winHome,
      env: {
        APPDATA: join(winHome, 'Roaming'),
        LOCALAPPDATA: join(winHome, 'Local'),
        ProgramFiles: join(winHome, 'ProgramFiles'),
        'ProgramFiles(x86)': join(winHome, 'ProgramFilesX86'),
        SystemRoot: join(winHome, 'Windows'),
        PATH: '',
      },
      pluginRoot: fakePluginRoot,
      execPath: fakeElectronWin,
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: winPrefix }),
      execFileImpl: (cmd, args, opts, cb) => {
        winCall = { cmd, args, opts };
        cb(null, 'Created Windows launcher\n', '');
      },
    });
    const winRes = await winSvc.createLauncher();
    assert.equal(winRes.ok, true);
    assert.equal(winCall.args.includes('-NodeExe'), false);
    assert.equal(winCall.args.includes(fakeElectronWin), false);
    assert.equal(winCall.opts.env.AGY_NODE_BIN, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test(
  'Linux launcher watcher stops Electron-named bili on Antigravity exit without self-preservation deadlock',
  { skip: process.platform !== 'linux' },
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'agy-bp-linux-watcher-'));
    const spawnedPids = [];
    const killQuiet = (pid) => {
      if (!pid || pid <= 0) return;
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already exited
      }
    };
    const isAlive = (pid) => {
      if (!pid || pid <= 0) return false;
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };

    try {
      const homeDir = join(root, 'home');
      const xdgData = join(root, 'xdg-data');
      const xdgState = join(root, 'xdg-state');
      const stateDir = join(xdgState, 'billion-context-antigravity');
      const optDir = join(root, 'opt', 'Antigravity');
      const biliPkgDir = join(root, 'lib', 'node_modules', 'billion-context', 'dist');
      mkdirSync(homeDir, { recursive: true });
      mkdirSync(xdgData, { recursive: true });
      mkdirSync(stateDir, { recursive: true });
      mkdirSync(optDir, { recursive: true });
      mkdirSync(biliPkgDir, { recursive: true });

      // Use a unique mock binary name backed by the real node ELF binary so argv[0] matches TARGET_BIN
      // without colliding with any real Antigravity IDE open on the host machine.
      const mockAppName = `agy-mock-app-${process.pid}`;
      const mockAppBin = join(optDir, mockAppName);
      symlinkSync(process.execPath, mockAppBin);

      const mockBiliScript = join(biliPkgDir, 'index.js');
      writeFileSync(mockBiliScript, 'setInterval(() => {}, 1000);\n');

      const wrapperBin = join(homeDir, '.local', 'bin', 'antigravity-cdp');
      const scriptPath = join(REPO_ROOT, 'scripts', 'create-linux-launcher.sh');

      // Generate wrapper while intentionally passing Electron binary as polluted AGY_NODE_BIN
      execFileSync('bash', [scriptPath], {
        env: {
          ...process.env,
          HOME: homeDir,
          XDG_DATA_HOME: xdgData,
          XDG_STATE_HOME: xdgState,
          AGY_APP_BIN: mockAppBin,
          AGY_NODE_BIN: mockAppBin,
          AGY_LINUX_LAUNCHER_BIN: wrapperBin,
        },
        encoding: 'utf8',
      });

      // Generated wrapper must pass bash -n and must NOT bake mockAppBin as NODE_BIN
      execFileSync('bash', ['-n', wrapperBin], { encoding: 'utf8' });
      const wrapperText = readFileSync(wrapperBin, 'utf8');
      assert.doesNotMatch(wrapperText, new RegExp(`NODE_BIN="${mockAppBin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
      assert.match(wrapperText, /agy-bili-watcher-v3/);

      // 1. Spawn a mock Antigravity GUI process using mockAppBin (`--` passes flags as script args to node)
      const mockGui = spawn(mockAppBin, ['-e', 'setInterval(() => {}, 1000)', '--', '--remote-debugging-port=0'], {
        stdio: 'ignore',
      });
      spawnedPids.push(mockGui.pid);

      // 2. Spawn a mock Electron-named bili process (same executable path as Antigravity!)
      const mockBili = spawn(mockAppBin, [mockBiliScript, 'start', '--host', '127.0.0.1', '--port', '19999'], {
        stdio: 'ignore',
      });
      spawnedPids.push(mockBili.pid);

      // 3. Spawn an unrelated process that mentions mockAppName in its arguments
      const unrelated = spawn(
        process.execPath,
        ['-e', 'setInterval(() => {}, 1000)', '--', `--log=${mockAppBin}`, mockAppName],
        { stdio: 'ignore' }
      );
      spawnedPids.push(unrelated.pid);

      const biliPidFile = join(stateDir, 'bili.pid');
      const watcherPidFile = join(stateDir, 'watcher.pid');
      writeFileSync(biliPidFile, `${mockBili.pid}\n`, 'utf8');

      // Extract the exact watcher inline script generated by create-linux-launcher.sh and unescape '\'' -> '
      const watcherMatch = wrapperText.match(/nohup bash -c '([\s\S]*?)' _ "\$\{BILI_PID_FILE\}"/);
      assert.ok(watcherMatch, 'Expected generated watcher block in antigravity-cdp wrapper');
      // Use a shorter poll interval in test (0.2s instead of 3s / 1.5s) while running the exact generated agy_alive + kill logic
      const fastWatcherScript = watcherMatch[1]
        .replace(/'\\''/g, "'")
        .replace(/sleep 3/g, 'sleep 0.2')
        .replace(/sleep 1\.5/g, 'sleep 0.2');

      const watcher = spawn(
        'bash',
        [
          '-c',
          fastWatcherScript,
          '_',
          biliPidFile,
          watcherPidFile,
          mockAppBin,
          mockAppName,
          mockAppBin,
          mockAppName,
          'agy-bili-watcher-v3',
        ],
        { stdio: 'ignore' }
      );
      spawnedPids.push(watcher.pid);

      // Wait briefly and verify: while mockGui is alive, mockBili MUST remain alive
      await new Promise((r) => setTimeout(r, 700));
      assert.equal(isAlive(mockGui.pid), true, 'mockGui should be alive');
      assert.equal(isAlive(mockBili.pid), true, 'mockBili should stay alive while Antigravity is running');
      assert.equal(existsSync(watcherPidFile), true, 'watcher.pid should be written');

      // Now quit ONLY mockGui; mockBili (running under mockAppBin!) and unrelated (with mockAppName in args!) remain
      process.kill(mockGui.pid, 'SIGTERM');

      // Wait up to 4s for watcher to detect Antigravity exit and stop mockBili cleanly
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline && (isAlive(mockBili.pid) || existsSync(watcherPidFile))) {
        await new Promise((r) => setTimeout(r, 100));
      }

      assert.equal(isAlive(mockBili.pid), false, 'watcher must kill Electron-named bili after Antigravity exits');
      assert.equal(existsSync(biliPidFile), false, 'watcher must clean up bili.pid');
      assert.equal(existsSync(watcherPidFile), false, 'watcher must clean up watcher.pid');
      assert.equal(isAlive(unrelated.pid), true, 'watcher must NOT affect unrelated processes mentioning Antigravity');

      // Also verify legacy pre-v2 watcher replacement logic in NEED_WATCHER
      // (mirrors real legacy watcher `while agy_alive; do sleep ...; done` with a short sleep so bash processes SIGTERM promptly)
      const legacyWatcher = spawn('bash', ['-c', 'agy_alive() { :; }; while true; do sleep 0.2; done'], { stdio: 'ignore' });
      spawnedPids.push(legacyWatcher.pid);
      writeFileSync(watcherPidFile, `${legacyWatcher.pid}\n`, 'utf8');
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(isAlive(legacyWatcher.pid), true);

      const needWatcherMatch = wrapperText.match(/NEED_WATCHER=1[\s\S]*?\nfi\n/);
      assert.ok(needWatcherMatch, 'Expected NEED_WATCHER block in generated wrapper');
      const needResult = execFileSync(
        'bash',
        ['-c', `WATCHER_PID_FILE="$1"\n${needWatcherMatch[0]}\necho "NEED_WATCHER=$NEED_WATCHER"`, '_', watcherPidFile],
        { encoding: 'utf8' }
      ).trim();
      assert.equal(needResult, 'NEED_WATCHER=1', 'legacy watcher must trigger upgrade to v3 watcher');

      const legacyDeadline = Date.now() + 2000;
      while (Date.now() < legacyDeadline && isAlive(legacyWatcher.pid)) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(isAlive(legacyWatcher.pid), false, 'legacy stuck watcher must be terminated on upgrade');
    } finally {
      for (const pid of spawnedPids) killQuiet(pid);
      rmSync(root, { recursive: true, force: true });
    }
  }
);

test(
  'Linux launcher watcher tracks symlink-renamed Antigravity binary, upgrades v2 watcher, and falls back missing NODE_BIN',
  { skip: process.platform !== 'linux' },
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'agy-bp-linux-symlink-'));
    const spawnedPids = [];
    const killQuiet = (pid) => {
      if (!pid || pid <= 0) return;
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already exited
      }
    };
    const isAlive = (pid) => {
      if (!pid || pid <= 0) return false;
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };

    try {
      const homeDir = join(root, 'home');
      const xdgData = join(root, 'xdg-data');
      const xdgState = join(root, 'xdg-state');
      const stateDir = join(xdgState, 'billion-context-antigravity');
      const usrBinDir = join(root, 'usr', 'bin');
      const optDir = join(root, 'opt', 'Antigravity');
      const biliPkgDir = join(root, 'lib', 'node_modules', 'billion-context', 'dist');
      mkdirSync(homeDir, { recursive: true });
      mkdirSync(xdgData, { recursive: true });
      mkdirSync(stateDir, { recursive: true });
      mkdirSync(usrBinDir, { recursive: true });
      mkdirSync(optDir, { recursive: true });
      mkdirSync(biliPkgDir, { recursive: true });

      // Simulate /usr/bin/antigravity -> /opt/Antigravity/antigravity-app (symlink pointing to renamed real binary)
      const realAppName = `agy-renamed-app-${process.pid}`;
      const symlinkName = `agy-symlink-${process.pid}`;
      const realAppBin = join(optDir, realAppName);
      const symlinkBin = join(usrBinDir, symlinkName);
      symlinkSync(process.execPath, realAppBin);
      symlinkSync(realAppBin, symlinkBin);

      const mockBiliScript = join(biliPkgDir, 'index.js');
      writeFileSync(mockBiliScript, 'setInterval(() => {}, 1000);\n');

      const wrapperBin = join(homeDir, '.local', 'bin', 'antigravity-cdp');
      const scriptPath = join(REPO_ROOT, 'scripts', 'create-linux-launcher.sh');
      execFileSync('bash', [scriptPath], {
        env: {
          ...process.env,
          HOME: homeDir,
          XDG_DATA_HOME: xdgData,
          XDG_STATE_HOME: xdgState,
          AGY_APP_BIN: symlinkBin,
          AGY_LINUX_LAUNCHER_BIN: wrapperBin,
        },
        encoding: 'utf8',
      });

      execFileSync('bash', ['-n', wrapperBin], { encoding: 'utf8' });
      const wrapperText = readFileSync(wrapperBin, 'utf8');

      // 1. Verify runtime NODE_BIN fallback resolves a working node when the baked path disappears
      const nodeFallbackMatch = wrapperText.match(/if \[\[ ! -x "\$\{NODE_BIN\}" \]\]; then[\s\S]*?\nfi\n/);
      assert.ok(nodeFallbackMatch, 'Expected runtime NODE_BIN fallback block in generated wrapper');
      const resolvedNode = execFileSync(
        'bash',
        [
          '-c',
          `NODE_BIN="${join(root, 'missing', 'node')}"\n${nodeFallbackMatch[0]}\necho "$NODE_BIN"`,
        ],
        { encoding: 'utf8' }
      ).trim();
      assert.ok(resolvedNode && existsSync(resolvedNode), `Expected fallback node to resolve, got: ${resolvedNode}`);

      // 2. Spawn GUI under the RENAMED real binary (realAppBin), while watcher was configured with symlinkBin
      const mockGui = spawn(realAppBin, ['-e', 'setInterval(() => {}, 1000)', '--', '--remote-debugging-port=0'], {
        stdio: 'ignore',
      });
      spawnedPids.push(mockGui.pid);

      const mockBili = spawn(process.execPath, [mockBiliScript, 'start', '--host', '127.0.0.1', '--port', '19998'], {
        stdio: 'ignore',
      });
      spawnedPids.push(mockBili.pid);

      const biliPidFile = join(stateDir, 'bili.pid');
      const watcherPidFile = join(stateDir, 'watcher.pid');
      writeFileSync(biliPidFile, `${mockBili.pid}\n`, 'utf8');

      const watcherMatch = wrapperText.match(/nohup bash -c '([\s\S]*?)' _ "\$\{BILI_PID_FILE\}"/);
      assert.ok(watcherMatch, 'Expected generated watcher block');
      const fastWatcherScript = watcherMatch[1]
        .replace(/'\\''/g, "'")
        .replace(/sleep 3/g, 'sleep 0.2')
        .replace(/sleep 1\.5/g, 'sleep 0.2');

      const watcher = spawn(
        'bash',
        [
          '-c',
          fastWatcherScript,
          '_',
          biliPidFile,
          watcherPidFile,
          symlinkBin,
          symlinkName,
          realAppBin,
          realAppName,
          'agy-bili-watcher-v3',
        ],
        { stdio: 'ignore' }
      );
      spawnedPids.push(watcher.pid);

      // Must NOT falsely kill mockBili while realAppBin is running!
      await new Promise((r) => setTimeout(r, 900));
      assert.equal(isAlive(mockGui.pid), true, 'renamed mockGui should remain alive');
      assert.equal(isAlive(mockBili.pid), true, 'watcher must NOT falsely kill bili when binary is symlink-renamed');

      // Quit realAppBin -> watcher must detect exit and stop mockBili cleanly
      process.kill(mockGui.pid, 'SIGTERM');
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline && (isAlive(mockBili.pid) || existsSync(watcherPidFile))) {
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal(isAlive(mockBili.pid), false, 'watcher must kill bili after symlink-renamed Antigravity exits');
      assert.equal(existsSync(biliPidFile), false, 'bili.pid must be removed');
      assert.equal(existsSync(watcherPidFile), false, 'watcher.pid must be removed');

      // 3. Verify v2 watcher is also cleanly replaced by v3
      const v2Watcher = spawn('bash', ['-c', 'while true; do sleep 0.2; done', '_', 'agy-bili-watcher-v2'], {
        stdio: 'ignore',
      });
      spawnedPids.push(v2Watcher.pid);
      writeFileSync(watcherPidFile, `${v2Watcher.pid}\n`, 'utf8');
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(isAlive(v2Watcher.pid), true);

      const needWatcherMatch = wrapperText.match(/NEED_WATCHER=1[\s\S]*?\nfi\n/);
      assert.ok(needWatcherMatch);
      const needResult = execFileSync(
        'bash',
        ['-c', `WATCHER_PID_FILE="$1"\n${needWatcherMatch[0]}\necho "NEED_WATCHER=$NEED_WATCHER"`, '_', watcherPidFile],
        { encoding: 'utf8' }
      ).trim();
      assert.equal(needResult, 'NEED_WATCHER=1', 'v2 watcher must trigger upgrade to v3 watcher');

      const v2Deadline = Date.now() + 2000;
      while (Date.now() < v2Deadline && isAlive(v2Watcher.pid)) {
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(isAlive(v2Watcher.pid), false, 'older v2 watcher must be terminated on upgrade');
    } finally {
      for (const pid of spawnedPids) killQuiet(pid);
      rmSync(root, { recursive: true, force: true });
    }
  }
);
