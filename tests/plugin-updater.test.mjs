import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  createPluginUpdater,
  detectPluginInstallMode,
} from '../sidecars/panel/src/plugin-updater.mjs';

const IS_WIN = process.platform === 'win32';
const TEST_ENV = IS_WIN
  ? { ...process.env }
  : { ...process.env, PATH: '/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin' };

function makeDirLink(target, linkPath) {
  symlinkSync(target, linkPath, IS_WIN ? 'junction' : 'dir');
}

function makeTestArchive(srcRootDir, entryName, outBaseDir, archiveBaseName) {
  if (IS_WIN) {
    const zipPath = join(outBaseDir, `${archiveBaseName}.zip`);
    const psBin = 'powershell.exe';
    execFileSync(
      psBin,
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        'Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:AGY_TEST_SRC, $env:AGY_TEST_ZIP)',
      ],
      {
        env: { ...process.env, AGY_TEST_SRC: srcRootDir, AGY_TEST_ZIP: zipPath },
        windowsHide: true,
      }
    );
    return readFileSync(zipPath);
  }
  const tarPath = join(outBaseDir, `${archiveBaseName}.tar.gz`);
  execFileSync('tar', ['-czf', tarPath, '-C', srcRootDir, entryName]);
  return readFileSync(tarPath);
}

function makeMinimalPluginDir(dir, version = '1.3.4', scriptBody = 'export const ok = true;\n') {
  mkdirSync(join(dir, 'sidecars', 'panel'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'plugin.json'),
    JSON.stringify({ name: 'agy-billion-panel', displayName: 'agy-billion-panel', version }, null, 2)
  );
  writeFileSync(join(dir, 'mcp_config.json'), JSON.stringify({ mcpServers: {} }, null, 2));
  writeFileSync(join(dir, 'assets', 'logo.svg'), '<svg></svg>\n');
  writeFileSync(join(dir, 'sidecars', 'panel', 'main.mjs'), scriptBody);
}

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

async function waitForJobDone(updater, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const j = updater.getJob();
    if (j.state === 'succeeded' || j.state === 'failed') return j;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('Timed out waiting for updater job');
}

