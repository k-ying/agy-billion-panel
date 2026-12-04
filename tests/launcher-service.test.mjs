import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createLauncherService,
  getLauncherDescriptor,
} from '../sidecars/panel/src/launcher-service.mjs';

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
