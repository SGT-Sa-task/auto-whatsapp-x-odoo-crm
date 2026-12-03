<#
.SYNOPSIS
    Checks the local Windows development environment for Auto-WhatsApp (Docker + Caddy + Tauri Thin Client).
.DESCRIPTION
    Verifies installed toolchains (Git, Docker CLI/Engine, docker compose v2+, Node.js/npm.cmd, Rust/Cargo,
    MSVC C++ Build Tools, WebView2 Runtime, IDE CLI), compares .env against .env.example (verifying
    CACHE_REDIS_ENABLED=true, POSTGRES_PASSWORD, REDIS_PASSWORD, AUTHENTICATION_API_KEY non-placeholder),
    and checks workspace directories (logs/, backups/).
.PARAMETER Strict
    Exit with code 1 if any warning is detected in addition to required errors.
.PARAMETER InitEnv
    Create .env from .env.example if .env does not exist yet (prefer `scripts/docker-dev.ps1 -Action init`
    to also generate CSPRNG secrets).
.PARAMETER InitDirs
    Create logs/ and backups/ if missing.
#>
[CmdletBinding()]
param(
    [switch]$Strict,
    [switch]$InitEnv,
    [switch]$InitDirs
)

$ErrorActionPreference = 'Continue'
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    # Ignore if host does not support modifying OutputEncoding
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$RequiredErrors = New-Object System.Collections.Generic.List[string]
$Warnings = New-Object System.Collections.Generic.List[string]
$NextSteps = New-Object System.Collections.Generic.List[string]

function Write-Section {
    param([string]$Title)
    Write-Host ""
    Write-Host "=== $Title ===" -ForegroundColor Cyan
}

function Write-Status {
    param(
        [ValidateSet('OK', 'WARN', 'INFO', 'MISS-REQ', 'MISS-OPT')]
        [string]$Level,
        [string]$Label,
        [string]$Detail
    )
    switch ($Level) {
        'OK'       { Write-Host ("  [OK]       {0}: {1}" -f $Label, $Detail) -ForegroundColor Green }
        'WARN'     { Write-Host ("  [WARN]     {0}: {1}" -f $Label, $Detail) -ForegroundColor Yellow }
        'INFO'     { Write-Host ("  [INFO]     {0}: {1}" -f $Label, $Detail) -ForegroundColor Gray }
        'MISS-REQ' { Write-Host ("  [MISSING]  {0}: {1}" -f $Label, $Detail) -ForegroundColor Red }
        'MISS-OPT' { Write-Host ("  [OPTIONAL] {0}: {1}" -f $Label, $Detail) -ForegroundColor DarkYellow }
    }
}

function Get-CmdFirstLine {
    param(
        [string]$Exe,
        [string[]]$CmdArgs
    )
    $cmd = Get-Command $Exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) {
        return $null
    }
    try {
        $output = & $cmd.Source @CmdArgs 2>&1
        $firstLine = ($output | Select-Object -First 1)
        if ($null -eq $firstLine) {
            return [PSCustomObject]@{ Source = $cmd.Source; Version = 'installed' }
        }
        return [PSCustomObject]@{ Source = $cmd.Source; Version = ($firstLine.ToString().Trim()) }
    } catch {
        return [PSCustomObject]@{ Source = $cmd.Source; Version = ("detected (check error: {0})" -f $_.Exception.Message) }
    }
}

function Read-EnvFile {
    param([string]$Path)
    $map = @{}
    if (-not (Test-Path -LiteralPath $Path)) {
        return $map
    }
    foreach ($rawLine in (Get-Content -LiteralPath $Path -Encoding UTF8)) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith('#')) {
            continue
        }
        $idx = $line.IndexOf('=')
        if ($idx -lt 1) {
            continue
        }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        $map[$key] = $val
    }
    return $map
}

function Test-IsPlaceholderSecret {
    param([string]$Value)
    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $true
    }
    $v = $Value.Trim()
    if ($v -match '^(?i)(CHANGE_ME|changeme|replace_me|your_|<.+>)') {
        return $true
    }
    return $false
}

Write-Host "Auto-WhatsApp Development Environment Check (Docker + Caddy + Tauri Thin Client)" -ForegroundColor White
Write-Host ("Workspace: {0}" -f $RepoRoot) -ForegroundColor DarkGray

