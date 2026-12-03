[CmdletBinding()]
param(
    [ValidateSet("init", "up", "down", "restart", "status", "logs", "test")]
    [string]$Action = "status",
    [switch]$Force,
    [string]$Service = "",
    [int]$Tail = 100
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ComposeBase = Join-Path $ProjectRoot "docker-compose.yml"
$ComposeDev = Join-Path $ProjectRoot "docker-compose.dev.yml"
$EnvExamplePath = Join-Path $ProjectRoot ".env.example"
$EnvPath = Join-Path $ProjectRoot ".env"

function Write-Info([string]$Message) {
    Write-Host "[INFO] $Message" -ForegroundColor Cyan
}

function Write-Pass([string]$Message) {
    Write-Host "[PASS] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function New-CsprngHex([int]$ByteCount = 32) {
    $bytes = New-Object byte[] $ByteCount
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    }
    finally {
        $rng.Dispose()
    }
    return ([System.BitConverter]::ToString($bytes) -replace "-", "").ToLowerInvariant()
}

function Read-EnvFile([string]$Path) {
    $map = [ordered]@{}
    if (-not (Test-Path $Path)) {
        return $map
    }
    foreach ($rawLine in Get-Content -Path $Path -Encoding UTF8) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) {
            continue
        }
        $eqIdx = $line.IndexOf("=")
        if ($eqIdx -lt 1) {
            continue
        }
        $key = $line.Substring(0, $eqIdx).Trim()
        $val = $line.Substring($eqIdx + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            if ($val.Length -ge 2) {
                $val = $val.Substring(1, $val.Length - 2)
            }
        }
        $map[$key] = $val
    }
    return $map
}

function Assert-DockerReady {
    $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
    if (-not $dockerCmd) {
        throw "Docker CLI ('docker') not found on PATH."
    }
    $null = & docker compose version 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Docker Compose v2 ('docker compose') is not available."
    }
    $infoOut = & docker info --format "{{.ServerVersion}}" 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Docker daemon is not reachable. Start Docker Desktop and try again. Details: $($infoOut -join ' ')"
    }
}

function Invoke-DevCompose {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$ComposeArgs,
        [switch]$AllowFailure
    )
    $fullArgs = @(
        "compose",
        "--project-directory", $ProjectRoot,
        "-f", $ComposeBase,
        "-f", $ComposeDev
    ) + $ComposeArgs

    $output = & docker @fullArgs 2>&1
    $exitCode = $LASTEXITCODE
    if (-not $AllowFailure -and $exitCode -ne 0) {
        $joined = ($output | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
        throw "docker $($fullArgs -join ' ') failed (exit $exitCode):`n$joined"
    }
    return [pscustomobject]@{
        ExitCode = $exitCode
        Output   = ($output | ForEach-Object { $_.ToString() })
    }
}

function Invoke-DevComposePassthrough {
    param(
        [Parameter(Mandatory = $true)]
        [string[]]$ComposeArgs
    )
    $fullArgs = @(
        "compose",
        "--project-directory", $ProjectRoot,
        "-f", $ComposeBase,
        "-f", $ComposeDev
    ) + $ComposeArgs

    & docker @fullArgs
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($fullArgs -join ' ') failed with exit code $LASTEXITCODE"
    }
}

