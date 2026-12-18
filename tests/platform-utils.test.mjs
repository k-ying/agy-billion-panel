import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildCandidateBinDirs,
  buildCommandInvocation,
  findExecutable,
  getEnvPath,
  getPlatformLauncherHint,
  isNodeBinaryPath,
  mergeEnvWithPath,
  normalizePathForCompare,
  openExternalTarget,
  quoteWindowsCmdArg,
  readBiliPackageInfo,
  resolveNodeExecutable,
  resolveNpmCliScript,
} from '../sidecars/panel/src/platform-utils.mjs';

test('mergeEnvWithPath deduplicates mixed-case Path/PATH keys on Windows and preserves order', () => {
  const merged = mergeEnvWithPath(
    { Path: 'C:\\Windows\\System32;C:\\Tools', PATH: 'C:\\Legacy', FOO: 'bar' },
    ['C:\\Users\\alice\\.local', 'C:\\Tools'],
    'win32'
  );
  assert.equal(merged.FOO, 'bar');
  assert.equal(Object.prototype.hasOwnProperty.call(merged, 'Path'), false);
  assert.equal(getEnvPath(merged), 'C:\\Users\\alice\\.local;C:\\Tools;C:\\Windows\\System32;C:\\Legacy');

  const posix = mergeEnvWithPath({ PATH: '/usr/bin:/bin' }, ['/home/a/.local/bin', '/usr/bin'], 'linux');
  assert.equal(posix.PATH, '/home/a/.local/bin:/usr/bin:/bin');
});

