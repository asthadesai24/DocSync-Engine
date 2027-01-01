# Step 8 integration and recovery report

Increment 1 · v0.2.0 target · 1 January 2027 · Windows PowerShell

The recorded run passed **45 of 45 groups** with zero failures and zero
skips. The backend suite passed **94 of 94 tests**. These totals overlap.
No blocking defect was observed. This report documents a local Docker Desktop
run on `increment/01-dockerization` at `09a6ffb` (Step 7), following Compose
integration at `55967ca` (Step 6).

## Scope and evidence

The original application used loopback port 8080. Write and recovery tests
used project `docsync-step8-e2e-09a6ffb` on loopback port 18080 with separate
credentials, networks and named volumes. The isolated configuration was
derived in memory, with automatic restarts disabled. The original application
kept its container IDs and start times through the recovery tests.

| Group | Expected outcome | Recorded observation | Result |
| --- | --- | --- | --- |
| S8-001–S8-036 | Configuration, health, routing, authenticated storage, backend suite and isolated workflows pass | 36 groups passed through Step 8.6. See coverage below. | PASS |
| S8-037 | Liveness survives database loss while readiness fails | Disconnected after 2 s. Internal /health and frontend returned 200, event reads returned 503. Backend unhealthy after three probes at 69 s. | PASS |
| S8-038 | Reconnect without restarting backend | API reconnected after 5 s, Docker reported backend healthy at 26 s. Eight responses matched. | PASS |
| S8-039 | Replace backend and retain routing and access | New backend ID, secret owned by 1000:1000 with mode 0400, all eight responses matched. | PASS |
| S8-040 | Replace MongoDB without losing data | Clean exit 0, new ID, same two volumes, identical hashes for 10 events and 11 audit records. | PASS |
| S8-041 | Preserve indexes and access rules | Four event and three audit index definitions matched. Both users authenticated. Anonymous and out-of-scope reads were denied. | PASS |
| S8-042 | No credential hits or unexplained startup failures | 7,005 retained lines scanned. No known secret or credential-pattern matches. One controlled 503 and one 404 warning. | PASS |
| S8-043 | Non-root processes and no immediate resource pressure | Six non-privileged containers, zero effective PID 1 capabilities, 518.41 MiB and 1.63% CPU combined in one sample. | PASS |
| S8-044 | Publish only loopback frontends and isolate databases | Two distinct app networks and two internal database networks. Each backend joined both networks in its project. No backend or MongoDB host bindings. | PASS |
| S8-045 | Final regression matches baseline | Both dashboards returned 200 with JS and CSS. Both APIs reported connected. Eight responses, storage and permissions matched. | PASS |

The earlier summary preserves the aggregate for S8-001–S8-036. Individual
IDs, commands and raw results for those groups were unavailable when this
report was assembled. Preserve the original runner output on future runs.

## Step 9 release verification

On 1 January 2027, the read-only checks below ran against the application
at `59a7fed` with documentation edits only. The infrastructure verifier
returned exit code 0 with **34 passes, zero failures and zero skips**.
The S9 IDs follow its output order. They are separate from the historical
Step 8 totals. The original S8-001–S8-036 breakdown remains unavailable
after checking repository history and the local project testing directory.