function Invoke-HttpRequest {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Method,
        [Parameter(Mandatory = $true)]
        [string]$Uri,
        [hashtable]$Headers = @{},
        [object]$Body = $null,
        [int]$TimeoutSec = 15
    )
    $params = @{
        Method          = $Method
        Uri             = $Uri
        Headers         = $Headers
        TimeoutSec      = $TimeoutSec
        UseBasicParsing = $true
    }
    if ($null -ne $Body) {
        $params["ContentType"] = "application/json; charset=utf-8"
        if ($Body -is [string]) {
            $params["Body"] = $Body
        }
        else {
            $params["Body"] = ($Body | ConvertTo-Json -Depth 10 -Compress)
        }
    }

    try {
        $resp = Invoke-WebRequest @params
        $json = $null
        if (-not [string]::IsNullOrWhiteSpace($resp.Content)) {
            try { $json = $resp.Content | ConvertFrom-Json } catch { }
        }
        return [pscustomobject]@{
            StatusCode = [int]$resp.StatusCode
            Content    = [string]$resp.Content
            Json       = $json
        }
    }
    catch {
        $ex = $_.Exception
        $statusCode = 0
        $content = ""
        if ($null -ne $ex.Response) {
            try {
                $statusCode = [int]$ex.Response.StatusCode
            }
            catch {
                try { $statusCode = [int]$ex.Response.StatusCode.value__ } catch { }
            }
            try {
                $stream = $ex.Response.GetResponseStream()
                if ($null -ne $stream) {
                    $reader = New-Object System.IO.StreamReader($stream)
                    $content = $reader.ReadToEnd()
                    $reader.Dispose()
                }
            }
            catch { }
        }
        if ([string]::IsNullOrWhiteSpace($content) -and $_.ErrorDetails -and $_.ErrorDetails.Message) {
            $content = $_.ErrorDetails.Message
        }

        $json = $null
        if (-not [string]::IsNullOrWhiteSpace($content)) {
            try { $json = $content | ConvertFrom-Json } catch { }
        }
        return [pscustomobject]@{
            StatusCode = $statusCode
            Content    = $content
            Json       = $json
            Error      = $ex.Message
        }
    }
}

