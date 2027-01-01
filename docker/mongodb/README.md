# DocSync MongoDB on Docker Desktop

Step 5 provisions one authenticated MongoDB 8.0.40 server. Step 6 transfers
its storage to the Compose service `mongo` under the same container name.
Run the PowerShell 5.1 examples from the repository root. The standalone
launch commands below apply only to initial provisioning or approved rollback.

**Already provisioned?** Skip directly to [Verify access](#verify-access).
The Step 5 database already has users and named volumes. Never run the
bootstrap against the Windows MongoDB service or an existing data directory.

| Resource | Setting |
| --- | --- |
| Image | `mongo:8.0.40` on Linux AMD64 |
| Container | `docsync-i1-mongo` |
| Internal bridge | `docsync-i1-db-internal`, DNS alias `mongo` |
| Database storage | `docsync-i1-mongo-data` at `/data/db` |
| Additional storage | `docsync-i1-mongo-config` at `/data/configdb` |
| Administrative login | `docsync_admin` in `admin`, role `userAdminAnyDatabase` |
| Application login | `docsync_app` in `documentation_reconciliation`, role `docsyncAppendOnly` |

The application role grants only `find`, `insert`, `createCollection`,
`createIndex` and `listIndexes` on `events` and `audit_records`. Mongoose
creates indexes before opening its HTTP port. The role cannot modify or
delete existing documents. Reserve the administrator for identity management.

## Verify access

Use the Windows account and machine that provisioned the secrets. The files
contain 32 random bytes each protected with current-user DPAPI. The helper
converts them to unpadded base64url and pipes the pair to the container over
standard input. Never print the pair, enable shell tracing or pass it as
command arguments. Keep encrypted files outside the repository and build
contexts. Protect the Windows profile and plan credential recovery before
migration. Do not regenerate passwords for a populated volume.

Define this helper before either verification or fresh setup.

```powershell
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$container = 'docsync-i1-mongo'
$dir = Join-Path $env:LOCALAPPDATA 'DocSync-Engine\secrets'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser

function Invoke-DocSyncMongoScript {
    param([ValidateSet('verify-mongodb','init-users')][string]$Name = 'verify-mongodb')
    $script = Get-Content -Raw -LiteralPath "docker/mongodb/$Name.js"
    $pair = foreach ($account in 'admin','app') {
        $path = Join-Path $dir "mongo-$account.dpapi"
        $encrypted = [IO.File]::ReadAllBytes($path)
        $raw = [Security.Cryptography.ProtectedData]::Unprotect($encrypted,$null,$scope)
        try {
            if ($raw.Length -ne 32) { throw 'Unexpected credential format' }
            [Convert]::ToBase64String($raw).TrimEnd('=').Replace('+','-').Replace('/','_')
        } finally { [Array]::Clear($raw,0,$raw.Length) }
    }
    ($pair -join ' ') | docker exec -i $container mongosh --quiet --norc --host 127.0.0.1 admin --eval $script
    if ($LASTEXITCODE) { throw "MongoDB check failed: $Name" }
}
```

Run the default read-only check.

```powershell
docker inspect $container --format '{{.State.Status}} {{.State.Health.Status}} {{json .NetworkSettings.Ports}}'
docker inspect $container --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}'
Invoke-DocSyncMongoScript
```

Expect a healthy container with no published port and the two mappings above.
The script uses separate connections, checks both identities and compares
the exact effective privileges. Authorized reads may return no documents.
Anonymous, unrelated collection, cross-database and administrative reads
must fail with MongoDB code 13. Authentication failure (18) or a connection
error is not a successful denial. The script never prints document contents.

## Fresh setup on a new machine only

Use an empty environment. First define the helper above. Stop on any
unexpected existing resource or nonzero Docker exit code. The image digest
below identifies the tested release. Review version and digest together
before upgrading.

```powershell
$network = 'docsync-i1-db-internal'
$data = 'docsync-i1-mongo-data'
$config = 'docsync-i1-mongo-config'
$image = 'mongo@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c'
function Invoke-DocSyncDocker {
    & docker @args
    if ($LASTEXITCODE) { throw 'Docker command failed' }
}
$names = @(Invoke-DocSyncDocker ps -a --format '{{.Names}}')
$nets = @(Invoke-DocSyncDocker network ls --format '{{.Name}}')
$vols = @(Invoke-DocSyncDocker volume ls --format '{{.Name}}')
if ($names -contains $container -or $nets -contains $network -or
    $vols -contains $data -or $vols -contains $config) {
    throw 'Existing infrastructure detected. Stop and inspect ownership.'
}
foreach ($account in 'admin','app') {
    if (Test-Path (Join-Path $dir "mongo-$account.dpapi")) { throw 'Existing secret' }
}
Invoke-DocSyncDocker pull $image
Invoke-DocSyncDocker network create --internal --driver bridge --label docsync.project=docsync-engine --label docsync.increment=01 $network
Invoke-DocSyncDocker volume create --label docsync.project=docsync-engine --label docsync.purpose=mongodb-data $data
Invoke-DocSyncDocker volume create --label docsync.project=docsync-engine --label docsync.purpose=mongodb-config $config
```

Generate two independent credentials once. The file creation mode rejects
overwrites. Only the current Windows account receives a file access rule.

```powershell
[void][IO.Directory]::CreateDirectory($dir)
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try {
    foreach ($account in 'admin','app') {
        $path = Join-Path $dir "mongo-$account.dpapi"
        $raw = New-Object byte[] 32
        $rng.GetBytes($raw)
        $enc = [Security.Cryptography.ProtectedData]::Protect($raw,$null,$scope)
        [Array]::Clear($raw,0,$raw.Length)
        $file = [IO.File]::Open($path,'CreateNew','Write','None')
        try { $file.Write($enc,0,$enc.Length) } finally { $file.Dispose() }
        $acl = Get-Acl -LiteralPath $path
        $acl.SetAccessRuleProtection($true,$false)
        $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
        Set-Acl -LiteralPath $path -AclObject $acl
    }
} finally { $rng.Dispose() }
```

Use only the newly created empty volumes. Do not attach other services
until initialization completes. No host port is published. The health probe
checks server responsiveness only.

```powershell
$health = "mongosh --quiet --norc --host 127.0.0.1 --eval 'quit(db.adminCommand({ping:1}).ok ? 0 : 1)'"
Invoke-DocSyncDocker run -d --name $container --network $network --network-alias mongo `
    --label docsync.project=docsync-engine --label docsync.increment=01 `
    --mount "type=volume,source=$data,target=/data/db" `
    --mount "type=volume,source=$config,target=/data/configdb" `
    --health-cmd $health --health-interval 15s --health-timeout 8s `
    --health-start-period 30s --health-retries 5 --stop-timeout 30 `
    $image mongod --auth --bind_ip_all
for ($i = 0; $i -lt 30; $i++) {
    $state = Invoke-DocSyncDocker inspect $container --format '{{.State.Health.Status}}'
    if ($state -eq 'healthy') { break }
    Start-Sleep -Seconds 2
}
if ($state -ne 'healthy') { throw 'MongoDB is not ready' }
Invoke-DocSyncMongoScript -Name init-users
Invoke-DocSyncMongoScript
```

The first write uses MongoDB's [localhost exception](https://www.mongodb.com/docs/manual/core/localhost-exception/).
The script requires an unauthenticated shell and refuses access-control-free
instances. It never resets passwords or replaces roles. Repeating setup on
an initialized instance fails. Provisioning is not atomic. If it stops partway,
preserve both secrets and volumes, inspect the reported step with the
administrator and repair only the missing identity or role.

## Standalone to Compose handoff

Skip this section if `docker compose ps -a mongo` already lists the server.
For an existing standalone installation, verify access first. Record the full
container ID, image digest, volume creation times and destinations. Confirm
the network is internal and neither volume has another owner, including stopped
containers. Pause other Docker operations against these resources.

1. Build both application images as described in the [root README](../../README.md).
   The helper's preflight intentionally rejects the standalone owner.
2. Stop the verified standalone server with a 30-second timeout. Require exit
   code 0. If the previous shutdown was unclean, preserve a cold copy before
   recovery, then verify the original server and obtain a clean shutdown.
3. Back up both stopped mounts outside the repository, restrict access and
   verify checksums. Rehearse restoration on isolated storage before relying
   on a backup for important data.
4. With explicit approval, remove only the verified stopped container by ID.
   Omit volume removal flags. Preserve both external volumes, the internal
   network and both DPAPI files. Never run two servers on one database volume.
5. Run the following commands individually. Stop on failure. Define the
   [verification helper](#verify-access) first.

```powershell
.\docker\Invoke-DocSyncCompose.ps1 -Action Preflight
.\docker\Invoke-DocSyncCompose.ps1 -Action Up -Service mongo
Invoke-DocSyncMongoScript
.\docker\Invoke-DocSyncCompose.ps1 -Action Up -Service frontend
docker compose ps
```

Confirm the same volume names, creation times and mount destinations.
If access fails, leave application services stopped. Check the image, mounts,
Windows account and DPAPI files before considering rollback. Never rerun
provisioning. To roll back, first stop Compose, verify a clean database exit
and obtain approval to remove its stopped containers. Confirm zero owners
before reusing the original standalone launch command with the existing resources.

## Standalone replacement and recovery

1. Record the container ID, image digest, network, both volume names and
   creation times. Verify access and take a restorable backup before replacing
   a database holding important data. Named volumes alone are not backups.
2. Stop the identified container with a 30-second timeout. Check for exit
   code 0. Remove only that stopped container after approval. Retain both
   named volumes, the network and both encrypted credentials.
3. Check that both original volumes still exist and no other server uses
   them. Never run two MongoDB servers against the same data directory.
4. Reuse the container launch and readiness commands above with the original
   image and volumes. **Skip credential generation and init-users.** Run the
   read-only verification helper. Compare a previously recorded isolated
   marker, timestamp and collection UUID if performing a persistence test.
5. If verification fails, stop dependent services and inspect the mounts and
   credentials before making changes. Never initialize a replacement volume
   as a shortcut to recovery.

## Storage verification and recovery rehearsal

Run from the repository root. These timestamps belong to the original Step 6
installation. For another installation, use its independently recorded baseline.
Omitting the two arguments reports creation times without comparing them.

```powershell
.\docker\Test-DocSyncInfrastructure.ps1 `
    -DataCreatedAt '2026-12-31T10:38:02Z' `
    -ConfigCreatedAt '2026-12-31T10:38:02Z'
```

Preflight checks local volume drivers, project and purpose labels, exclusive
attachments (including stopped containers) and read/write destinations. The
live verifier also checks the running owner, process UID and directory access
without writing a probe. Timestamps help detect replacements but cannot prove
data integrity. A mismatch requires investigation before startup or migration.

### Cold backup checks

The 1 January 2027 clean set predates backend collection initialization.
It can recover provisioned identities but cannot demonstrate recovery of later
events or indexes. The pre-recovery set followed an unclean shutdown. Keep it
separate. Both sets passed SHA-256 and archive listing checks during Step 7.6.
The config archive contained just its directory. The [clean restore report](../release-readiness-v0.2.0.md)
records the isolated recovery. The unclean set remains untested.

For a trusted local backup, validate both archives before planning a restore.
Adjacent checksums detect corruption but do not authenticate the backup source.

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'DocSync-Engine\backups\clean-20270101-094153'
foreach ($part in 'db','configdb') {
    $file = Join-Path $dir "$part.tar"
    $expected = (Get-Content -LiteralPath "$file.sha256" -Raw -ErrorAction Stop).Trim()
    $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
    if ($expected -notmatch '^[a-f0-9]{64}$' -or $actual -ne $expected) {
        throw "Checksum mismatch for $part"
    }
    $entries = @(tar.exe -tf $file)
    if ($LASTEXITCODE -or !$entries.Count -or ($entries -notmatch "^$part/") -or
        ($entries -match '(^|/)\.\.(/|$)')) { throw "Unexpected archive layout for $part" }
    if ($part -eq 'db' -and $entries -notcontains 'db/WiredTiger.wt') {
        throw 'Missing WiredTiger metadata'
    }
    Write-Output "PASS $part checksum and listing"
}
```

### Isolated rehearsal plan

1. Obtain approval for a disposable restore. Select a matched clean archive
   pair and its snapshot-time inventory. Confirm the original DPAPI account
   and machine are available. Keep backups and credentials outside Git.
2. Allocate two new empty test volumes and a unique test container name.
   Verify neither test volume is a live volume or attached elsewhere.
   Use the recorded MongoDB image digest, no network and no published ports.
3. Restore into the empty test volumes with MongoDB stopped. Preserve numeric
   ownership and modes. Map archive roots to the correct mount paths exactly
   once. Check for accidental nested directories before starting the test server.
4. Start only the test server with authentication. Verify health, then point
   the verification helper's container variable at the verified test ID.
   Run only verify-mongodb. Compare roles, counts and index definitions to
   the selected snapshot. Never initialize restored credentials.
5. Record elapsed recovery time, snapshot age and discrepancies. If checks
   fail, preserve evidence and leave the live system unchanged. Stop the test
   server cleanly and confirm exit 0. Check live service health again.
   Any cutover or disposal of test storage requires separate approval.

Before relying on backups for populated data, schedule a fresh clean backup
with snapshot-time counts and indexes, then repeat the isolated rehearsal.
Agree acceptable data loss and downtime with the project owner before cutover.

## Integration boundaries

Keep the Windows service on its existing loopback port. The automated backend
tests hardcode loopback database addresses and delete records. Run them only
against a separate disposable instance in an isolated network namespace.

Keep MongoDB internal and give only the backend access to the
application credential. Use host `mongo:27017` with authentication database
`documentation_reconciliation`. Do not pass administrator credentials to the
backend or any database secret to Vite. Verify authenticated Mongoose startup,
all seven indexes and end-to-end dashboard behavior separately.
