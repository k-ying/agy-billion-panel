[CmdletBinding()]
param(
  [switch]$Link,
  [string]$Dir = "",
  [string]$RepoUrl = ""
)

$ErrorActionPreference = "Stop"

$PluginName = "agy-billion-panel"
$DefaultRepoUrl = "https://github.com/k-ying/agy-billion-panel.git"
$RepoSlug = "k-ying/agy-billion-panel"
if (-not $RepoUrl) {
  $RepoUrl = if ($env:AGY_BILLION_PANEL_REPO) { $env:AGY_BILLION_PANEL_REPO } else { $DefaultRepoUrl }
}

$GeminiBase = if ($env:ANTIGRAVITY_GEMINI_DIR) { $env:ANTIGRAVITY_GEMINI_DIR } else { Join-Path $HOME ".gemini" }
$TargetRoot = if ($Dir) { $Dir } else { Join-Path (Join-Path $GeminiBase "config") "plugins" }
$TargetDir = Join-Path $TargetRoot $PluginName
$LegacyDir = Join-Path $TargetRoot "bili-panel"

# Pre-check Node.js >= 20
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
  try {
    $nodeVer = (& $nodeCmd.Source -v).Trim()
    $major = [int](($nodeVer -replace '^v', '').Split('.')[0])
    if ($major -lt 20) {
      Write-Warning "Node.js >= 20 is required (detected $nodeVer). Please upgrade Node.js."
    }
  } catch {
    Write-Warning "Unable to check Node.js version."
  }
} else {
  Write-Warning "node was not found in PATH. Antigravity sidecar requires Node.js >= 20."
}

New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null

$ScriptPath = $MyInvocation.MyCommand.Path
$ScriptDir = if ($ScriptPath) { Split-Path -Parent $ScriptPath } else { "" }

$BundleEntries = @(
  "plugin.json",
  "mcp_config.json",
  "package.json",
  "assets",
  "sidecars",
  "scripts",
  "install.sh",
  "install.ps1",
  "README.md",
  "README.zh-CN.md",
  "AInstall.md",
  "CHANGELOG.md",
  "LICENSE"
)

function Remove-TargetIfExists {
  param([string]$PathToRemove)
  if (-not (Test-Path -LiteralPath $PathToRemove)) { return }
  $item = Get-Item -LiteralPath $PathToRemove -Force
  if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
    # Remove junction/symlink without recursing into target repo
    cmd.exe /d /s /c "rmdir `"$PathToRemove`"" | Out-Null
    if (Test-Path -LiteralPath $PathToRemove) {
      Remove-Item -LiteralPath $PathToRemove -Force
    }
  } else {
    Remove-Item -LiteralPath $PathToRemove -Recurse -Force
  }
}

function Install-FromLocal {
  param([string]$SrcDir)
  Remove-TargetIfExists $TargetDir
  if ($Link) {
    try {
      New-Item -ItemType SymbolicLink -Path $TargetDir -Target $SrcDir -ErrorAction Stop | Out-Null
      Write-Host "Linked $TargetDir -> $SrcDir (SymbolicLink)"
    } catch {
      # Junction works on Windows without Administrator / Developer Mode
      New-Item -ItemType Junction -Path $TargetDir -Target $SrcDir -ErrorAction Stop | Out-Null
      Write-Host "Linked $TargetDir -> $SrcDir (Directory Junction)"
    }
  } else {
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
    foreach ($entry in $BundleEntries) {
      $src = Join-Path $SrcDir $entry
      if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $TargetDir $entry) -Recurse -Force
      }
    }
    Write-Host "Installed $PluginName -> $TargetDir"
  }
}

function Install-FromRemote {
  $gitCmd = Get-Command git -ErrorAction SilentlyContinue
  if ($gitCmd) {
    if (Test-Path -LiteralPath (Join-Path $TargetDir ".git")) {
      Write-Host "Updating existing git install at $TargetDir..."
      & $gitCmd.Source -C $TargetDir pull --ff-only
      if ($LASTEXITCODE -ne 0) { throw "git pull failed with exit code $LASTEXITCODE" }
    } else {
      Remove-TargetIfExists $TargetDir
      & $gitCmd.Source clone --depth 1 $RepoUrl $TargetDir
      if ($LASTEXITCODE -ne 0) { throw "git clone failed with exit code $LASTEXITCODE" }
    }
    Write-Host "Installed $PluginName -> $TargetDir"
    return
  }

  # Fallback to GitHub zip download when git is not installed
  Write-Host "git not found; downloading release archive from GitHub..."
  $tmpBase = Join-Path ([System.IO.Path]::GetTempPath()) ("agy-billion-panel-" + [System.Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Force -Path $tmpBase | Out-Null
  try {
    $zipPath = Join-Path $tmpBase "bundle.zip"
    $extractDir = Join-Path $tmpBase "extract"
    $zipUrl = "https://codeload.github.com/$RepoSlug/zip/refs/heads/main"
    Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $extractDir)
    $extractedRoot = Get-ChildItem -Path $extractDir -Directory | Select-Object -First 1
    if (-not $extractedRoot -or -not (Test-Path -LiteralPath (Join-Path $extractedRoot.FullName "plugin.json"))) {
      throw "Downloaded archive does not contain plugin.json"
    }
    Install-FromLocal -SrcDir $extractedRoot.FullName
  } finally {
    Remove-Item -LiteralPath $tmpBase -Recurse -Force -ErrorAction SilentlyContinue
  }
}

if ($ScriptDir -and (Test-Path -LiteralPath (Join-Path $ScriptDir "plugin.json"))) {
  Install-FromLocal -SrcDir $ScriptDir
} else {
  Install-FromRemote
}

if (Test-Path -LiteralPath $LegacyDir) {
  Write-Host ""
  Write-Host "Note: legacy plugin directory detected at $LegacyDir."
  Write-Host "You can uninstall it with: agy plugin uninstall bili-panel"
}

$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if (-not $agyCmd) {
  $agyCandidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\bin\agy.cmd"),
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\bin\agy.exe"),
    (Join-Path $env:ProgramFiles "Antigravity\bin\agy.cmd"),
    (Join-Path $HOME ".antigravity\antigravity\bin\agy.cmd")
  )
  foreach ($cand in $agyCandidates) {
    if ($cand -and (Test-Path -LiteralPath $cand)) {
      $agyCmd = Get-Item -LiteralPath $cand
      break
    }
  }
}

if ($agyCmd) {
  Write-Host ""
  Write-Host "Validating plugin with agy CLI..."
  $agyExe = if ($agyCmd.PSObject.Properties["Source"]) { $agyCmd.Source } else { $agyCmd.FullName }
  & $agyExe plugin validate --strict $TargetDir
}

Write-Host ""
Write-Host "Done! Open Antigravity and toggle 'agy-billion-panel' in the auxiliary sidebar."
Write-Host "Tip: Create the on-demand Windows shortcut via Settings or:"
Write-Host "  powershell -ExecutionPolicy Bypass -File `"$TargetDir\scripts\create-windows-launcher.ps1`""