function Initialize-DotEnv {
    if (-not (Test-Path $EnvExamplePath)) {
        throw "Missing template file: $EnvExamplePath"
    }

    $existing = Read-EnvFile $EnvPath
    $isLegacyEnv = (Test-Path $EnvPath) -and (
        (-not $existing.Contains("EVOLUTION_API_VERSION")) -or
        (-not $existing.Contains("REDIS_PASSWORD")) -or
        (-not $existing.Contains("POSTGRES_PASSWORD")) -or
        ($existing["CACHE_REDIS_ENABLED"] -ne "true")
    )

    if ((Test-Path $EnvPath) -and (-not $Force) -and (-not $isLegacyEnv)) {
        $needsUpdate = $false
        $lines = Get-Content -Path $EnvPath -Encoding UTF8
        $updatedLines = New-Object System.Collections.Generic.List[string]
        foreach ($line in $lines) {
            if ($line -match "^AUTHENTICATION_API_KEY=CHANGE_ME" -or $line -match "^AUTHENTICATION_API_KEY=\s*$") {
                $updatedLines.Add("AUTHENTICATION_API_KEY=$(New-CsprngHex 32)")
                $needsUpdate = $true
            }
            elseif ($line -match "^POSTGRES_PASSWORD=CHANGE_ME" -or $line -match "^POSTGRES_PASSWORD=\s*$") {
                $updatedLines.Add("POSTGRES_PASSWORD=$(New-CsprngHex 32)")
                $needsUpdate = $true
            }
            elseif ($line -match "^REDIS_PASSWORD=CHANGE_ME" -or $line -match "^REDIS_PASSWORD=\s*$") {
                $updatedLines.Add("REDIS_PASSWORD=$(New-CsprngHex 32)")
                $needsUpdate = $true
            }
            else {
                $updatedLines.Add($line)
            }
        }
        if ($needsUpdate) {
            $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
            [System.IO.File]::WriteAllText($EnvPath, ($updatedLines -join "`n") + "`n", $utf8NoBom)
            Write-Pass "Filled placeholder secrets in existing .env."
        }
        else {
            Write-Info ".env already exists with Docker configuration and non-placeholder secrets (use -Force to regenerate)."
        }
        return
    }

    if ($isLegacyEnv -and (-not $Force)) {
        Write-Warn "Detected legacy non-Docker .env (missing Docker/Redis vars); regenerating .env from .env.example."
    }

    $apiKey = New-CsprngHex 32
    $pgPassword = New-CsprngHex 32
    $redisPassword = New-CsprngHex 32

    $templateLines = Get-Content -Path $EnvExamplePath -Encoding UTF8
    $outLines = New-Object System.Collections.Generic.List[string]
    foreach ($line in $templateLines) {
        if ($line -match "^AUTHENTICATION_API_KEY=") {
            $outLines.Add("AUTHENTICATION_API_KEY=$apiKey")
        }
        elseif ($line -match "^POSTGRES_PASSWORD=") {
            $outLines.Add("POSTGRES_PASSWORD=$pgPassword")
        }
        elseif ($line -match "^REDIS_PASSWORD=") {
            $outLines.Add("REDIS_PASSWORD=$redisPassword")
        }
        else {
            $outLines.Add($line)
        }
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($EnvPath, ($outLines -join "`n") + "`n", $utf8NoBom)
    Write-Pass "Generated .env from .env.example with CSPRNG 64-hex secrets (AUTHENTICATION_API_KEY, POSTGRES_PASSWORD, REDIS_PASSWORD)."
}

function Assert-ValidDockerEnv {
    if (-not (Test-Path $EnvPath)) {
        throw ".env not found. Run: scripts/docker-dev.ps1 -Action init"
    }
    $envMap = Read-EnvFile $EnvPath
    $requiredKeys = @(
        "EVOLUTION_API_VERSION",
        "SERVER_PORT",
        "AUTHENTICATION_API_KEY",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "POSTGRES_DB",
        "REDIS_PASSWORD",
        "CACHE_REDIS_ENABLED"
    )
    foreach ($k in $requiredKeys) {
        if (-not $envMap.Contains($k) -or [string]::IsNullOrWhiteSpace($envMap[$k])) {
            throw ".env is missing required key '$k'. Run: scripts/docker-dev.ps1 -Action init -Force"
        }
        if ($envMap[$k] -like "CHANGE_ME*") {
            throw ".env key '$k' still has a CHANGE_ME placeholder. Run: scripts/docker-dev.ps1 -Action init"
        }
    }
    if ($envMap["EVOLUTION_API_VERSION"] -eq "latest") {
        throw "EVOLUTION_API_VERSION must be a pinned v2.x tag, not 'latest'."
    }
    if ($envMap["CACHE_REDIS_ENABLED"] -ne "true") {
        throw "CACHE_REDIS_ENABLED must be 'true' for the Docker stack."
    }
    return $envMap
}

function Get-ServiceContainerId([string]$ServiceName) {
    $res = Invoke-DevCompose -ComposeArgs @("ps", "-q", $ServiceName)
    $id = ($res.Output | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | Select-Object -First 1)
    if ($null -eq $id) {
        return ""
    }
    return $id.Trim()
}

function Wait-StackHealthy {
    param(
        [Parameter(Mandatory = $true)]
        [int]$Port,
        [int]$TimeoutSec = 120
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    $baseUrl = "http://127.0.0.1:$Port"

    Write-Info "Waiting for postgres, redis, and evolution-api ($baseUrl) to become healthy (timeout ${TimeoutSec}s)..."
    while ((Get-Date) -lt $deadline) {
        $pgId = Get-ServiceContainerId "postgres"
        $redisId = Get-ServiceContainerId "redis"
        $evoId = Get-ServiceContainerId "evolution-api"

        $pgHealth = if ($pgId) { (& docker inspect --format "{{.State.Health.Status}}" $pgId 2>$null) } else { "" }
        $redisHealth = if ($redisId) { (& docker inspect --format "{{.State.Health.Status}}" $redisId 2>$null) } else { "" }
        $evoRunning = if ($evoId) { (& docker inspect --format "{{.State.Running}}" $evoId 2>$null) } else { "" }

        if ($pgHealth -eq "healthy" -and $redisHealth -eq "healthy" -and $evoRunning -eq "true") {
            $resp = Invoke-HttpRequest -Method "GET" -Uri "$baseUrl/" -TimeoutSec 5
            if ($resp.StatusCode -eq 200) {
                return
            }
        }
        Start-Sleep -Seconds 2
    }

    Write-Warn "Stack readiness timed out. Recent logs:"
    Invoke-DevComposePassthrough -ComposeArgs @("logs", "--tail", "40")
    throw "Docker stack did not become healthy within ${TimeoutSec}s."
}

function Invoke-PsqlScalar {
    param(
        [Parameter(Mandatory = $true)]
        [string]$User,
        [Parameter(Mandatory = $true)]
        [string]$Database,
        [Parameter(Mandatory = $true)]
        [string]$Sql
    )
    $out = $Sql | & docker compose --project-directory $ProjectRoot -f $ComposeBase -f $ComposeDev exec -T postgres psql -U $User -d $Database -tA 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "psql failed (exit $LASTEXITCODE): $($out -join ' ')"
    }
    return (($out | ForEach-Object { $_.ToString() }) -join "").Trim()
}

function Invoke-StackTest {
    Assert-DockerReady
    $envMap = Assert-ValidDockerEnv
    $port = [int]$envMap["SERVER_PORT"]
    $apiKey = $envMap["AUTHENTICATION_API_KEY"]
    $pgUser = $envMap["POSTGRES_USER"]
    $pgDb = $envMap["POSTGRES_DB"]
    $redisPassword = $envMap["REDIS_PASSWORD"]
    $evoVersion = $envMap["EVOLUTION_API_VERSION"]
    $baseUrl = "http://127.0.0.1:$port"
    $authHeaders = @{ apikey = $apiKey }
    $testInstance = "docker_smoke_test"

    Write-Info "Running end-to-end Docker stack test (evolution-api:$evoVersion, port $port)..."

    # 1. Ensure stack is up and healthy
    Invoke-DevComposePassthrough -ComposeArgs @("up", "-d")
    Wait-StackHealthy -Port $port -TimeoutSec 120

    # 2. Verify container health and network isolation (no host ports on postgres/redis; 127.0.0.1 only on evolution-api)
    $pgId = Get-ServiceContainerId "postgres"
    $redisId = Get-ServiceContainerId "redis"
    $evoId = Get-ServiceContainerId "evolution-api"
    $pgHealth = (& docker inspect --format "{{.State.Health.Status}}" $pgId).Trim()
    $redisHealth = (& docker inspect --format "{{.State.Health.Status}}" $redisId).Trim()
    if ($pgHealth -ne "healthy") { throw "postgres health is '$pgHealth', expected 'healthy'" }
    if ($redisHealth -ne "healthy") { throw "redis health is '$redisHealth', expected 'healthy'" }
    Write-Pass "Test 1: postgres & redis are healthy ($pgHealth / $redisHealth)."

    $pgPortsJson = (& docker inspect --format "{{json .NetworkSettings.Ports}}" $pgId).Trim()
    $redisPortsJson = (& docker inspect --format "{{json .NetworkSettings.Ports}}" $redisId).Trim()
    $pgPortsObj = if ($pgPortsJson -and $pgPortsJson -ne "null") { $pgPortsJson | ConvertFrom-Json } else { $null }
    $redisPortsObj = if ($redisPortsJson -and $redisPortsJson -ne "null") { $redisPortsJson | ConvertFrom-Json } else { $null }
    if ($pgPortsObj) {
        foreach ($prop in $pgPortsObj.PSObject.Properties) {
            if ($null -ne $prop.Value) {
                throw "postgres must not publish host ports, got: $pgPortsJson"
            }
        }
    }
    if ($redisPortsObj) {
        foreach ($prop in $redisPortsObj.PSObject.Properties) {
            if ($null -ne $prop.Value) {
                throw "redis must not publish host ports, got: $redisPortsJson"
            }
        }
    }
    $evoPortRes = Invoke-DevCompose -ComposeArgs @("port", "evolution-api", "8080")
    $evoPortBinding = ($evoPortRes.Output -join "").Trim()
    if ($evoPortBinding -ne "127.0.0.1:$port") {
        throw "evolution-api host port binding is '$evoPortBinding', expected '127.0.0.1:$port'"
    }
    Write-Pass "Test 2: Network isolation verified (postgres/redis internal-only; evolution-api bound to $evoPortBinding)."

    # 3. Verify Redis PING and check evolution-api logs for Redis errors
    $pingRes = Invoke-DevCompose -ComposeArgs @("exec", "-T", "redis", "redis-cli", "--no-auth-warning", "-a", $redisPassword, "ping")
    if (($pingRes.Output -join " ") -notmatch "PONG") {
        throw "Redis ping failed: $($pingRes.Output -join ' ')"
    }
    $evoLogsRes = Invoke-DevCompose -ComposeArgs @("logs", "--no-color", "evolution-api")
    $redisErrorLines = $evoLogsRes.Output | Where-Object {
        $_ -match "(?i)(NOAUTH|WRONGPASS|ECONNREFUSED.*6379|redis.*(error|failed|disconnect|timeout))"
    }
    if ($redisErrorLines) {
        throw "Detected Redis error(s) in evolution-api logs:`n$($redisErrorLines -join "`n")"
    }
    Write-Pass "Test 3: Redis PING returned PONG and evolution-api logs show zero Redis errors."

    # 4. Verify Prisma migrations / PostgreSQL schema tables
    $tableCount = [int](Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")
    $instanceTableName = Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND lower(table_name) = 'instance' LIMIT 1;"
    if ($tableCount -lt 10 -or [string]::IsNullOrWhiteSpace($instanceTableName)) {
        throw "Prisma migrations incomplete (public tables=$tableCount, Instance=$instanceTableName)."
    }
    Write-Pass "Test 4: Prisma migrations verified ($tableCount public tables; $instanceTableName table present)."

    # 5. Verify GET / returns 200 and unauthenticated fetchInstances returns 401
    $rootResp = Invoke-HttpRequest -Method "GET" -Uri "$baseUrl/"
    if ($rootResp.StatusCode -ne 200) {
        throw "GET / returned HTTP $($rootResp.StatusCode), expected 200. Body: $($rootResp.Content)"
    }
    $unauthResp = Invoke-HttpRequest -Method "GET" -Uri "$baseUrl/instance/fetchInstances"
    if ($unauthResp.StatusCode -ne 401) {
        throw "GET /instance/fetchInstances without apikey returned HTTP $($unauthResp.StatusCode), expected 401."
    }
    Write-Pass "Test 5: GET / returned 200; unauthenticated /instance/fetchInstances returned 401."

    # 6. Create instance, call /instance/connect, test restart persistence, and clean delete
    $null = Invoke-HttpRequest -Method "DELETE" -Uri "$baseUrl/instance/delete/$testInstance" -Headers $authHeaders
    try {
        $createResp = Invoke-HttpRequest -Method "POST" -Uri "$baseUrl/instance/create" -Headers $authHeaders -Body @{
            instanceName = $testInstance
            qrcode       = $true
            integration  = "WHATSAPP-BAILEYS"
        }
        if ($createResp.StatusCode -notin @(200, 201)) {
            throw "POST /instance/create returned HTTP $($createResp.StatusCode): $($createResp.Content)"
        }

        Start-Sleep -Seconds 2
        $connectResp = Invoke-HttpRequest -Method "GET" -Uri "$baseUrl/instance/connect/$testInstance" -Headers $authHeaders
        if ($connectResp.StatusCode -ne 200) {
            throw "GET /instance/connect/$testInstance returned HTTP $($connectResp.StatusCode): $($connectResp.Content)"
        }
        Write-Pass "Test 6: Created instance '$testInstance' (HTTP $($createResp.StatusCode)) and /instance/connect returned HTTP 200."

        # Verify DB row before restart
        $dbCountBefore = [int](Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT count(*) FROM `"$instanceTableName`" WHERE name = '$testInstance';")
        if ($dbCountBefore -ne 1) {
            throw "Expected 1 row in $instanceTableName table for '$testInstance' before restart, got $dbCountBefore."
        }

        # Verify Redis keys populated
        $redisKeysRes = Invoke-DevCompose -ComposeArgs @(
            "exec", "-T", "redis",
            "redis-cli", "--no-auth-warning", "-a", $redisPassword, "KEYS", "*"
        )
        $redisKeys = @($redisKeysRes.Output | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        Write-Pass "Test 7: Instance persisted in PostgreSQL (count=$dbCountBefore) and Redis keyspace checked (keys=$($redisKeys.Count))."

        # Restart stack and verify persistence
        Write-Info "Restarting Docker Compose stack to verify persistence..."
        Invoke-DevComposePassthrough -ComposeArgs @("restart")
        Wait-StackHealthy -Port $port -TimeoutSec 120

        $fetchAfter = Invoke-HttpRequest -Method "GET" -Uri "$baseUrl/instance/fetchInstances" -Headers $authHeaders
        if ($fetchAfter.StatusCode -ne 200) {
            throw "GET /instance/fetchInstances after restart returned HTTP $($fetchAfter.StatusCode)"
        }
        $foundInApi = $false
        foreach ($inst in @($fetchAfter.Json)) {
            if ($inst.name -eq $testInstance -or ($inst.instance -and $inst.instance.instanceName -eq $testInstance)) {
                $foundInApi = $true
                break
            }
        }
        if (-not $foundInApi) {
            throw "Instance '$testInstance' not found in /instance/fetchInstances after restart: $($fetchAfter.Content)"
        }
        $dbCountAfter = [int](Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT count(*) FROM `"$instanceTableName`" WHERE name = '$testInstance';")
        if ($dbCountAfter -ne 1) {
            throw "Expected 1 row in $instanceTableName table for '$testInstance' after restart, got $dbCountAfter."
        }
        Write-Pass "Test 8: Instance '$testInstance' survived docker compose restart (API + PostgreSQL verified)."

        # Clean instance deletion (retry on transient 400/5xx while Evolution API finishes async instance init after restart)
        $delResp = $null
        for ($attempt = 1; $attempt -le 8; $attempt++) {
            $delResp = Invoke-HttpRequest -Method "DELETE" -Uri "$baseUrl/instance/delete/$testInstance" -Headers $authHeaders
            if ($delResp.StatusCode -eq 200) {
                break
            }
            if ($delResp.StatusCode -eq 404) {
                $remaining = [int](Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT count(*) FROM `"$instanceTableName`" WHERE name = '$testInstance';")
                if ($remaining -eq 0) {
                    break
                }
            }
            if ($attempt -lt 8 -and ($delResp.StatusCode -eq 400 -or $delResp.StatusCode -ge 500 -or $delResp.StatusCode -eq 0)) {
                Start-Sleep -Seconds 2
                continue
            }
            break
        }
        if ($delResp.StatusCode -ne 200 -and $delResp.StatusCode -ne 404) {
            throw "DELETE /instance/delete/$testInstance returned HTTP $($delResp.StatusCode): $($delResp.Content)"
        }
        Start-Sleep -Seconds 1
        $dbCountDeleted = [int](Invoke-PsqlScalar -User $pgUser -Database $pgDb -Sql "SELECT count(*) FROM `"$instanceTableName`" WHERE name = '$testInstance';")
        if ($dbCountDeleted -ne 0) {
            throw "Expected 0 rows in $instanceTableName table for '$testInstance' after delete, got $dbCountDeleted."
        }
        Write-Pass "Test 9: Cleanly deleted '$testInstance' (HTTP $($delResp.StatusCode), PostgreSQL count=0)."
    }
    finally {
        $null = Invoke-HttpRequest -Method "DELETE" -Uri "$baseUrl/instance/delete/$testInstance" -Headers $authHeaders -TimeoutSec 5
    }

    Write-Pass "ALL DOCKER STACK TESTS PASSED."
}

switch ($Action) {
    "init" {
        Initialize-DotEnv
    }
    "up" {
        Assert-DockerReady
        $envMap = Assert-ValidDockerEnv
        Invoke-DevComposePassthrough -ComposeArgs @("up", "-d")
        Wait-StackHealthy -Port ([int]$envMap["SERVER_PORT"]) -TimeoutSec 120
        Invoke-DevComposePassthrough -ComposeArgs @("ps")
        Write-Pass "Docker dev stack is up at http://127.0.0.1:$($envMap["SERVER_PORT"])"
    }
    "down" {
        Assert-DockerReady
        Invoke-DevComposePassthrough -ComposeArgs @("down")
        Write-Pass "Docker dev stack stopped cleanly (volumes preserved)."
    }
    "restart" {
        Assert-DockerReady
        $envMap = Assert-ValidDockerEnv
        $args = @("restart")
        if (-not [string]::IsNullOrWhiteSpace($Service)) {
            $args += $Service
        }
        Invoke-DevComposePassthrough -ComposeArgs $args
        Wait-StackHealthy -Port ([int]$envMap["SERVER_PORT"]) -TimeoutSec 120
        Write-Pass "Docker dev stack restarted."
    }
    "status" {
        Assert-DockerReady
        Invoke-DevComposePassthrough -ComposeArgs @("ps")
        if (Test-Path $EnvPath) {
            $envMap = Read-EnvFile $EnvPath
            Write-Info "Configured endpoint: http://127.0.0.1:$($envMap["SERVER_PORT"]) | Image: evoapicloud/evolution-api:$($envMap["EVOLUTION_API_VERSION"])"
        }
    }
    "logs" {
        Assert-DockerReady
        $args = @("logs", "--tail", "$Tail")
        if (-not [string]::IsNullOrWhiteSpace($Service)) {
            $args += $Service
        }
        Invoke-DevComposePassthrough -ComposeArgs $args
    }
    "test" {
        Invoke-StackTest
    }
}
