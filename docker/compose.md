# DocSync Compose operations

Increment 1 targets v0.2.0. Follow the [startup instructions](../README.md#run-with-docker-compose)
from the repository root. The tested environment used Windows PowerShell 5.1,
Docker Desktop with Linux AMD64 containers and Compose v5.8.1.

## Routing and readiness

| Service | Networks | Readiness |
| --- | --- | --- |
| frontend | docsync-engine_app | Nginx serves /healthz on 8080 |
| backend | docsync-engine_app and docsync-i1-db-internal | /api/v1/health reports ok and a live database on backend port 5000 |
| mongo | docsync-i1-db-internal | mongosh ping succeeds on 27017 |

Only the frontend publishes a port, bound to 127.0.0.1:8080. Vite builds
the dashboard with the relative API base `/api/v1`. Nginx resolves
`backend:5000` through Docker DNS and forwards the full versioned URI.
The backend authenticates as `docsync_app` at `mongo:27017` against
`documentation_reconciliation`. The Windows MongoDB service is independent.

Compose waits for MongoDB before starting the backend, then waits for
backend readiness before starting Nginx. The backend ensures indexes before
listening. A MongoDB ping alone cannot verify authentication. All services use
`unless-stopped`. A failed health probe alone does not restart a running process.

## Credentials and storage

Use [the PowerShell launcher](Invoke-DocSyncCompose.ps1) for startup.
`Validate` checks configuration offline. `Preflight` also checks the internal
network, expected storage and container attachments. It cannot lock Docker
against concurrent operations. Never scale MongoDB or start a standalone
server while Compose owns the volumes.

For backend or frontend startup, the launcher decrypts only
`%LOCALAPPDATA%\DocSync-Engine\secrets\mongo-app.dpapi` and supplies
`DOCSYNC_MONGO_APP_PASSWORD` to Compose through the process environment.
It clears the byte buffer and removes the variable on exit. Only the backend
receives the mounted secret at `/run/secrets/mongo_app_password` through
`MONGODB_PASSWORD_FILE`. Do not also set `MONGODB_URI`. Local development
retains URI support when the file setting is absent. Protect access to the
Windows account and Docker daemon. Avoid shell tracing and environment dumps.

If preflight rejects storage, inspect all owners and follow the
[MongoDB runbook](mongodb/README.md). Never create empty substitutes,
regenerate credentials, prune volumes or run initialization again.
For a 502, check backend health and shared network membership first.
If the backend exits, verify the original Windows account and credential
file, then run the database access checks before retrying.

## Read-only smoke tests

Run after startup. These checks use an unused diagram ID and make only GET requests.

```powershell
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8080'
docker compose ps
if ((Invoke-WebRequest "$base/" -UseBasicParsing -TimeoutSec 10).StatusCode -ne 200) {
    throw 'Dashboard unavailable'
}
if ((Invoke-WebRequest "$base/healthz" -UseBasicParsing -TimeoutSec 10).Content.Trim() -ne 'ok') {
    throw 'Nginx health failed'
}
$health = Invoke-RestMethod "$base/api/v1/health" -TimeoutSec 10
if ($health.status -ne 'ok' -or $health.database.connected -ne $true) {
    throw 'Backend or database unavailable'
}
$diagram = 'docsync-smoke-67'
foreach ($route in 'events','reconciliation') {
    $result = Invoke-RestMethod "$base/api/v1/$route/$diagram" -TimeoutSec 10
    if ($result.success -ne $true -or $result.diagramId -ne $diagram) {
        throw "Unexpected response from $route"
    }
}
```

## Verification record, 1 January 2027

| Check | Observed result |
| --- | --- |
| Standalone recovery | MongoDB reported an unclean shutdown and recovered from its checkpoint. The original cause of exit 255 remains unknown. Clean shutdown returned 0. |
| Backups | Both mounts archived before recovery and after clean shutdown under the local profile. SHA-256 checksums verified. Restore rehearsal outstanding. |
| Integration | Chrome rendered the connected dashboard and empty diagram state. JS, CSS, health, events and reconciliation returned 200. An unknown API route returned JSON 404. |
| Network | Backend resolved mongo. Frontend reached backend over HTTP. Only Nginx had a host binding. |
| Recreation | All three containers exited 0 and received new IDs. Both external volumes retained their names, destinations and creation time of 2026-12-31T10:38:02Z. |
| Before restarting backend | Both users authenticated. Exact application permissions and denial checks passed. All seven index definitions matched the baseline, including the two unique application IDs. |
| After startup | All services healthy. Dashboard HTTP, Nginx health, database connectivity, events and reconciliation checks passed again. |

For a repeat test, schedule downtime, record volume metadata and authenticated
index definitions, stop all three services and verify clean exits. With approval,
remove only the stopped service containers without removing volumes. Start
only MongoDB, verify access and compare both collections using authenticated
`getIndexes()` and `countDocuments({})` before the backend can recreate indexes.
Expect four indexes on `events` and three on `audit_records`. Then launch
the frontend with its dependencies and rerun the smoke tests.

Both collections contained zero documents before and after recreation.
Populated record persistence, ingestion and reconciliation with stored events
remain untested in this stack. Use a disposable environment for write tests.