Run from the repository root in Windows PowerShell. The timestamps identify
the original installation. On another installation, use its independently
recorded baseline from the [storage runbook](mongodb/README.md#storage-verification-and-recovery-rehearsal).

```powershell
docker compose config -q
if ($LASTEXITCODE) { throw 'Invalid Compose configuration' }
powershell.exe -NoProfile -File .\docker\Test-DocSyncInfrastructure.ps1 -DataCreatedAt '2026-12-31T10:38:02Z' -ConfigCreatedAt '2026-12-31T10:38:02Z'
if ($LASTEXITCODE) { throw 'Infrastructure verification failed' }
```

The [verifier](Test-DocSyncInfrastructure.ps1) checks the original stack.
The database network is `docsync-i1-db-internal` and the app network is
`docsync-engine_app`. Both diagram requests use `docsync-smoke-67`.

| ID | Check | Expected | Observed | Result |
| --- | --- | --- | --- | --- |
| S9-001 | Compose preflight | Valid configuration and exclusive storage | Configuration, labels and mount checks passed | PASS |
| S9-002 | Frontend count | One container | 1 | PASS |
| S9-003 | Frontend state | Running and healthy | Running and healthy | PASS |
| S9-004 | Frontend ports | 127.0.0.1:8080 | 127.0.0.1:8080 | PASS |
| S9-005 | Frontend networks | app | app | PASS |
| S9-006 | Backend count | One container | 1 | PASS |
| S9-007 | Backend state | Running and healthy | Running and healthy | PASS |
| S9-008 | Backend ports | No host binding | No host binding | PASS |
| S9-009 | Backend networks | app and database | app and database | PASS |
| S9-010 | MongoDB count | One container | 1 | PASS |
| S9-011 | MongoDB state | Running and healthy | Running and healthy | PASS |
| S9-012 | MongoDB ports | No host binding | No host binding | PASS |
| S9-013 | MongoDB networks | database | database | PASS |
| S9-014 | data volume owner | Only Compose mongo | Compose mongo alone | PASS |
| S9-015 | data volume creation | Recorded UTC timestamp below | 2026-12-31T10:38:02Z | PASS |
| S9-016 | config volume owner | Only Compose mongo | Compose mongo alone | PASS |
| S9-017 | config volume creation | Recorded UTC timestamp below | 2026-12-31T10:38:02Z | PASS |
| S9-018 | MongoDB process | Non-root mongodb user | PID 1 UID matched mongodb | PASS |
| S9-019 | /data/db ownership | MongoDB UID and GID | Both matched | PASS |
| S9-020 | /data/db access | Writable by owner | test -w succeeded | PASS |
| S9-021 | /data/configdb ownership | MongoDB UID and GID | Both matched | PASS |
| S9-022 | /data/configdb access | Writable by owner | test -w succeeded | PASS |
| S9-023 | App network | Non-internal bridge | Non-internal bridge | PASS |
| S9-024 | App membership | frontend and backend | frontend and backend | PASS |
| S9-025 | Database network | Internal bridge | Internal bridge | PASS |
| S9-026 | Database membership | backend and mongo | backend and mongo | PASS |
| S9-027 | Frontend to backend | DNS and HTTP available | Lookup and health request succeeded | PASS |
| S9-028 | Frontend to mongo | DNS lookup denied by isolation | getent exit 2 | PASS |
| S9-029 | Backend to mongo | DNS available | Node lookup succeeded | PASS |
| S9-030 | Dashboard | 200 with JS asset | 200 with JS reference | PASS |
| S9-031 | Nginx /healthz | 200 and ok | 200 and ok | PASS |
| S9-032 | Proxied health | 200, correct service, connected | 200, service matched, connected | PASS |
| S9-033 | Proxied events | 200, success and matching diagram | 200, success and ID matched | PASS |
| S9-034 | Proxied reconciliation | 200, success and matching diagram | 200, success and ID matched | PASS |

The [two-stack verification commands](#read-only-verification) also passed.

| ID | Check | Expected | Observed | Result |
| --- | --- | --- | --- | --- |
| S9-035 | Process identity and exposure | Healthy, non-root, only loopback frontends published | Six healthy services, UIDs 101/1000/999, zero effective capabilities, only ports 8080 and 18080 published on loopback | PASS |
| S9-036 | Dashboard and API | Two dashboards with JS, CSS and connected APIs | Both returned 200, assets loaded and both APIs reported connected | PASS |
| S9-037 | Isolated fixture replay | Eight GET responses match the Step 8 digest | Combined SHA-256 matched | PASS |

This pass did not rerun the 94-test suite, submit events, restart services
or restore backups. The aggregate Step 8 result is the only available
record for the first 36 groups. Individual historical results cannot be
inferred from these checks.

## Backend and workflow coverage

The backend runs `node --test` via `npm test` in `backend`. The six suites
under [backend/tests](../backend/tests) cover the following contracts.

| Suite | Assertions covered by the passing run |
| --- | --- |
| environment | Production settings, invalid configuration and secret-file handling |
| health | Liveness, operational health, request IDs, unknown routes and CORS |
| event | Diagram, AI and system events return 201. Invalid requests return 400. Repeat IDs return 200 without overwrites. Retrieval orders by timestamp and event ID. |
| reconciliation | Deterministic conflict handling, including simultaneous edits |
| reconciliation.integration | Stored history, chronological replay and repeatable state |
| audit | Audit history, immutability, duplicate handling and read-only reconciliation |

**Do not run the full suite against a shared MongoDB instance.** Three
suites hard-code 127.0.0.1:27017 with database names ending in `_test`,
`_audit_test` and `_reconcile_test`. They delete collection contents during
setup or cleanup. An environment override alone cannot redirect them. Use
a disposable runner with its own loopback MongoDB, no host networking,
no application volumes or credentials and no route to application databases.

The end-to-end comparison used GET requests through Nginx for both
`events` and `reconciliation` on four isolated diagrams. The comparison
hashed the response bodies in the order below. Database checks separately
compared sorted document and index snapshots. Both isolated volumes
(`mongo_data` and `mongo_config` under the project prefix) retained creation
time `2027-01-01T05:20:43Z`.

## Read-only verification

Run from the repository root while both stacks are running. These commands
expect the retained fixtures. A missing test project or changed fixture
requires investigation before comparing results. See the [operations guide](compose.md)
for original-stack-only checks and the [MongoDB runbook](mongodb/README.md)
for authenticated verification. Avoid printing expanded configuration or raw logs.

```powershell
$ErrorActionPreference = 'Stop'
$project = 'docsync-step8-e2e-09a6ffb'
docker compose config -q
if ($LASTEXITCODE) { throw 'Invalid Compose configuration' }
foreach ($name in 'docsync-engine', $project) {
    $ids = @(docker ps -q --filter "label=com.docker.compose.project=$name")
    if ($LASTEXITCODE -or $ids.Count -ne 3) { throw "Check services in $name" }
    foreach ($id in $ids) {
        docker inspect --format '{{.Name}} {{.State.Health.Status}} {{json .NetworkSettings.Ports}} {{range $n, $v := .NetworkSettings.Networks}}{{$n}} {{end}}' $id
        if ($LASTEXITCODE) { throw 'Inspection failed' }
        docker exec $id awk '/^Uid:|^Gid:|^CapEff:/ {print}' /proc/1/status
        if ($LASTEXITCODE) { throw 'Process inspection failed' }
    }
    docker stats --no-stream @ids
    if ($LASTEXITCODE) { throw 'Resource inspection failed' }
}
foreach ($port in 8080,18080) {
    $base = "http://127.0.0.1:$port"
    $page = Invoke-WebRequest "$base/" -UseBasicParsing -TimeoutSec 10
    $health = Invoke-RestMethod "$base/api/v1/health" -TimeoutSec 10
    if ($page.StatusCode -ne 200 -or $health.status -ne 'ok' -or
        $health.database.connected -ne $true) { throw "Unready on $port" }
    $assets = [regex]::Matches($page.Content, '(?:src|href)="(/assets/[^"]+\.(js|css))"')
    foreach ($type in 'js','css') {
        $files = @($assets | Where-Object { $_.Groups[2].Value -eq $type })
        if (!$files.Count) { throw "Missing $type on $port" }
        foreach ($file in $files) {
            $r = Invoke-WebRequest ($base + $file.Groups[1].Value) -UseBasicParsing -TimeoutSec 10
            if (!$r.RawContentLength -or $r.Headers['Content-Type'] -notmatch 'javascript|css') {
                throw "Invalid asset on $port"
            }
        }
    }
}
$prefix = 'STEP8-85-abfff579-3d5c-4188-b313-8bd80c30fe51'
$diagrams = "$prefix-AI", "$prefix-AUTH", "$prefix-TIE", 'STEP8-f6b22de7-29eb-441a-96dc-7e2656281a55-D001'
$sha = [Security.Cryptography.SHA256]::Create()
try {
    foreach ($diagram in $diagrams) {
        foreach ($route in 'events','reconciliation') {
            $uri = "http://127.0.0.1:18080/api/v1/$route/$diagram"
            $r = Invoke-WebRequest $uri -UseBasicParsing -TimeoutSec 10
            $body = $r.Content | ConvertFrom-Json
            if (!$body.success -or $body.diagramId -ne $diagram) { throw 'Unexpected response' }
            $bytes = $r.RawContentStream.ToArray()
            [void]$sha.TransformBlock($bytes,0,$bytes.Length,$null,0)
        }
    }
    [void]$sha.TransformFinalBlock(@(),0,0)
    $digest = [BitConverter]::ToString($sha.Hash).Replace('-','')
    if ($digest -ne '5B3BAE96CAA453A2D9BFE454ED79B5C7E0C6F4CFD008BD92F2456B407637DADD') {
        throw 'Isolated response baseline changed'
    }
    'All eight isolated responses matched'
} finally { $sha.Dispose() }
```

Compare the output with S8-043 and S8-044. Expect healthy services,
UID/GID 101 for Nginx, 1000 for Node and 999 for MongoDB. Resource usage varies.
Readiness requires both `status=ok` and `database.connected=true`. An HTTP
200 alone can occur during a database outage.

## Recovery procedure and limits

The approved run used Docker stop/start on the isolated MongoDB ID, then
Compose `up -d --no-deps --force-recreate --no-build --pull never --wait`
on the isolated backend and MongoDB separately. Never issue those actions
against the root configuration for this test. It references existing external
storage. Before any approved repeat, verify project labels, images, credentials,
mounts and exclusive ownership of both test volumes. Require a clean MongoDB
exit before replacement. Compare the snapshots and API digest after recovery.
Never allow two MongoDB processes to write to the same volume.

Retained logs exclude replaced containers. The scan cannot rule out exposure
in discarded logs. MongoDB warned about allocator and kernel settings,
connection limits and deprecated parameters. Review these before production.
The resource snapshot establishes neither load capacity nor sustained stability.
Volume reuse does not verify backup restoration. See the separate rehearsal below.

## Isolated backup and restore rehearsal

On 2027-01-01 the [restore test](mongodb/test-restore.sh) passed with the
Compose MongoDB image. Two loopback-only MongoDB processes used fresh data
directories inside one disposable container. A compressed mongodump archive
restored three synthetic documents across events and audit with zero failures.
Sorted BSON-aware document and index snapshots matched, including the unique
eventId index. This checks the tools and fixture only. The separate
[cold restore report](release-readiness-v0.2.0.md) covers identity recovery
and timing for a real snapshot taken before collection initialization.

From the repository root in PowerShell with the pinned image available locally,
run the script only through the disposable container below.

```powershell
Get-Content -Raw docker/mongodb/test-restore.sh | docker run --rm -i --network none --pull never --user 999:999 --entrypoint bash mongo@sha256:409c6c0c62512e19f2b24460e17d5114ed147d555ef4b782d72c902cb816c81c -c "tr -d '\r' | bash"
if ($LASTEXITCODE) { throw 'Restore rehearsal failed' }
```