# ------------------------------------------------------------------------------
# 1. Core Toolchains (Git, Docker, Node, Rust/Cargo, MSVC, WebView2, IDE)
# ------------------------------------------------------------------------------
Write-Section "1. Toolchains (Git, Docker, Node, Rust/Cargo, MSVC, WebView2)"

$gitInfo = Get-CmdFirstLine -Exe 'git.exe' -CmdArgs @('--version')
if (-not $gitInfo) { $gitInfo = Get-CmdFirstLine -Exe 'git' -CmdArgs @('--version') }
if ($gitInfo) {
    Write-Status 'OK' 'Git' ("{0} ({1})" -f $gitInfo.Version, $gitInfo.Source)
} else {
    Write-Status 'MISS-REQ' 'Git' 'Not found in PATH'
    $RequiredErrors.Add('Git is missing.')
    $NextSteps.Add('Install Git for Windows: `winget install Git.Git`')
}

$dockerInfo = Get-CmdFirstLine -Exe 'docker.exe' -CmdArgs @('--version')
if (-not $dockerInfo) { $dockerInfo = Get-CmdFirstLine -Exe 'docker' -CmdArgs @('--version') }
if ($dockerInfo) {
    Write-Status 'OK' 'Docker CLI' ("{0} ({1})" -f $dockerInfo.Version, $dockerInfo.Source)

    $composeLines = @(& docker compose version 2>&1)
    $composeExit = $LASTEXITCODE
    $composeStr = if ($composeLines.Count -gt 0 -and $null -ne $composeLines[0]) { $composeLines[0].ToString().Trim() } else { '' }
    if ($composeExit -eq 0 -and $composeStr -match 'v?(\d+)\.') {
        $composeMajor = [int]$Matches[1]
        if ($composeMajor -ge 2) {
            Write-Status 'OK' 'Docker Compose' ("{0} (v2+ compatible)" -f $composeStr)
        } else {
            Write-Status 'MISS-REQ' 'Docker Compose' ("Found '{0}', requires v2+" -f $composeStr)
            $RequiredErrors.Add('Docker Compose v2+ is required.')
            $NextSteps.Add('Update Docker Desktop / Docker Compose plugin to v2+.')
        }
    } else {
        Write-Status 'MISS-REQ' 'Docker Compose' ("docker compose v2 plugin not available ({0})" -f $composeStr)
        $RequiredErrors.Add('Docker Compose v2 plugin is missing.')
        $NextSteps.Add('Install Docker Desktop or Docker Compose v2 plugin.')
    }

    $engineLines = @(& docker info --format '{{.ServerVersion}}' 2>$null)
    $engineExit = $LASTEXITCODE
    $engineVer = if ($engineLines.Count -gt 0 -and $null -ne $engineLines[0]) { $engineLines[0].ToString().Trim() } else { '' }
    if ($engineExit -eq 0 -and -not [string]::IsNullOrWhiteSpace($engineVer)) {
        Write-Status 'OK' 'Docker Engine' ("Running (Server v{0})" -f $engineVer)
    } else {
        Write-Status 'WARN' 'Docker Engine' 'Daemon is not running or unreachable (start Docker Desktop before running `docker compose up`).'
        $Warnings.Add('Docker Engine daemon is not currently running.')
        $NextSteps.Add('Start Docker Desktop (Linux containers / WSL2 backend) before running `Docker: Up (Dev)` or `Docker: Test Stack`.')
    }
} else {
    Write-Status 'MISS-REQ' 'Docker' 'Docker CLI not found in PATH'
    $RequiredErrors.Add('Docker CLI is missing.')
    $NextSteps.Add('Install Docker Desktop: `winget install --id Docker.DockerDesktop -e`')
}

$nodeInfo = Get-CmdFirstLine -Exe 'node.exe' -CmdArgs @('--version')
if (-not $nodeInfo) { $nodeInfo = Get-CmdFirstLine -Exe 'node' -CmdArgs @('--version') }
if ($nodeInfo) {
    Write-Status 'OK' 'Node.js' ("{0} ({1})" -f $nodeInfo.Version, $nodeInfo.Source)
} else {
    Write-Status 'MISS-REQ' 'Node.js' 'Not found in PATH (needed for @tauri-apps/cli)'
    $RequiredErrors.Add('Node.js is missing.')
    $NextSteps.Add('Install Node.js LTS via nvm-windows or `winget install OpenJS.NodeJS.LTS`')
}