test('detectPluginInstallMode accurately distinguishes git-symlink, git-clone, copy, and symlink-copy', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-mode-'));
  try {
    // 1. copy (no .git, no symlink)
    const copyDir = join(root, 'copy-plugin');
    makeMinimalPluginDir(copyDir, '1.3.4');
    const copyMode = detectPluginInstallMode({ pluginRoot: copyDir, installedDir: copyDir });
    assert.equal(copyMode.mode, 'copy');
    assert.equal(copyMode.strategy, 'tarball-swap');
    assert.equal(copyMode.isSymlink, false);
    assert.equal(copyMode.hasGit, false);

    // 2. symlink-copy (symlink -> dir without .git)
    const symlinkCopyPath = join(root, 'installed-symlink-copy');
    makeDirLink(copyDir, symlinkCopyPath);
    const symCopyMode = detectPluginInstallMode({ pluginRoot: copyDir, installedDir: symlinkCopyPath });
    assert.equal(symCopyMode.mode, 'symlink-copy');
    assert.equal(symCopyMode.strategy, 'tarball-swap');
    assert.equal(symCopyMode.isSymlink, true);
    assert.equal(symCopyMode.hasGit, false);

    // 3. git-clone (.git present, not symlink)
    const gitDir = join(root, 'git-plugin');
    makeMinimalPluginDir(gitDir, '1.3.4');
    mkdirSync(join(gitDir, '.git'));
    const gitCloneMode = detectPluginInstallMode({ pluginRoot: gitDir, installedDir: gitDir });
    assert.equal(gitCloneMode.mode, 'git-clone');
    assert.equal(gitCloneMode.strategy, 'git-ff');
    assert.equal(gitCloneMode.isSymlink, false);
    assert.equal(gitCloneMode.hasGit, true);

    // 4. git-symlink (symlink -> repo with .git)
    const symlinkGitPath = join(root, 'installed-symlink-git');
    makeDirLink(gitDir, symlinkGitPath);
    const symGitMode = detectPluginInstallMode({ pluginRoot: gitDir, installedDir: symlinkGitPath });
    assert.equal(symGitMode.mode, 'git-symlink');
    assert.equal(symGitMode.strategy, 'git-ff');
    assert.equal(symGitMode.isSymlink, true);
    assert.equal(symGitMode.hasGit, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('git-clone mode updates shallow (--depth 1) clone via ff-only and flags reloadRequired', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-git-shallow-'));
  try {
    const bareRemote = join(root, 'remote.git');
    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote]);

    const seed = join(root, 'seed');
    makeMinimalPluginDir(seed, '1.3.4');
    execFileSync('git', ['init', '-b', 'main', seed]);
    git(seed, 'remote', 'add', 'origin', bareRemote);
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'v1.3.4');
    git(seed, 'push', '-u', 'origin', 'main');

    // Simulate install.sh shallow clone
    const installedDir = join(root, 'installed-plugin');
    execFileSync('git', ['clone', '--depth', '1', pathToFileURL(bareRemote).href, installedDir]);

    // Push 2 new commits to remote to bump version to 1.4.0
    writeFileSync(join(seed, 'sidecars', 'panel', 'main.mjs'), 'export const ok = 2;\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'intermediate commit');
    makeMinimalPluginDir(seed, '1.4.0', 'export const ok = 3;\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'release v1.4.0');
    git(seed, 'push', 'origin', 'main');

    const updater = createPluginUpdater({
      pluginRoot: installedDir,
      installedDir,
      homeDir: root,
      runningVersion: '1.3.4',
      env: TEST_ENV,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ name: 'agy-billion-panel', version: '1.4.0' }),
      }),
    });

    const before = await updater.getInfo({ checkUpdates: true });
    assert.equal(before.installMode, 'git-clone');
    assert.equal(before.diskVersion, '1.3.4');
    assert.equal(before.latestVersion, '1.4.0');
    assert.equal(before.updateAvailable, true);
    assert.equal(before.canAutoUpdate, true);
    assert.equal(before.reloadRequired, false);

    const startRes = updater.startUpdate();
    assert.equal(startRes.ok, true);
    const done = await waitForJobDone(updater);
    assert.equal(done.state, 'succeeded', `Expected succeeded, got: ${done.error}\n${done.logs.join('\n')}`);
    assert.equal(done.newVersion, '1.4.0');

    const after = await updater.getInfo({ checkUpdates: false });
    assert.equal(after.diskVersion, '1.4.0');
    assert.equal(after.reloadRequired, true);
    assert.equal(after.updateAvailable, false);
    assert.match(readFileSync(join(installedDir, 'sidecars', 'panel', 'main.mjs'), 'utf8'), /ok = 3/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('git-symlink mode locks auto-update when local dev repo has uncommitted edits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-git-dirty-'));
  try {
    const devRepo = join(root, 'dev-repo');
    makeMinimalPluginDir(devRepo, '1.3.4');
    execFileSync('git', ['init', '-b', 'main', devRepo]);
    git(devRepo, 'add', '-A');
    git(devRepo, 'commit', '-m', 'init');

    // Create local dirty change
    writeFileSync(join(devRepo, 'sidecars', 'panel', 'main.mjs'), 'export const ok = "wip";\n');

    const symlinkPath = join(root, 'installed-symlink');
    makeDirLink(devRepo, symlinkPath);

    const updater = createPluginUpdater({
      pluginRoot: devRepo,
      installedDir: symlinkPath,
      homeDir: root,
      runningVersion: '1.3.4',
      env: TEST_ENV,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ name: 'agy-billion-panel', version: '1.4.0' }),
      }),
    });

    const info = await updater.getInfo({ checkUpdates: true });
    assert.equal(info.installMode, 'git-symlink');
    assert.equal(info.git.dirty, true);
    assert.equal(info.canAutoUpdate, false);
    assert.match(info.blockReason, /未提交改动/);

    // Even if startUpdate is invoked directly, backend refuses and preserves local edit
    updater.startUpdate();
    const done = await waitForJobDone(updater);
    assert.equal(done.state, 'failed');
    assert.match(done.error, /未提交改动/);
    assert.match(readFileSync(join(devRepo, 'sidecars', 'panel', 'main.mjs'), 'utf8'), /wip/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('copy mode updates via tarball staging with pre-flight syntax verification', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-copy-'));
  try {
    const installedDir = join(root, 'installed-copy');
    makeMinimalPluginDir(installedDir, '1.3.4', 'export const ver = "1.3.4";\n');

    // Create valid v1.4.0 archive (.zip on Windows, .tar.gz on POSIX)
    const stagingSrc = join(root, 'archive-src');
    const innerDir = join(stagingSrc, 'agy-billion-panel-1.4.0');
    makeMinimalPluginDir(innerDir, '1.4.0', 'export const ver = "1.4.0";\n');
    const goodBytes = makeTestArchive(stagingSrc, 'agy-billion-panel-1.4.0', root, 'good');

    const updater = createPluginUpdater({
      pluginRoot: installedDir,
      installedDir,
      homeDir: root,
      runningVersion: '1.3.4',
      env: TEST_ENV,
      fetchImpl: async (url) => {
        if (String(url).includes('plugin.json')) {
          return { ok: true, json: async () => ({ name: 'agy-billion-panel', version: '1.4.0' }) };
        }
        return { ok: true, arrayBuffer: async () => goodBytes };
      },
    });

    const before = await updater.getInfo({ checkUpdates: true });
    assert.equal(before.installMode, 'copy');
    assert.equal(before.updateStrategy, 'tarball-swap');
    assert.equal(before.updateAvailable, true);
    assert.equal(before.canAutoUpdate, true);

    updater.startUpdate();
    const done = await waitForJobDone(updater);
    assert.equal(done.state, 'succeeded', `Expected succeeded, got: ${done.error}\n${done.logs.join('\n')}`);
    assert.equal(done.newVersion, '1.4.0');
    assert.match(readFileSync(join(installedDir, 'sidecars', 'panel', 'main.mjs'), 'utf8'), /1\.4\.0/);

    const after = await updater.getInfo({ checkUpdates: false });
    assert.equal(after.diskVersion, '1.4.0');
    assert.equal(after.reloadRequired, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('copy mode rejects corrupted tarball during pre-flight syntax check without touching live files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-copy-bad-'));
  try {
    const installedDir = join(root, 'installed-copy');
    makeMinimalPluginDir(installedDir, '1.3.4', 'export const intact = true;\n');

    const badSrc = join(root, 'bad-src');
    const innerDir = join(badSrc, 'agy-billion-panel-1.4.0');
    makeMinimalPluginDir(innerDir, '1.4.0', 'export const broken = ((((;\n');
    const badBytes = makeTestArchive(badSrc, 'agy-billion-panel-1.4.0', root, 'bad');

    const updater = createPluginUpdater({
      pluginRoot: installedDir,
      installedDir,
      homeDir: root,
      runningVersion: '1.3.4',
      env: TEST_ENV,
      fetchImpl: async (url) => {
        if (String(url).includes('plugin.json')) {
          return { ok: true, json: async () => ({ name: 'agy-billion-panel', version: '1.4.0' }) };
        }
        return { ok: true, arrayBuffer: async () => badBytes };
      },
    });

    updater.startUpdate();
    const done = await waitForJobDone(updater);
    assert.equal(done.state, 'failed');

    // Original live files remain completely untouched!
    const liveManifest = JSON.parse(readFileSync(join(installedDir, 'plugin.json'), 'utf8'));
    assert.equal(liveManifest.version, '1.3.4');
    assert.match(readFileSync(join(installedDir, 'sidecars', 'panel', 'main.mjs'), 'utf8'), /intact = true/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('fetchRemoteLatest falls back from raw.githubusercontent.com to GitHub Releases API', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-fallback-'));
  try {
    const dir = join(root, 'copy-plugin');
    makeMinimalPluginDir(dir, '1.3.4');

    const updater = createPluginUpdater({
      pluginRoot: dir,
      installedDir: dir,
      homeDir: root,
      runningVersion: '1.3.4',
      fetchImpl: async (url) => {
        if (String(url).includes('raw.githubusercontent.com')) {
          throw new Error('ECONNRESET');
        }
        return { ok: true, json: async () => ({ tag_name: 'v1.4.2' }) };
      },
    });

    const info = await updater.getInfo({ checkUpdates: true });
    assert.equal(info.latestVersion, '1.4.2');
    assert.equal(info.updateAvailable, true);
    assert.equal(info.latestError, '');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('git-clone mode refuses diverged local branch with unpushed commits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-git-diverge-'));
  try {
    const bareRemote = join(root, 'remote.git');
    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote]);

    const seed = join(root, 'seed');
    makeMinimalPluginDir(seed, '1.3.4');
    execFileSync('git', ['init', '-b', 'main', seed]);
    git(seed, 'remote', 'add', 'origin', bareRemote);
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'v1.3.4');
    git(seed, 'push', '-u', 'origin', 'main');

    const installedDir = join(root, 'installed');
    execFileSync('git', ['clone', pathToFileURL(bareRemote).href, installedDir]);

    // Advance remote
    makeMinimalPluginDir(seed, '1.4.0', 'export const remote = true;\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-m', 'remote v1.4.0');
    git(seed, 'push', 'origin', 'main');

    // Make unpushed local commit
    writeFileSync(join(installedDir, 'sidecars', 'panel', 'main.mjs'), 'export const local = true;\n');
    git(installedDir, 'add', '-A');
    git(installedDir, 'commit', '-m', 'local unpushed work');

    const updater = createPluginUpdater({
      pluginRoot: installedDir,
      installedDir,
      homeDir: root,
      runningVersion: '1.3.4',
      env: TEST_ENV,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ name: 'agy-billion-panel', version: '1.4.0' }),
      }),
    });

    updater.startUpdate();
    const done = await waitForJobDone(updater);
    assert.equal(done.state, 'failed');
    assert.match(done.error, /分叉|未推送/);
    assert.match(readFileSync(join(installedDir, 'sidecars', 'panel', 'main.mjs'), 'utf8'), /local = true/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('reloadPlugin spawns detached Node reloader when agy CLI exists and fails gracefully when absent', () => {
  const root = mkdtempSync(join(tmpdir(), 'agy-bp-reload-'));
  try {
    const dir = join(root, 'copy-plugin');
    makeMinimalPluginDir(dir, '1.4.0');

    // 1. Missing agy CLI
    const noAgyUpdater = createPluginUpdater({
      pluginRoot: dir,
      installedDir: dir,
      homeDir: root,
      env: { PATH: '', LOCALAPPDATA: root, ProgramFiles: root, 'ProgramFiles(x86)': root },
      execPath: join(root, 'fake-node'),
    });
    const missingRes = noAgyUpdater.reloadPlugin();
    assert.equal(missingRes.ok, false);
    assert.match(missingRes.error, /agy CLI/);

    // 2. Present agy CLI -> detached spawn
    const binDir = join(root, '.local', 'bin');
    mkdirSync(binDir, { recursive: true });
    const fakeAgy = join(binDir, IS_WIN ? 'agy.cmd' : 'agy');
    writeFileSync(fakeAgy, IS_WIN ? '@echo off\r\n' : '#!/bin/sh\nexit 0\n');

    let captured = null;
    const okUpdater = createPluginUpdater({
      pluginRoot: dir,
      installedDir: dir,
      homeDir: root,
      env: { PATH: binDir, LOCALAPPDATA: root, ProgramFiles: root },
      execPath: '/fake/node',
      spawnImpl: (cmd, args, opts) => {
        captured = { cmd, args, opts };
        return { unref() {} };
      },
    });
    const okRes = okUpdater.reloadPlugin();
    assert.equal(okRes.ok, true);
    assert.equal(captured.cmd, '/fake/node');
    assert.equal(captured.args[0], '-e');
    assert.equal(captured.args[2], fakeAgy);
    assert.equal(captured.args[3], 'agy-billion-panel');
    assert.equal(captured.opts.detached, true);
    assert.equal(captured.opts.windowsHide, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
