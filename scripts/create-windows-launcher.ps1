[CmdletBinding()]
param(
  [string]$TargetExe = "",
  [string]$HostAddr = "127.0.0.1",
  [int]$Port = 18789,
  [string]$PrefixDir = "",
  [string]$NodeExe = "",
  [switch]$NoDesktop,
  [switch]$NoStartMenu
)

$ErrorActionPreference = "Stop"

if (-not $PrefixDir) {
  $PrefixDir = Join-Path $HOME ".local"
}

function Find-AntigravityExe {
  param([string]$ExplicitExe)
  if ($ExplicitExe -and (Test-Path -LiteralPath $ExplicitExe)) {
    return (Resolve-Path -LiteralPath $ExplicitExe).Path
  }
  if ($env:AGY_APP_EXE -and (Test-Path -LiteralPath $env:AGY_APP_EXE)) {
    return (Resolve-Path -LiteralPath $env:AGY_APP_EXE).Path
  }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\Antigravity.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\Antigravity-app.exe"),
    (Join-Path $env:ProgramFiles "Antigravity\Antigravity.exe"),
    (Join-Path $env:ProgramFiles "Antigravity\Antigravity-app.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "Antigravity\Antigravity.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity IDE\Antigravity.exe")
  )
  foreach ($cand in $candidates) {
    if ($cand -and (Test-Path -LiteralPath $cand)) {
      return (Resolve-Path -LiteralPath $cand).Path
    }
  }

  # Scan existing Desktop / Start Menu shortcuts (ignoring our own CDP shortcut)
  try {
    $shell = New-Object -ComObject WScript.Shell
    $scanDirs = @(
      [Environment]::GetFolderPath("Desktop"),
      [Environment]::GetFolderPath("Programs"),
      (Join-Path ([Environment]::GetFolderPath("Programs")) "Antigravity")
    )
    foreach ($dir in $scanDirs) {
      if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
      $links = Get-ChildItem -LiteralPath $dir -Filter "*Antigravity*.lnk" -ErrorAction SilentlyContinue
      foreach ($lnk in $links) {
        if ($lnk.Name -ieq "Antigravity (CDP).lnk") { continue }
        $sc = $shell.CreateShortcut($lnk.FullName)
        if ($sc.TargetPath -and ($sc.TargetPath -like "*Antigravity*.exe") -and (Test-Path -LiteralPath $sc.TargetPath)) {
          return $sc.TargetPath
        }
      }
    }
  } catch {
    # ignore shortcut scan failure
  }

  return ""
}

$ResolvedTargetExe = Find-AntigravityExe -ExplicitExe $TargetExe
if (-not $ResolvedTargetExe) {
  throw "Antigravity.exe was not found. Pass -TargetExe <path-to-Antigravity.exe> and retry."
}

function Test-IsNodeExe {
  param([string]$Candidate)
  if (-not $Candidate -or -not (Test-Path -LiteralPath $Candidate)) { return $false }
  $leaf = [System.IO.Path]::GetFileName($Candidate)
  return ($leaf -ieq "node.exe" -or $leaf -ieq "node")
}

if (-not (Test-IsNodeExe -Candidate $NodeExe)) {
  $NodeExe = ""
}
if (-not $NodeExe) {
  if (Test-IsNodeExe -Candidate $env:AGY_NODE_BIN) {
    $NodeExe = $env:AGY_NODE_BIN
  } else {
    $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $nodeCmd) { $nodeCmd = Get-Command node -ErrorAction SilentlyContinue }
    if ($nodeCmd) { $NodeExe = $nodeCmd.Source }
  }
}
if (-not $NodeExe -or -not (Test-Path -LiteralPath $NodeExe)) {
  throw "node.exe was not found in PATH. Install Node.js >= 20 or pass -NodeExe."
}

$ConfigBase = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $HOME ".config" }
$DataBase = if ($env:XDG_DATA_HOME) { $env:XDG_DATA_HOME } else { Join-Path $HOME ".local\share" }
$StateBase = if ($env:XDG_STATE_HOME) { $env:XDG_STATE_HOME } else { Join-Path $HOME ".local\state" }

$ConfigPath = Join-Path $ConfigBase "billion-context\antigravity.json"
$SessionsDir = Join-Path $DataBase "billion-context-antigravity"
$StateDir = Join-Path $StateBase "billion-context-antigravity"
$LogPath = Join-Path $StateDir "bili.log"
$StdoutPath = Join-Path $StateDir "stdout.log"
$PidPath = Join-Path $StateDir "bili.pid"
$WatcherPidPath = Join-Path $StateDir "watcher.pid"