test('buildCommandInvocation wraps .cmd/.bat via ComSpec on Windows and rejects control chars', () => {
  const inv = buildCommandInvocation('C:\\Program Files\\nodejs\\npm.cmd', ['install', '-g', 'billion-context@latest'], {
    platform: 'win32',
    env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
  });
  assert.equal(inv.command, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(inv.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.match(inv.args[3], /npm\.cmd/);
  assert.equal(inv.options.shell, false);
  assert.equal(inv.options.windowsHide, true);
  assert.equal(inv.options.windowsVerbatimArguments, true);

  const directExe = buildCommandInvocation('C:\\Program Files\\nodejs\\node.exe', ['-v'], { platform: 'win32' });
  assert.equal(directExe.command, 'C:\\Program Files\\nodejs\\node.exe');
  assert.deepEqual(directExe.args, ['-v']);
  assert.equal(directExe.options.windowsHide, true);

  assert.throws(() => quoteWindowsCmdArg('bad\narg'), /forbidden control/i);
  assert.equal(quoteWindowsCmdArg('100% "ok"'), '"100%% ""ok"""');
});

test('readBiliPackageInfo resolves Windows flat npm prefix layout and POSIX lib layout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-plat-bili-'));
  try {
    // 1. Windows flat prefix: <prefix>\bili.cmd + <prefix>\node_modules\billion-context\package.json
    const winPrefix = join(dir, 'win-local');
    const winPkg = join(winPrefix, 'node_modules', 'billion-context');
    mkdirSync(join(winPkg, 'dist'), { recursive: true });
    writeFileSync(join(winPrefix, 'bili.cmd'), '@echo off\r\n');
    writeFileSync(
      join(winPkg, 'package.json'),
      JSON.stringify({ name: 'billion-context', version: '0.1.230', bin: { bili: 'dist/index.js' } })
    );
    writeFileSync(join(winPkg, 'dist', 'index.js'), 'console.log("ok");\n');

    const winInfo = readBiliPackageInfo({
      biliBin: join(winPrefix, 'bili.cmd'),
      biliPrefixDir: winPrefix,
    });
    assert.equal(winInfo.version, '0.1.230');
    assert.equal(winInfo.entryScript, realpathSync(join(winPkg, 'dist', 'index.js')));

    // Also test resolveNpmCliScript for Windows flat npm layout
    const fakeNodeDir = join(dir, 'nodejs');
    mkdirSync(join(fakeNodeDir, 'node_modules', 'npm', 'bin'), { recursive: true });
    writeFileSync(join(fakeNodeDir, 'npm.cmd'), '@echo off\r\n');
    writeFileSync(join(fakeNodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), '// npm\n');
    assert.equal(
      resolveNpmCliScript(join(fakeNodeDir, 'npm.cmd')),
      join(fakeNodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js')
    );

    // 2. findExecutable picks .cmd on win32 and respects platform candidate dirs
    const foundBili = findExecutable('bili', [winPrefix], 'win32');
    assert.equal(foundBili, join(winPrefix, 'bili.cmd'));

    const winDirs = buildCandidateBinDirs({
      biliPrefixDir: winPrefix,
      homeDir: dir,
      env: { APPDATA: join(dir, 'AppData', 'Roaming'), LOCALAPPDATA: join(dir, 'AppData', 'Local') },
      platform: 'win32',
    });
    assert.equal(winDirs[0], winPrefix);
    assert.ok(winDirs.some((d) => d.includes('Antigravity')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('normalizePathForCompare and getPlatformLauncherHint handle all three OSes', () => {
  assert.equal(normalizePathForCompare('C:/Users/Alice/Plugin/', 'win32'), 'c:\\users\\alice\\plugin');
  assert.equal(normalizePathForCompare('/Users/Alice/Plugin/', 'darwin'), '/Users/Alice/Plugin');
  assert.match(getPlatformLauncherHint('win32'), /Antigravity \(CDP\)/);
  assert.match(getPlatformLauncherHint('linux'), /Antigravity \(CDP\)/);
  assert.match(getPlatformLauncherHint('darwin'), /Antigravity \(CDP\)\.app/);
});

test('openExternalTarget uses detached spawn on Linux and PowerShell/explorer on Windows', async () => {
  // Linux: detached spawn, no 5s pipe-hang timeout
  let linuxCaptured = null;
  const linuxRes = await openExternalTarget('http://127.0.0.1:18789/__bili/?a=1&b=2', {
    platform: 'linux',
    env: { PATH: '' },
    spawnImpl: (cmd, args, opts) => {
      linuxCaptured = { cmd, args, opts };
      const child = new EventEmitter();
      child.unref = () => {};
      setImmediate(() => child.emit('spawn'));
      return child;
    },
  });
  assert.equal(linuxRes.ok, true);
  assert.equal(linuxCaptured.cmd, 'xdg-open');
  assert.deepEqual(linuxCaptured.args, ['http://127.0.0.1:18789/__bili/?a=1&b=2']);
  assert.equal(linuxCaptured.opts.detached, true);
  assert.equal(linuxCaptured.opts.stdio, 'ignore');

  // Windows URL: hidden PowerShell Start-Process with target in env (safe with &)
  let winUrlCaptured = null;
  const winUrlRes = await openExternalTarget('http://127.0.0.1:18789/__bili/?a=1&b=2', {
    platform: 'win32',
    env: { PATH: '' },
    spawnImpl: (cmd, args, opts) => {
      winUrlCaptured = { cmd, args, opts };
      const child = new EventEmitter();
      child.unref = () => {};
      setImmediate(() => child.emit('spawn'));
      return child;
    },
  });
  assert.equal(winUrlRes.ok, true);
  assert.match(winUrlCaptured.cmd, /powershell/i);
  assert.equal(winUrlCaptured.opts.windowsHide, true);
  assert.equal(winUrlCaptured.opts.detached, true);
  assert.equal(winUrlCaptured.opts.env.AGY_BP_OPEN_TARGET, 'http://127.0.0.1:18789/__bili/?a=1&b=2');

  // Windows reveal: detached explorer.exe /select,...
  let winRevealCaptured = null;
  const winRevealRes = await openExternalTarget('C:\\Users\\alice\\bili.log', {
    reveal: true,
    platform: 'win32',
    spawnImpl: (cmd, args, opts) => {
      winRevealCaptured = { cmd, args, opts };
      const child = new EventEmitter();
      child.unref = () => {};
      setImmediate(() => child.emit('spawn'));
      return child;
    },
  });
  assert.equal(winRevealRes.ok, true);
  assert.equal(winRevealCaptured.cmd, 'explorer.exe');
  assert.deepEqual(winRevealCaptured.args, ['/select,C:\\Users\\alice\\bili.log']);
  assert.equal(winRevealCaptured.opts.detached, true);
});

test('isNodeBinaryPath and resolveNodeExecutable prefer standalone node over Electron host binaries', () => {
  assert.equal(isNodeBinaryPath('/usr/bin/node', 'linux'), true);
  assert.equal(isNodeBinaryPath('/home/alice/.local/bin/node22', 'linux'), true);
  assert.equal(isNodeBinaryPath('/opt/Antigravity/antigravity', 'linux'), false);
  assert.equal(isNodeBinaryPath('/Applications/Antigravity.app/Contents/MacOS/Antigravity', 'darwin'), false);
  assert.equal(isNodeBinaryPath('C:\\Program Files\\nodejs\\node.exe', 'win32'), true);
  assert.equal(isNodeBinaryPath('C:\\Users\\alice\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe', 'win32'), false);

  const dir = mkdtempSync(join(tmpdir(), 'agy-bp-node-resolve-'));
  try {
    const binDir = join(dir, 'bin');
    const appDir = join(dir, 'Antigravity');
    mkdirSync(binDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });

    const fakeElectron = join(appDir, 'antigravity');
    const fakeNode = join(binDir, 'node');
    writeFileSync(fakeElectron, '#!/bin/sh\n');
    writeFileSync(fakeNode, '#!/bin/sh\n');

    // Prefers standalone node from candidateDirs when execPath is Electron binary
    assert.equal(
      resolveNodeExecutable({ candidateDirs: [binDir], execPath: fakeElectron, platform: 'linux' }),
      fakeNode
    );

    // Falls back to Electron execPath only when no standalone node exists and fallback is allowed
    const emptyDir = join(dir, 'empty');
    mkdirSync(emptyDir, { recursive: true });
    assert.equal(
      resolveNodeExecutable({
        candidateDirs: [emptyDir],
        execPath: fakeElectron,
        platform: 'linux',
        allowExecPathFallback: true,
      }),
      fakeElectron
    );
    assert.equal(
      resolveNodeExecutable({
        candidateDirs: [emptyDir],
        execPath: fakeElectron,
        platform: 'linux',
        allowExecPathFallback: false,
      }),
      ''
    );

    // Uses execPath directly when it is already a standalone node binary
    assert.equal(
      resolveNodeExecutable({ candidateDirs: [emptyDir], execPath: fakeNode, platform: 'linux' }),
      fakeNode
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
