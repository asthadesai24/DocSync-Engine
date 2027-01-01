# From the repository root, use Validate for offline checks or Preflight for
# read-only Docker checks. Up is for use only after the Step 5 handoff.
param(
    [ValidateSet('Validate', 'Preflight', 'Up')]
    [string]$Action = 'Validate',
    [ValidateSet('mongo', 'backend', 'frontend')]
    [string]$Service = 'frontend'
)

$ErrorActionPreference = 'Stop'
$composeFile = Join-Path $PSScriptRoot '..\compose.yaml'
$composeArgs = @('compose', '-f', $composeFile, '-p', 'docsync-engine')

function Invoke-DocSyncDockerChecked {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw 'Docker command failed.' }
}

function Assert-DocSyncStorage {
    $internal = Invoke-DocSyncDockerChecked network inspect docsync-i1-db-internal --format '{{.Internal}}'
    if ($internal -ne 'true') { throw 'Database network must be internal.' }

    $mounts = @{
        'docsync-i1-mongo-data' = '/data/db'
        'docsync-i1-mongo-config' = '/data/configdb'
    }
    $expected = @(Invoke-DocSyncDockerChecked ps -aq --no-trunc --filter 'name=^/docsync-i1-mongo$' --filter 'label=com.docker.compose.project=docsync-engine' --filter 'label=com.docker.compose.service=mongo')
    # Inspect mount metadata even for stopped containers. Never dump Config.Env.
    $ids = @(Invoke-DocSyncDockerChecked ps -aq --no-trunc)
    $attachments = @{}
    foreach ($id in $ids) {
        $attachments[$id] = @(Invoke-DocSyncDockerChecked inspect --type container $id --format '{{range .Mounts}}{{println .Name .Destination .Type .RW}}{{end}}')
    }
    foreach ($volume in $mounts.Keys) {
        $metadata = Invoke-DocSyncDockerChecked volume inspect $volume --format '{{.Name}} {{.Driver}} {{json .Labels}}'
        $name, $driver, $json = $metadata -split ' ', 3
        $labels = $json | ConvertFrom-Json
        $purpose = if ($mounts[$volume] -eq '/data/db') { 'mongodb-data' } else { 'mongodb-config' }
        if ($name -cne $volume -or $driver -cne 'local' -or
            $labels.'docsync.project' -cne 'docsync-engine' -or $labels.'docsync.purpose' -cne $purpose) {
            throw "Unexpected volume name, driver or ownership labels: $volume"
        }
        $owners = @($ids | Where-Object { $attachments[$_] -like "$volume *" })
        if ($owners.Count -eq 0 -and $expected.Count -eq 0) { continue }
        if ($owners.Count -ne 1 -or $expected.Count -ne 1 -or $owners[0] -ne $expected[0]) {
            throw "Unexpected container attachment to $volume. Verify the standalone handoff."
        }
        $bindings = $attachments[$owners[0]]
        $references = @($bindings -like "$volume *")
        if ($references.Count -ne 1 -or $references[0] -cne "$volume $($mounts[$volume]) volume true") {
            throw "Expected a single read/write named mount at $($mounts[$volume]) for $volume."
        }
    }
}

Invoke-DocSyncDockerChecked @composeArgs config --quiet
if ($Action -eq 'Validate') { return }
Assert-DocSyncStorage
if ($Action -eq 'Preflight') { return }

# Do not run concurrent Docker operations against these volumes during startup.
$upArgs = @('up', '-d', '--no-build', '--wait', '--wait-timeout', '180', $Service)
if ($Service -eq 'mongo') {
    Invoke-DocSyncDockerChecked @composeArgs @upArgs
    return
}

if (Test-Path Env:DOCSYNC_MONGO_APP_PASSWORD) { throw 'Unexpected existing application secret.' }
Add-Type -AssemblyName System.Security
$path = Join-Path $env:LOCALAPPDATA 'DocSync-Engine\secrets\mongo-app.dpapi'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$raw = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($path), $null, $scope)
try {
    if ($raw.Length -ne 32) { throw 'Unexpected credential format.' }
    $env:DOCSYNC_MONGO_APP_PASSWORD = [Convert]::ToBase64String($raw).TrimEnd('=').Replace('+','-').Replace('/','_')
    Invoke-DocSyncDockerChecked @composeArgs @upArgs
} finally {
    [Array]::Clear($raw, 0, $raw.Length)
    Remove-Item Env:DOCSYNC_MONGO_APP_PASSWORD -ErrorAction SilentlyContinue
}