# Use npm.cmd / pnpm.cmd to avoid Restricted ExecutionPolicy failures on .ps1 shims
$npmInfo = Get-CmdFirstLine -Exe 'npm.cmd' -CmdArgs @('--version')
if ($npmInfo) {
    Write-Status 'OK' 'npm' ("v{0} ({1})" -f $npmInfo.Version, $npmInfo.Source)
} else {
    Write-Status 'MISS-REQ' 'npm' 'npm.cmd not found in PATH'
    $RequiredErrors.Add('npm.cmd is missing.')
}

$pnpmInfo = Get-CmdFirstLine -Exe 'pnpm.cmd' -CmdArgs @('--version')
if ($pnpmInfo) {
    Write-Status 'OK' 'pnpm' ("v{0} ({1})" -f $pnpmInfo.Version, $pnpmInfo.Source)
} else {
    Write-Status 'MISS-OPT' 'pnpm' 'Not installed (optional; npm.cmd is used by workspace tasks)'
}

$hasTauriDir = Test-Path -LiteralPath (Join-Path $RepoRoot 'src-tauri')
$hasTauriManifest = Test-Path -LiteralPath (Join-Path $RepoRoot 'src-tauri\Cargo.toml')
if ($hasTauriManifest) {
    Write-Status 'OK' 'Tauri Workspace' 'src-tauri\Cargo.toml detected'
} elseif ($hasTauriDir) {
    Write-Status 'INFO' 'Tauri Workspace' 'src-tauri\ directory detected (Cargo.toml not found)'
} else {
    Write-Status 'INFO' 'Tauri Workspace' 'src-tauri\ not present'
}

$cargoBinDir = Join-Path $env:USERPROFILE '.cargo\bin'
$rustInfo = Get-CmdFirstLine -Exe 'rustc.exe' -CmdArgs @('--version')
$cargoInfo = Get-CmdFirstLine -Exe 'cargo.exe' -CmdArgs @('--version')
if (-not $rustInfo -and (Test-Path -LiteralPath (Join-Path $cargoBinDir 'rustc.exe'))) {
    $rustcVer = (& (Join-Path $cargoBinDir 'rustc.exe') --version 2>&1 | Select-Object -First 1).ToString().Trim()
    $rustInfo = [PSCustomObject]@{ Source = (Join-Path $cargoBinDir 'rustc.exe'); Version = $rustcVer }
}
if (-not $cargoInfo -and (Test-Path -LiteralPath (Join-Path $cargoBinDir 'cargo.exe'))) {
    $cargoVer = (& (Join-Path $cargoBinDir 'cargo.exe') --version 2>&1 | Select-Object -First 1).ToString().Trim()
    $cargoInfo = [PSCustomObject]@{ Source = (Join-Path $cargoBinDir 'cargo.exe'); Version = $cargoVer }
}
if ($rustInfo -and $cargoInfo) {
    Write-Status 'OK' 'Rust / Cargo' ("{0} | {1} ({2})" -f $rustInfo.Version, $cargoInfo.Version, (Split-Path -Parent $rustInfo.Source))
} else {
    Write-Status 'WARN' 'Rust / Cargo' 'Not installed (required to build/check src-tauri/).'
    $Warnings.Add('Rust / Cargo is missing for src-tauri/.')
    $NextSteps.Add('Install Rust: `winget install --id Rustlang.Rustup -e` or run `rustup-init.exe -y`.')
}

$msvcPath = $null
$vswhereExe = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (Test-Path -LiteralPath $vswhereExe) {
    $msvcPath = (& $vswhereExe -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1)
}
$clInfo = Get-CmdFirstLine -Exe 'cl.exe' -CmdArgs @()
if ($msvcPath -or $clInfo) {
    $msvcDetail = if ($msvcPath) { $msvcPath } else { $clInfo.Source }
    Write-Status 'OK' 'MSVC C++ Build Tools' ("Installed ({0})" -f $msvcDetail)
} else {
    Write-Status 'WARN' 'MSVC C++ Build Tools' 'Not installed (cl.exe / VC.Tools missing; required to link/build Tauri desktop binaries on Windows).'
    $Warnings.Add('MSVC C++ Build Tools (VCTools) missing — requires Administrator/UAC install.')
    $NextSteps.Add('[Admin/UAC Required] Install MSVC C++ Build Tools for Tauri build: `winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"`')
}

