import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  compareSemver,
  createBiliManager,
  readBiliPackageVersionFromBin,
  validateInstallTargetVersion,
} from '../sidecars/panel/src/bili-manager.mjs';

test('compareSemver orders versions and prereleases accurately', () => {
  assert.equal(compareSemver('0.1.219', '0.1.218'), 1);
  assert.equal(compareSemver('0.1.218', '0.1.218'), 0);
  assert.equal(compareSemver('0.1.217', '0.1.218'), -1);
  assert.equal(compareSemver('1.0.0', '1.0.0-beta.1'), 1);
  assert.equal(compareSemver('v0.2.0', '0.1.999'), 1);
});

test('validateInstallTargetVersion rejects unsafe version strings', () => {
  assert.equal(validateInstallTargetVersion('latest'), 'latest');
  assert.equal(validateInstallTargetVersion('0.1.219'), '0.1.219');
  assert.throws(() => validateInstallTargetVersion('latest && rm -rf /'));
  assert.throws(() => validateInstallTargetVersion('../evil'));
});

test('readBiliPackageVersionFromBin extracts version from package tree', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-bin-'));
  try {
    const pkgDir = join(dir, 'lib', 'node_modules', 'billion-context');
    mkdirSync(join(pkgDir, 'dist'), { recursive: true });
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'billion-context', version: '0.1.218' })
    );
    const binFile = join(pkgDir, 'dist', 'index.js');
    writeFileSync(binFile, '#!/usr/bin/env node\n');

    assert.equal(readBiliPackageVersionFromBin(binFile), '0.1.218');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createBiliManager detects updates and executes npm install job safely', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-mgr-'));
  try {
    const prefixDir = join(dir, '.local');
    const binDir = join(prefixDir, 'bin');
    const pkgDir = join(prefixDir, 'lib', 'node_modules', 'billion-context');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(join(pkgDir, 'dist'), { recursive: true });

    const npmPath = join(binDir, 'npm');
    writeFileSync(npmPath, '#!/bin/sh\n');
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: 'billion-context', version: '0.1.218' }));
    writeFileSync(join(pkgDir, 'dist', 'index.js'), '#!/usr/bin/env node\n');
    writeFileSync(join(binDir, 'bili'), '#!/bin/sh\n');

    let spawnedCmd = '';
    let spawnedArgs = [];

    const mockSpawn = (cmd, args) => {
      spawnedCmd = cmd;
      spawnedArgs = args;
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setImmediate(() => {
        child.stdout.emit('data', 'added 1 package\n');
        child.emit('close', 0);
      });
      return child;
    };

    const mockFetch = async (url) => {
      if (String(url).includes('registry.npmjs.org')) {
        return { ok: true, json: async () => ({ version: '0.1.225' }) };
      }
      if (String(url).includes('/__bili/health')) {
        return { ok: true, json: async () => ({ ok: true, version: '0.1.218', pid: 99999 }) };
      }
      if (String(url).includes('/__bili/status')) {
        return { ok: true, json: async () => ({ version: '0.1.218', inFlight: 0 }) };
      }
      return { ok: false, status: 404 };
    };

    const manager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      spawnImpl: mockSpawn,
      env: { PATH: binDir },
      execPath: join(binDir, 'node'),
      platform: 'linux',
      homeDir: dir,
    });

    const info = await manager.getInfo({ checkUpdates: true });
    assert.equal(info.installed, true);
    assert.equal(info.latestVersion, '0.1.225');
    assert.equal(info.running, true);

    const startRes = manager.startInstallOrUpdate({ version: '0.1.225', action: 'update' });
    assert.equal(startRes.ok, true);
    assert.equal(spawnedCmd, npmPath);
    assert.deepEqual(spawnedArgs, [
      'install',
      '-g',
      'billion-context@0.1.225',
      '--prefix',
      prefixDir,
      '--no-fund',
      '--no-audit',
    ]);

    await new Promise((r) => setTimeout(r, 30));
    const finished = manager.getJob();
    assert.equal(finished.state, 'succeeded');
    assert.equal(finished.exitCode, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createBiliManager handles Windows flat prefix, npm.cmd -> npm-cli.js, and direct node entry startup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-mgr-win-'));
  try {
    const prefixDir = join(dir, '.local');
    const pkgDir = join(prefixDir, 'node_modules', 'billion-context');
    const nodeDir = join(dir, 'nodejs');
    mkdirSync(join(pkgDir, 'dist'), { recursive: true });
    mkdirSync(join(nodeDir, 'node_modules', 'npm', 'bin'), { recursive: true });

    const nodeExe = join(nodeDir, 'node.exe');
    const npmCmd = join(nodeDir, 'npm.cmd');
    const npmCli = join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const biliEntry = join(pkgDir, 'dist', 'index.js');

    writeFileSync(nodeExe, '');
    writeFileSync(npmCmd, '@echo off\r\n');
    writeFileSync(npmCli, '// npm-cli\n');
    writeFileSync(join(prefixDir, 'bili.cmd'), '@echo off\r\n');
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'billion-context', version: '0.1.220', bin: { bili: 'dist/index.js' } })
    );
    writeFileSync(biliEntry, '// bili\n');

    const spawns = [];
    const mockSpawn = (cmd, args, opts) => {
      spawns.push({ cmd, args, opts });
      const child = new EventEmitter();
      child.pid = 42424;
      child.unref = () => {};
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setImmediate(() => {
        child.stdout.emit('data', 'ok\n');
        child.emit('close', 0);
      });
      return child;
    };

    let healthCalls = 0;
    const mockFetch = async (url) => {
      if (String(url).includes('/__bili/health')) {
        healthCalls += 1;
        // Offline before startProxy, online after spawn
        if (healthCalls >= 3) {
          return { ok: true, json: async () => ({ ok: true, version: '0.1.220', pid: 42424 }) };
        }
        throw new Error('ECONNREFUSED');
      }
      return { ok: false, status: 404 };
    };

    const manager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      spawnImpl: mockSpawn,
      env: { Path: nodeDir },
      execPath: nodeExe,
      platform: 'win32',
      homeDir: dir,
    });

    const info = await manager.getInfo({ checkUpdates: false });
    assert.equal(info.installed, true);
    assert.equal(info.installedVersion, '0.1.220');
    assert.equal(info.biliEntryScript, realpathSync(biliEntry));

    // Install uses node.exe + npm-cli.js directly (avoids .cmd EINVAL) with windowsHide: true
    const installRes = manager.startInstallOrUpdate({ version: 'latest', action: 'update' });
    assert.equal(installRes.ok, true);
    assert.equal(spawns[0].cmd, nodeExe);
    assert.equal(spawns[0].args[0], npmCli);
    assert.equal(spawns[0].opts.windowsHide, true);

    await new Promise((r) => setTimeout(r, 30));

    // startProxy runs node.exe <dist/index.js> directly (not bili.cmd)
    const startProxyRes = await manager.startProxy();
    assert.equal(startProxyRes.ok, true);
    assert.equal(spawns[1].cmd, nodeExe);
    assert.equal(spawns[1].args[0], realpathSync(biliEntry));
    assert.equal(spawns[1].args[1], 'start');
    assert.equal(spawns[1].opts.windowsHide, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createBiliManager prefers standalone node over Electron execPath and strips ELECTRON_RUN_AS_NODE', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-mgr-electron-'));
  try {
    const prefixDir = join(dir, '.local');
    const binDir = join(prefixDir, 'bin');
    const appDir = join(dir, 'opt', 'Antigravity');
    const pkgDir = join(prefixDir, 'lib', 'node_modules', 'billion-context');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });
    mkdirSync(join(pkgDir, 'dist'), { recursive: true });

    const standaloneNode = join(binDir, 'node');
    const electronBin = join(appDir, 'antigravity');
    const biliEntry = join(pkgDir, 'dist', 'index.js');
    writeFileSync(standaloneNode, '#!/bin/sh\n');
    writeFileSync(electronBin, '#!/bin/sh\n');
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'billion-context', version: '0.1.219', bin: { bili: 'dist/index.js' } })
    );
    writeFileSync(biliEntry, '// bili\n');

    const spawns = [];
    const mockSpawn = (cmd, args, opts) => {
      spawns.push({ cmd, args, opts });
      const child = new EventEmitter();
      child.pid = 51515;
      child.unref = () => {};
      return child;
    };

    let healthCalls = 0;
    const mockFetch = async (url) => {
      if (String(url).includes('/__bili/health')) {
        healthCalls += 1;
        if (healthCalls >= 2) {
          return { ok: true, json: async () => ({ ok: true, version: '0.1.219', pid: 51515 }) };
        }
        throw new Error('ECONNREFUSED');
      }
      return { ok: false, status: 404 };
    };

    const manager = createBiliManager({
      getSettings: () => ({ biliHost: '127.0.0.1', biliPort: 18789, biliPrefix: prefixDir }),
      fetchImpl: mockFetch,
      spawnImpl: mockSpawn,
      env: { PATH: binDir, ELECTRON_RUN_AS_NODE: '1' },
      execPath: electronBin,
      platform: 'linux',
      homeDir: dir,
    });

    const startRes = await manager.startProxy();
    assert.equal(startRes.ok, true);
    assert.equal(spawns.length, 1);
    assert.equal(realpathSync(spawns[0].cmd), realpathSync(standaloneNode));
    assert.equal(realpathSync(spawns[0].args[0]), realpathSync(biliEntry));
    assert.equal(Object.prototype.hasOwnProperty.call(spawns[0].opts.env, 'ELECTRON_RUN_AS_NODE'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