New-Item -ItemType Directory -Force -Path $SessionsDir | Out-Null
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

$LauncherMjs = Join-Path $StateDir "launch-antigravity-cdp.mjs"
$LauncherVbs = Join-Path $StateDir "launch-antigravity-cdp.vbs"

$LauncherConfig = @{
  host = $HostAddr
  port = $Port
  prefixDir = $PrefixDir
  targetExe = $ResolvedTargetExe
  nodeExe = $NodeExe
  configPath = $ConfigPath
  sessionsDir = $SessionsDir
  stateDir = $StateDir
  logPath = $LogPath
  stdoutPath = $StdoutPath
  pidPath = $PidPath
  watcherPidPath = $WatcherPidPath
} | ConvertTo-Json -Compress

$MjsTemplate = @'
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const CFG = __LAUNCHER_CONFIG_JSON__;
const runtimeNodeExe = (CFG.nodeExe && existsSync(CFG.nodeExe)) ? CFG.nodeExe : process.execPath;

const hostForUrl = CFG.host === '::1' ? '[::1]' : CFG.host;
const biliUrl = `http://${hostForUrl}:${CFG.port}`;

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

async function probeHealth(timeoutMs = 1000) {
  try {
    const res = await fetch(`${biliUrl}/__bili/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

function findBiliEntry() {
  const candidates = [
    join(CFG.prefixDir, 'node_modules', 'billion-context', 'dist', 'index.js'),
    join(CFG.prefixDir, 'lib', 'node_modules', 'billion-context', 'dist', 'index.js'),
  ];
  for (const cand of candidates) {
    if (existsSync(cand)) return cand;
  }
  return '';
}

function readManagedBiliPid() {
  try {
    if (!existsSync(CFG.pidPath)) return 0;
    const n = Number(readFileSync(CFG.pidPath, 'utf8').trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function getTargetExeNames() {
  const names = new Set();
  if (CFG.targetExe) {
    names.add(basename(CFG.targetExe));
    try {
      const real = realpathSync(CFG.targetExe);
      if (real) names.add(basename(real));
    } catch {}
  }
  return [...names].filter(Boolean);
}

function isTargetProcessAlive() {
  const exeNames = getTargetExeNames();
  const bpid = readManagedBiliPid();
  for (const exeName of exeNames) {
    const exeLower = exeName.toLowerCase();
    try {
      const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 4000,
      });
      const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (const line of lines) {
        const match = line.match(/^"([^"]+)","(\d+)"/);
        if (!match) continue;
        const img = match[1].toLowerCase();
        const pid = Number(match[2]);
        if (img !== exeLower) continue;
        if (pid === process.pid || (bpid > 0 && pid === bpid)) continue;
        return true;
      }
    } catch {
      // try next candidate
    }
  }
  return false;
}

async function runWatcher() {
  writeFileSync(CFG.watcherPidPath, `${process.pid}\n`, 'utf8');
  for (let i = 0; i < 40; i += 1) {
    if (isTargetProcessAlive()) break;
    await sleep(500);
  }
  let misses = 0;
  while (true) {
    if (isTargetProcessAlive()) {
      misses = 0;
      await sleep(3000);
    } else {
      misses += 1;
      if (misses >= 2) break;
      await sleep(1500);
    }
  }
  let bpid = 0;
  try {
    if (existsSync(CFG.pidPath)) {
      bpid = Number(readFileSync(CFG.pidPath, 'utf8').trim());
    }
  } catch {}
  if (bpid > 0 && isPidAlive(bpid)) {
    try {
      process.kill(bpid, 'SIGTERM');
    } catch {}
    for (let j = 0; j < 20; j += 1) {
      if (!isPidAlive(bpid)) break;
      await sleep(100);
    }
    if (isPidAlive(bpid)) {
      try {
        execFileSync('taskkill', ['/PID', String(bpid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {}
    }
  }
  try { if (existsSync(CFG.pidPath)) unlinkSync(CFG.pidPath); } catch {}
  try { if (existsSync(CFG.watcherPidPath)) unlinkSync(CFG.watcherPidPath); } catch {}
}

async function main() {
  if (process.argv.includes('--watch')) {
    await runWatcher();
    return;
  }

  mkdirSync(CFG.sessionsDir, { recursive: true });
  mkdirSync(CFG.stateDir, { recursive: true });

  const entry = findBiliEntry();
  if (entry && !(await probeHealth(800))) {
    const fd = openSync(CFG.stdoutPath, 'a');
    try {
      const child = spawn(runtimeNodeExe, [entry, 'start', '--host', CFG.host, '--port', String(CFG.port)], {
        detached: true,
        stdio: ['ignore', fd, fd],
        windowsHide: true,
        env: {
          ...process.env,
          BILI_CONFIG_FILE: CFG.configPath,
          BILI_SESSIONS_DIR: CFG.sessionsDir,
          ACP_LOG_FILE: CFG.logPath,
        },
      });
      child.unref();
      if (child.pid) {
        writeFileSync(CFG.pidPath, `${child.pid}\n`, 'utf8');
      }
    } finally {
      closeSync(fd);
    }

    for (let i = 0; i < 30; i += 1) {
      if (await probeHealth(500)) break;
      await sleep(100);
    }
  }

  const proxyReady = await probeHealth(1000);
  const appEnv = { ...process.env };
  if (proxyReady) {
    appEnv.CLOUD_CODE_URL = `${biliUrl}/bili/https://daily-cloudcode-pa.googleapis.com`;
  }

  const extraArgs = process.argv.slice(2);
  const appChild = spawn(CFG.targetExe, ['--remote-debugging-port=0', ...extraArgs], {
    detached: true,
    stdio: 'ignore',
    env: appEnv,
  });
  appChild.unref();

  if (!proxyReady) return;

  let needWatcher = true;
  try {
    if (existsSync(CFG.watcherPidPath)) {
      const oldPid = Number(readFileSync(CFG.watcherPidPath, 'utf8').trim());
      if (oldPid > 0 && isPidAlive(oldPid)) needWatcher = false;
    }
  } catch {}

  if (needWatcher) {
    const watcher = spawn(runtimeNodeExe, [process.argv[1], '--watch'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    watcher.unref();
  }
}

main().catch(() => process.exit(0));
'@

$MjsContent = $MjsTemplate.Replace("__LAUNCHER_CONFIG_JSON__", $LauncherConfig)
[System.IO.File]::WriteAllText($LauncherMjs, $MjsContent, (New-Object System.Text.UTF8Encoding($false)))

$EscNode = $NodeExe.Replace('"', '""')
$EscMjs = $LauncherMjs.Replace('"', '""')
$VbsContent = @"
Set sh = CreateObject("WScript.Shell")
Dim args, i
args = ""
For i = 0 To WScript.Arguments.Count - 1
  args = args & " """ & Replace(WScript.Arguments(i), """", """""") & """"
Next
sh.Run """$EscNode"" ""$EscMjs""" & args, 0, False
"@
[System.IO.File]::WriteAllText($LauncherVbs, $VbsContent, (New-Object System.Text.UTF8Encoding($false)))

$WScriptExe = Join-Path $env:SystemRoot "System32\wscript.exe"
$WshShell = New-Object -ComObject WScript.Shell
$CreatedShortcuts = @()

function Write-CdpShortcut {
  param([string]$ShortcutPath)
  $parentDir = Split-Path -Parent $ShortcutPath
  if (-not (Test-Path -LiteralPath $parentDir)) {
    New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
  }
  $sc = $WshShell.CreateShortcut($ShortcutPath)
  $sc.TargetPath = $WScriptExe
  $sc.Arguments = "//nologo `"$LauncherVbs`""
  $sc.WorkingDirectory = Split-Path -Parent $ResolvedTargetExe
  $sc.IconLocation = "$ResolvedTargetExe,0"
  $sc.Description = "Launch Antigravity with isolated billion-context proxy and CDP debugging"
  $sc.Save()
  return $ShortcutPath
}

if (-not $NoDesktop) {
  $desktopDir = [Environment]::GetFolderPath("Desktop")
  if ($desktopDir) {
    $CreatedShortcuts += Write-CdpShortcut -ShortcutPath (Join-Path $desktopDir "Antigravity (CDP).lnk")
  }
}

if (-not $NoStartMenu) {
  $programsDir = [Environment]::GetFolderPath("Programs")
  if ($programsDir) {
    $CreatedShortcuts += Write-CdpShortcut -ShortcutPath (Join-Path $programsDir "Antigravity (CDP).lnk")
  }
}

Write-Host "Created Windows launcher script: $LauncherMjs"
foreach ($lnk in $CreatedShortcuts) {
  Write-Host "Created Windows shortcut: $lnk"
}