$wv2Version = $null
$wv2Keys = @(
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
)
foreach ($k in $wv2Keys) {
    if (Test-Path -LiteralPath $k) {
        $pv = (Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue).pv
        if ($pv) {
            $wv2Version = $pv
            break
        }
    }
}
if ($wv2Version) {
    Write-Status 'OK' 'WebView2 Runtime' ("v{0}" -f $wv2Version)
} else {
    Write-Status 'WARN' 'WebView2 Runtime' 'Not detected in registry (required for Tauri v2 Desktop Shell).'
    $Warnings.Add('WebView2 Runtime missing.')
    $NextSteps.Add('Install WebView2 Runtime: `winget install --id Microsoft.EdgeWebView2Runtime -e`')
}

$codeInfo = Get-CmdFirstLine -Exe 'code.cmd' -CmdArgs @('--version')
if (-not $codeInfo) { $codeInfo = Get-CmdFirstLine -Exe 'code' -CmdArgs @('--version') }
$agyInfo = Get-CmdFirstLine -Exe 'agy.exe' -CmdArgs @('--version')
if (-not $agyInfo) { $agyInfo = Get-CmdFirstLine -Exe 'agy' -CmdArgs @('--version') }

if ($codeInfo -or $agyInfo) {
    if ($codeInfo) { Write-Status 'OK' 'VS Code' ("{0} ({1})" -f $codeInfo.Version, $codeInfo.Source) }
    if ($agyInfo)  { Write-Status 'OK' 'Antigravity IDE' ("{0} ({1})" -f $agyInfo.Version, $agyInfo.Source) }
} else {
    Write-Status 'INFO' 'IDE CLI' 'Neither `code` nor `agy` CLI found in PATH.'
}

$lmPolicy = Get-ExecutionPolicy -Scope LocalMachine
$cuPolicy = Get-ExecutionPolicy -Scope CurrentUser
$effPolicy = Get-ExecutionPolicy
if ($cuPolicy -eq 'Undefined' -and $lmPolicy -eq 'Restricted') {
    Write-Status 'INFO' 'PowerShell Policy' ('LocalMachine=Restricted (current process={0}): use `npm.cmd` (instead of `npm`) and `powershell -ExecutionPolicy Bypass -File ...` for scripts.' -f $effPolicy)
} else {
    Write-Status 'OK' 'PowerShell Policy' ("Effective={0}, CurrentUser={1}, LocalMachine={2}" -f $effPolicy, $cuPolicy, $lmPolicy)
}

# ------------------------------------------------------------------------------
# 2. Docker Compose & Environment Configuration (.env vs .env.example)
# ------------------------------------------------------------------------------
Write-Section "2. Docker Stack & Environment (.env vs .env.example)"

foreach ($stackFile in @('docker-compose.yml', 'docker-compose.dev.yml', 'docker-compose.prod.yml', 'deploy\caddy\Caddyfile')) {
    $full = Join-Path $RepoRoot $stackFile
    if (Test-Path -LiteralPath $full) {
        Write-Status 'OK' $stackFile 'Exists'
    } else {
        Write-Status 'WARN' $stackFile 'Missing from workspace'
        $Warnings.Add(("{0} is missing." -f $stackFile))
    }
}

$envExamplePath = Join-Path $RepoRoot '.env.example'
$envPath = Join-Path $RepoRoot '.env'

