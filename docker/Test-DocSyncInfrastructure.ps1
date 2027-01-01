# Windows PowerShell 5.1. Inspect the running stack without starting services.
# A failed assertion throws, so powershell.exe -File returns a nonzero exit code.
[CmdletBinding()]
param(
    [string]$DataCreatedAt,
    [string]$ConfigCreatedAt
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$compose = @('compose', '-f', (Join-Path $PSScriptRoot '..\compose.yaml'), '-p', 'docsync-engine')

function Invoke-DocSyncInspection {
    $output = & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker inspection failed ($LASTEXITCODE)." }
    return $output
}

function Assert-DocSyncCheck([bool]$Passed, [string]$Check) {
    if (!$Passed) { throw "FAIL: $Check" }
    Write-Host "PASS: $Check"
}

function Test-DocSyncBindings($Ports, [string]$Service) {
    # Docker lists exposed but unpublished ports with a null binding.
    $published = @($Ports.PSObject.Properties | Where-Object { $null -ne $_.Value })
    if ($Service -ne 'frontend') { return ($published.Count -eq 0) }
    if ($published.Count -ne 1 -or $published[0].Name -ne '8080/tcp') { return $false }
    $bindings = @($published[0].Value)
    return ($bindings.Count -eq 1 -and $bindings[0].HostIp -eq '127.0.0.1' -and
        $bindings[0].HostPort -eq '8080')
}

function Get-DocSyncResponse([string]$Path) {
    try {
        return Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0 -ErrorAction Stop `
            -Uri "http://127.0.0.1:8080$Path"
    } catch {
        # Never replay a server error body or request headers to the console.
        throw "FAIL: GET $Path"
    }
}

& (Join-Path $PSScriptRoot 'Invoke-DocSyncCompose.ps1') -Action Preflight
Write-Host 'PASS: Compose configuration, external storage labels and exclusive mount preflight'
$ids = @{}
$app = 'docsync-engine_app'
$db = 'docsync-i1-db-internal'
$members = @{ $app = @('frontend','backend'); $db = @('backend','mongo') }

foreach ($service in 'frontend','backend','mongo') {
    $matchesForService = @(Invoke-DocSyncInspection @compose ps --all --quiet $service)
    Assert-DocSyncCheck ($matchesForService.Count -eq 1) "Exactly one $service container"
    $id = $matchesForService[0]
    $ids[$service] = $id
    $state = Invoke-DocSyncInspection inspect --format '{{.State.Status}} {{.State.Health.Status}}' $id
    Assert-DocSyncCheck ($state -eq 'running healthy') "$service is running and healthy"
    $ports = Invoke-DocSyncInspection inspect --format '{{json .NetworkSettings.Ports}}' $id | ConvertFrom-Json
    Assert-DocSyncCheck (Test-DocSyncBindings $ports $service) "$service published ports match policy"
    $networks = Invoke-DocSyncInspection inspect --format '{{json .NetworkSettings.Networks}}' $id | ConvertFrom-Json
    $expected = @($members.Keys | Where-Object { $members[$_] -contains $service })
    $actual = @($networks.PSObject.Properties.Name)
    Assert-DocSyncCheck (!(Compare-Object $expected $actual)) "$service has only its expected networks"
}

# Preflight also supports first startup with no owner. A live audit must
# positively identify the running owner of each volume.
$baseline = @{ data = $DataCreatedAt; config = $ConfigCreatedAt }
foreach ($part in 'data','config') {
    $volume = "docsync-i1-mongo-$part"
    $owners = @(Invoke-DocSyncInspection ps -q --no-trunc --filter "volume=$volume")
    Assert-DocSyncCheck ($owners.Count -eq 1 -and $owners[0] -eq $ids.mongo) "$volume active owner is Compose mongo"
    $created = Invoke-DocSyncInspection volume inspect $volume --format '{{.CreatedAt}}'
    if ($baseline[$part]) {
        Assert-DocSyncCheck ($created -ceq $baseline[$part]) "$volume matches recorded creation time"
    } else {
        Write-Host "INFO: $volume created $created (no baseline supplied)"
    }
}
$uid = Invoke-DocSyncInspection exec $ids.mongo id -u mongodb
$gid = Invoke-DocSyncInspection exec $ids.mongo id -g mongodb
$processUid = Invoke-DocSyncInspection exec $ids.mongo grep '^Uid:' /proc/1/status
Assert-DocSyncCheck ($uid -ne '0' -and ($processUid -split '\s+')[2] -eq $uid) 'MongoDB runs as the non-root mongodb user'
foreach ($path in '/data/db','/data/configdb') {
    $owner = Invoke-DocSyncInspection exec $ids.mongo stat -c '%u:%g' $path
    Assert-DocSyncCheck ($owner -eq "${uid}:$gid") "$path owned by mongodb"
    Invoke-DocSyncInspection exec --user $owner $ids.mongo test -w $path
    Write-Host "PASS: MongoDB has write permission on $path"
}

foreach ($network in $app,$db) {
    $mode = Invoke-DocSyncInspection network inspect --format '{{.Driver}} {{.Internal}}' $network
    $expectedMode = if ($network -eq $db) { 'bridge true' } else { 'bridge false' }
    Assert-DocSyncCheck ($mode -eq $expectedMode) "$network bridge isolation"
    $attached = Invoke-DocSyncInspection network inspect --format '{{json .Containers}}' $network | ConvertFrom-Json
    $expected = @($members[$network] | ForEach-Object { $ids[$_] })
    Assert-DocSyncCheck (!(Compare-Object $expected @($attached.PSObject.Properties.Name))) "$network exact membership"
}

Invoke-DocSyncInspection exec $ids.frontend getent hosts backend | Out-Null
Invoke-DocSyncInspection exec $ids.frontend wget -T 5 -q -O /dev/null http://backend:5000/api/v1/health
Write-Host 'PASS: Frontend resolves backend and reaches its HTTP endpoint'
& docker exec $ids.frontend getent hosts mongo | Out-Null
$lookupExit = $LASTEXITCODE
Assert-DocSyncCheck ($lookupExit -eq 2) "Frontend cannot resolve mongo (getent exit $lookupExit)"
Invoke-DocSyncInspection exec $ids.backend node -e "require('node:dns').lookup('mongo',e=>process.exit(e?1:0))"
Write-Host 'PASS: Backend resolves mongo'

$page = Get-DocSyncResponse '/'
Assert-DocSyncCheck ($page.StatusCode -eq 200 -and $page.Content -match '/assets/[^"]+\.js') 'Dashboard HTML references a JavaScript bundle'
$nginx = Get-DocSyncResponse '/healthz'
Assert-DocSyncCheck ($nginx.StatusCode -eq 200 -and $nginx.Content.Trim() -eq 'ok') 'Nginx health'
foreach ($route in 'health','events/docsync-smoke-67','reconciliation/docsync-smoke-67') {
    $path = "/api/v1/$route"
    $response = Get-DocSyncResponse $path
    try { $body = $response.Content | ConvertFrom-Json } catch { throw "FAIL: Invalid JSON from $path" }
    $valid = if ($route -eq 'health') {
        $body.status -eq 'ok' -and $body.service -eq 'documentation-reconciliation-engine' -and
            $body.database.connected -is [bool] -and $body.database.connected
    } else {
        $body.success -is [bool] -and $body.success -and $body.diagramId -eq 'docsync-smoke-67'
    }
    Assert-DocSyncCheck ($response.StatusCode -eq 200 -and $valid) "GET $path through Nginx"
}