if (-not (Test-Path -LiteralPath $envExamplePath)) {
    Write-Status 'MISS-REQ' '.env.example' 'Missing .env.example in repository root!'
    $RequiredErrors.Add('.env.example is missing.')
} else {
    Write-Status 'OK' '.env.example' 'Found'
    $exampleVars = Read-EnvFile -Path $envExamplePath

    if (-not (Test-Path -LiteralPath $envPath)) {
        if ($InitEnv) {
            Copy-Item -LiteralPath $envExamplePath -Destination $envPath
            Write-Status 'OK' '.env' 'Created from .env.example (-InitEnv). Run `scripts/docker-dev.ps1 -Action init` to generate CSPRNG secrets.'
        } else {
            Write-Status 'WARN' '.env' 'Not found yet.'
            $Warnings.Add('.env has not been initialized yet.')
            $NextSteps.Add('Init .env with generated secrets: run VS Code task "Docker: Init Dev .env" or `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\docker-dev.ps1 -Action init`.')
        }
    }

    if (Test-Path -LiteralPath $envPath) {
        $actualVars = Read-EnvFile -Path $envPath
        $missingKeys = @()
        foreach ($k in $exampleVars.Keys) {
            if (-not $actualVars.ContainsKey($k)) {
                $missingKeys += $k
            }
        }
        if ($missingKeys.Count -gt 0) {
            Write-Status 'WARN' '.env keys' ("Missing keys compared to .env.example: {0}" -f ($missingKeys -join ', '))
            $Warnings.Add((".env is missing {0} key(s) from .env.example." -f $missingKeys.Count))
            $NextSteps.Add(("Add missing keys to .env (or regenerate via `scripts\docker-dev.ps1 -Action init`): {0}" -f ($missingKeys -join ', ')))
        } else {
            Write-Status 'OK' '.env keys' ("All {0} keys from .env.example are present." -f $exampleVars.Count)
        }

        if ($actualVars['CACHE_REDIS_ENABLED'] -ne 'true') {
            Write-Status 'WARN' 'CACHE_REDIS_ENABLED' ("Expected 'true' for Docker Redis stack, got '{0}'." -f $actualVars['CACHE_REDIS_ENABLED'])
            $Warnings.Add('CACHE_REDIS_ENABLED must be true in .env.')
            $NextSteps.Add('Update .env to Docker stack defaults (`CACHE_REDIS_ENABLED=true`) via `scripts\docker-dev.ps1 -Action init`.')
        } else {
            Write-Status 'OK' 'CACHE_REDIS_ENABLED' 'true (Redis cache enabled)'
        }

        foreach ($secretKey in @('POSTGRES_PASSWORD', 'REDIS_PASSWORD', 'AUTHENTICATION_API_KEY')) {
            $secretVal = $actualVars[$secretKey]
            if (Test-IsPlaceholderSecret -Value $secretVal) {
                Write-Status 'WARN' $secretKey 'Missing or still using placeholder value.'
                $Warnings.Add(("{0} is missing or still a placeholder." -f $secretKey))
                $NextSteps.Add(("Set a strong non-placeholder {0} in .env (or run `scripts\docker-dev.ps1 -Action init`)." -f $secretKey))
            } else {
                Write-Status 'OK' $secretKey 'Configured (non-placeholder)'
            }
        }
    }
}

# ------------------------------------------------------------------------------
# 3. Workspace Directories (logs/, backups/)
# ------------------------------------------------------------------------------
Write-Section "3. Workspace Directories (logs/, backups/)"

$logsPath = Join-Path $RepoRoot 'logs'
if (Test-Path -LiteralPath $logsPath) {
    Write-Status 'OK' 'logs/' 'Exists'
} elseif ($InitDirs) {
    New-Item -ItemType Directory -Force -Path $logsPath | Out-Null
    Write-Status 'OK' 'logs/' 'Created (-InitDirs)'
} else {
    Write-Status 'WARN' 'logs/' 'Missing'
    $Warnings.Add('Missing logs/ directory.')
    $NextSteps.Add('Create logs/: `New-Item -ItemType Directory -Force -Path logs | Out-Null`')
}

$backupsPath = Join-Path $RepoRoot 'backups'
if (Test-Path -LiteralPath $backupsPath) {
    Write-Status 'OK' 'backups/' 'Exists'
} elseif ($InitDirs) {
    New-Item -ItemType Directory -Force -Path $backupsPath | Out-Null
    Write-Status 'OK' 'backups/' 'Created (-InitDirs)'
} else {
    Write-Status 'INFO' 'backups/' 'Not created yet (created automatically by backup script when needed)'
}

# ------------------------------------------------------------------------------
# 4. Summary & Actionable Next Steps
# ------------------------------------------------------------------------------
Write-Section "4. Summary & Next Steps"

Write-Host ("  Required errors : {0}" -f $RequiredErrors.Count)
Write-Host ("  Warnings / Todo : {0}" -f $Warnings.Count)

if ($NextSteps.Count -gt 0) {
    Write-Host ""
    Write-Host "  Actionable Next Steps:" -ForegroundColor Yellow
    $i = 1
    foreach ($step in ($NextSteps | Select-Object -Unique)) {
        Write-Host ("    {0}. {1}" -f $i, $step)
        $i++
    }
} else {
    Write-Host "  [OK] Baseline environment is ready for Docker + Tauri Thin Client." -ForegroundColor Green
}

if ($RequiredErrors.Count -gt 0) {
    exit 1
}
if ($Strict -and $Warnings.Count -gt 0) {
    exit 1
}
exit 0
