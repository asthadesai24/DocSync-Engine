# AI-Powered Documentation Reconciliation Engine

A MERN-stack service that reconciles documentation against the systems it describes.

Diagrams get edited by people, described by AI, and quietly invalidated by deployments.
This service ingests all three as immutable events, deterministically replays them into one
current documentation state, records why every event won or lost, and shows the result in a
React dashboard.



## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 5, HTML5, CSS |
| Backend | Node.js 20+, Express 4 |
| Database | MongoDB 7 locally or 8.0.40 in Compose, via Mongoose 9 |
| Language | JavaScript (ESM) |
| Tests | Node built-in test runner (`node:test`) — no test framework dependency |
| Containers | Docker Compose, Node.js 24, unprivileged Nginx |

No UI framework, no state library, no test runner, no ORM beyond Mongoose. The backend has
four runtime dependencies (`express`, `mongoose`, `cors`, `dotenv`) and zero devDependencies.

## How It Works

```text
POST /events ─→ validate ─→ append to immutable store
                                    │
                                    ▼
                      replay the diagram's full history
                                    │
                        ┌───────────┴───────────┐
                        ▼                       ▼
              reconciled state           one audit record
              (derived, never stored)    per decision (stored)
                        │                       │
                        └───────────┬───────────┘
                                    ▼
                    GET /reconciliation/:diagramId ─→ dashboard
```

Two decisions shape everything else:

**The reconciled state is never stored.** It is recomputed from the event store on every
read. Events are the only source of truth, so there is no cached projection that can drift,
and no migration to run when a rule changes.

**The audit trail *is* stored**, because "what we decided at the time" is not recoverable by
replay once the rules change. Ingest replays the *whole* history rather than folding the new
event onto a cached state — a late-arriving event has to be able to change where it sits in
the order, and which earlier decisions it invalidates.

## Project Structure

```text
DocSync-Engine/
  compose.yaml                     # frontend, backend and MongoDB
  docker/
    Invoke-DocSyncCompose.ps1      # preflight and startup with protected credentials
    Test-DocSyncInfrastructure.ps1 # read-only checks against the running stack
    compose.md                     # operations and troubleshooting
    step-8-integration.md          # test results and release verification
    mongodb/                       # provisioning, access checks and storage runbook
  backend/
    Dockerfile
    .dockerignore
    src/
      config/environment.js        # validated env configuration (throws on bad input)
      config/logging.js            # safe operational diagnostics
      config/database.js           # MongoDB connect / disconnect / status / index build
      controllers/health.controller.js
      controllers/eventController.js        # thin: maps service results to HTTP
      controllers/reconciliationController.js
      middleware/errorHandler.js   # single JSON error envelope writer
      middleware/notFound.js       # unmatched routes -> 404 error
      middleware/requestId.js      # correlation id per request
      models/Event.js              # immutable event schema + indexes
      models/AuditRecord.js        # append-only audit schema + indexes
      reconciliation/engine.js     # pure: events in, state + decisions out
      reconciliation/rules.js      # authority, resolutions, decisions, reasons
      reconciliation/eventOrdering.js   # canonical replay order + late detection
      reconciliation/conflictDetector.js # observes and describes, never mutates
      reconciliation/stateManager.js     # pure state transitions + field diff
      routes/health.routes.js
      routes/eventRoutes.js        # POST /events, GET /events/:diagramId
      routes/reconciliationRoutes.js     # GET /reconciliation/:diagramId
      services/health.service.js   # health payload construction
      services/eventService.js     # validate -> dedupe -> persist
      services/auditService.js     # decision -> immutable record (idempotent)
      services/reconciliationService.js  # engine + database + audit trail
      validators/eventValidator.js # pure validation + normalization
      app.js                       # Express wiring only (importable by tests)
      server.js                    # DB connect + HTTP listen + graceful shutdown
    tests/environment.test.js                   #  8 tests
    tests/health.test.js                        #  6 tests
    tests/event.test.js                         # 22 tests
    tests/reconciliation.test.js                # 32 tests (no database needed)
    tests/reconciliation.integration.test.js    #  4 tests
    tests/audit.test.js                         # 22 tests
    tests/manual-api-check.ps1     # curl-based smoke run against a live server
    .env.example
    package.json
  frontend/
    Dockerfile
    .dockerignore
    nginx.conf                     # static assets and same-origin API proxy
    src/
      components/BackendStatusCard.jsx
      components/ErrorBoundary.jsx
      components/DiagramIdForm.jsx      # diagram id entry, own draft state
      components/StateSummary.jsx       # headline version figures
      components/DiagramJsonView.jsx    # pretty-printed diagram JSON
      components/ExplanationPanel.jsx   # explanation + CURRENT/STALE/MISSING
      components/HistoryTable.jsx       # the audit trail
      components/StatusBadge.jsx
      hooks/useBackendHealth.js    # request state: loading / connected / error
      hooks/useReconciliation.js   # idle / loading / loaded / error, stale-safe
      pages/DashboardPage.jsx      # composes the dashboard
      services/apiClient.js        # fetch transport: base URL, timeout, errors
      services/healthApi.js        # GET /health
      services/reconciliationApi.js # GET /reconciliation/:id, GET /events/:id
      utils/format.js              # UTC timestamps, humanized constants
      styles/global.css
      App.jsx
      main.jsx
    index.html
    vite.config.js
    .env.example
    package.json
  package.json                     # root convenience scripts
  .gitignore
  README.md
```

All browser API calls go through `frontend/src/services/`; no component calls `fetch`
directly. Database access lives only in the model and service layers — routes and
controllers never touch Mongoose. The reconciliation engine imports neither Express nor
Mongoose.

## Run with Docker Compose

Use Windows PowerShell 5.1 from the repository root with Docker Desktop in
Linux container mode. The [Compose file](compose.yaml) expects an existing
internal network, two external volumes and the original Windows user's DPAPI
credentials. On a new machine, follow the [MongoDB runbook](docker/mongodb/README.md)
through provisioning and handoff first. Never bootstrap an existing database.

For an already migrated installation, run each command only if the previous
one succeeds. Keep loopback port 8080 free and use the default project name.

```powershell
.\docker\Invoke-DocSyncCompose.ps1 -Action Validate
.\docker\Invoke-DocSyncCompose.ps1 -Action Preflight
docker compose build backend frontend
if ($LASTEXITCODE) { throw 'Build failed' }
.\docker\Invoke-DocSyncCompose.ps1 -Action Up -Service frontend
docker compose ps
```

Open [the dashboard](http://127.0.0.1:8080/). Starting the frontend also
starts its dependencies. The helper uses local application images and waits
for health checks. Use `docker compose stop` to stop the stack and the same
helper to bring it back. See the [operations guide and test results](docker/compose.md)
for routing, secrets, smoke tests and recovery. To check a running stack without
restarting it, run `.\docker\Test-DocSyncInfrastructure.ps1`. For volume identity
checks, supply both timestamps from the [storage baseline](docker/mongodb/README.md#storage-verification-and-recovery-rehearsal).

## Installation

The following installation and run commands are for local development outside Compose.

Requires Node.js 20 or newer (developed on Node 22) and a running MongoDB instance
(developed against MongoDB 7 on `localhost:27017`).

```powershell
# from the repository root
npm install
npm run install:all
```

Or install each package directly:

```powershell
cd backend
npm install
cd ../frontend
npm install
```

Start MongoDB if it is not already running:

```powershell
net start MongoDB          # Windows service
# or: mongod --dbpath <your data directory>
```

The backend connects to MongoDB **before** it opens the HTTP port. If the database is
unreachable it prints the redacted URI, the reason, and how to fix it, then exits — it
does not start and serve requests it cannot persist.

## Environment Variables

For local development the backend uses existing process variables first,
then values from `.env` in its working directory, then application defaults.
The Compose stack supplies its own settings and needs no root `.env` file.

`backend/.env`

| Name | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Port the API listens on |
| `NODE_ENV` | `development` | One of `development`, `test`, `production` |
| `MONGODB_URI` | `mongodb://localhost:27017/documentation_reconciliation` | MongoDB connection string |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated browser origin allowlist |
| `MONGODB_PASSWORD_FILE` | Unset | Alternative to the URI for the provisioned Compose application user |

Keep credentials out of templates and source control. Compose loads the application
secret through the [DPAPI launcher](docker/compose.md#credentials-and-storage).

`frontend/.env`

| Name | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL, no trailing slash |

```powershell
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

Production requires a port from 1 to 65535 and either a MongoDB URI or a
readable password file. Supplying both fails startup. Local development and
tests can use port 0. Blank CORS settings use the local defaults. Explicit
lists accept HTTP(S) origins without credentials, wildcards, paths or queries.
Vite embeds public `VITE_` values at build time. The frontend Dockerfile sets
`VITE_API_URL=/api/v1`. Rebuild the frontend to change the bundled API path.

## Run Backend

```powershell
npm run backend          # from the root, watch mode on http://localhost:5000
```

```powershell
cd backend
npm run dev              # watch mode
npm start                # no watcher
```

## Run Frontend

```powershell
npm run frontend         # from the root, http://localhost:5173
```

```powershell
cd frontend
npm run dev
npm run build            # production bundle into frontend/dist
npm run preview          # serve the built bundle
```

Run both together from the root:

```powershell
npm run dev
```

Then open <http://localhost:5173>.

## Dashboard

The React client at <http://localhost:5173> is a read-only view of the reconciliation
system. It takes a diagram ID (default `diagram-001`), reads
`GET /reconciliation/:diagramId`, and renders:

| Panel | Shows |
| --- | --- |
| **Backend Status** | Live `/health` probe — Connected, or Disconnected with the reason |
| **Diagram ID** | The lookup form. Submitting the id already loaded refreshes it |
| **Current Reconciled State** | Diagram version, explanation version, explanation status, events stored, plus holding authority, applied-by event, changed-at, last processed event |
| **Diagram JSON** | The reconciled `diagram.content`, and `systemChanges` separately when a system event applied any |
| **AI Explanation** | The explanation text, its status badge, the versions behind that status, and a warning naming both versions when stale |
| **Reconciliation History** | The audit trail: timestamp, event, source, decision, reason, version |

Explanation status is shown as **CURRENT**, **STALE**, or **MISSING** (the backend's `none`
means no explanation has been recorded, which reads as MISSING to a person).

Three details worth knowing:

- The history table's **Event** and **Source** columns come from also reading
  `GET /events/:diagramId` and joining on `eventId`. An audit record stores the *decision*,
  not a copy of the event, so those two columns are a display-time join rather than a reason
  to duplicate event fields into the audit store. That second request is allowed to fail on
  its own — the two columns degrade to `—` instead of taking down the view.
- Timestamps render as UTC (`2026-08-16 10:00:00Z`), not local time, so what you see matches
  what the API returned and the order the trail was sorted by.
- An eventId can legitimately appear twice, marked `rev 2`. See
  [Audit revisions](#audit-revisions).

An unknown diagram is not an error — it renders as an empty state, matching the backend.

## API

Through Nginx, use only the versioned API paths under `/api/v1/`.
The bare paths below apply to direct backend access during local development.

Every `/events` and `/reconciliation` path below is served both bare and under `/api/v1`.
`GET /health` and `GET /api/v1/health` are distinct endpoints with different payloads.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Liveness probe, fixed two-field contract |
| `GET` | `/api/v1/health` | Operational detail for dashboards |
| `POST` | `/events` | Append one event, then reconcile and audit |
| `GET` | `/events/:diagramId` | That diagram's event history |
| `GET` | `/reconciliation/:diagramId` | Current reconciled state + audit trail |

There are no `PUT`, `PATCH`, or `DELETE` routes anywhere — they return `404`.

### Health

```powershell
curl http://localhost:5000/health
```

```json
{
  "status": "ok",
  "service": "documentation-reconciliation-engine"
}
```

```powershell
curl http://localhost:5000/api/v1/health
```

```json
{
  "status": "ok",
  "service": "documentation-reconciliation-engine",
  "environment": "development",
  "uptimeSeconds": 562.149,
  "timestamp": "2026-08-16T05:56:24.081Z",
  "database": {
    "connected": true,
    "state": "connected",
    "name": "documentation_reconciliation"
  }
}
```

Errors use one envelope everywhere, and server-side details are never leaked to clients:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Route GET /no-such-route does not exist.",
    "requestId": "b0473c34-dc18-4efb-962f-432355c0b27b"
  }
}
```

Every response carries an `x-request-id` header for tracing a call across client and
server logs.

### Event types

Events are the raw input to reconciliation. The store is **append-only**: events are
written once, never updated or deleted, and re-submitting an event is a no-op.

| `eventType` | Produced by | Diagram reference field | Also required |
| --- | --- | --- | --- |
| `diagram_edit` | `user`, `ai`, or `system` | `id` | `diagram_json` (object) |
| `ai_explanation` | `ai` only | `diagram_id` | `explanation_text` (string) |
| `system_event` | `system` only (default when omitted) | `related_diagram_id` | `event_type` — one of `deployment`, `api_change`, `code_merge`; optional `changes` (object) |

Every event additionally requires `eventId`, `eventType`, and an ISO 8601 `timestamp`.

### `POST /events`

```powershell
curl -X POST http://localhost:5000/events -H "Content-Type: application/json" -d '{
  "eventId": "evt-001",
  "eventType": "diagram_edit",
  "id": "diagram-001",
  "diagram_json": { "nodes": ["A", "B"], "edges": [["A", "B"]] },
  "timestamp": "2026-08-16T10:00:00.000Z",
  "source": "user"
}'
```

`201 Created` on first submission. Since Phase 4 the response also reports what the event
decided and the state it left behind:

```json
{
  "success": true,
  "duplicate": false,
  "event": {
    "eventId": "evt-001",
    "eventType": "diagram_edit",
    "diagramId": "diagram-001",
    "timestamp": "2026-08-16T10:00:00.000Z",
    "source": "user"
  },
  "reconciliation": {
    "diagramId": "diagram-001",
    "auditId": "aud-evt-001",
    "decision": "applied",
    "reason": "first_change",
    "conflicts": [],
    "stateChanges": [
      { "field": "diagramVersion", "from": 0, "to": 1 },
      { "field": "diagram.content", "from": null, "to": { "nodes": ["A", "B"], "edges": [["A", "B"]] } },
      { "field": "diagram.authority", "from": null, "to": "user" }
    ],
    "auditRecordsCreated": 1,
    "auditRecordsRevised": 0,
    "currentState": { "…": "the eight-field reconciled state" }
  }
}
```

`auditRecordsRevised` is non-zero when this event's arrival changed how an *earlier* event
had been resolved — the visible signal that history was reordered.

A reconciliation failure does not fail the request. The event is already in the append-only
store and cannot be rolled back, so a `500` would report a failed submission that actually
succeeded and send the client retrying into a `200` duplicate. The append is reported as the
success it was, with the problem surfaced alongside it in `reconciliation.error`.

`200 OK` when the same `eventId` arrives again — nothing is written, no decision is made,
no audit record is created, and the stored event is left exactly as it was even if the body
differs:

```json
{
  "success": true,
  "duplicate": true,
  "message": "Event already exists",
  "eventId": "evt-001"
}
```

`400 Bad Request` reports every problem at once rather than one per round trip:

```json
{
  "success": false,
  "error": {
    "message": "Invalid event",
    "details": [
      "eventId is required",
      "timestamp must be a valid ISO 8601 date string",
      "source must be \"user\" or \"ai\" or \"system\" for diagram_edit events",
      "diagram_json is required for diagram_edit events and must be an object"
    ]
  }
}
```

### `GET /events/:diagramId`

Returns that diagram's history ordered by `timestamp` ascending, ties broken by `eventId`:

```json
{
  "success": true,
  "diagramId": "diagram-001",
  "count": 3,
  "events": [
    { "eventId": "evt-001", "eventType": "diagram_edit", "diagramId": "diagram-001", "timestamp": "2026-08-16T10:00:00.000Z", "source": "user" },
    { "eventId": "evt-002", "eventType": "ai_explanation", "diagramId": "diagram-001", "timestamp": "2026-08-16T10:01:00.000Z", "source": "ai" },
    { "eventId": "evt-003", "eventType": "system_event", "diagramId": "diagram-001", "timestamp": "2026-08-16T10:02:00.000Z", "source": "system" }
  ]
}
```

### `GET /reconciliation/:diagramId`

The current reconciled state plus the audit trail that produced it, ordered by event
timestamp ascending.

```json
{
  "success": true,
  "diagramId": "diagram-001",
  "currentState": {
    "diagramId": "diagram-001",
    "diagram": {
      "content": { "nodes": ["A", "B"], "edges": [["A", "B"]] },
      "systemChanges": { "deployment": "v2" },
      "authority": "system",
      "updatedBy": "evt-003",
      "updatedAt": "2026-08-16T10:02:00.000Z"
    },
    "diagramVersion": 2,
    "explanation": "A connects to B.",
    "explanationVersion": 1,
    "explanationStatus": "stale",
    "generatedFromDiagramVersion": 1,
    "lastProcessedEvent": {
      "eventId": "evt-004",
      "eventType": "diagram_edit",
      "timestamp": "2026-08-16T10:05:00.000Z",
      "source": "user"
    }
  },
  "history": [
    {
      "auditId": "aud-evt-003",
      "eventId": "evt-003",
      "diagramId": "diagram-001",
      "timestamp": "2026-08-16T10:02:00.000Z",
      "decision": "applied",
      "reason": "higher_authority_applied",
      "conflicts": [{ "type": "conflicting_edit", "…": "detail" }],
      "previousVersion": { "diagramVersion": 1, "explanationVersion": 1, "explanationStatus": "current" },
      "resultingVersion": { "diagramVersion": 2, "explanationVersion": 1, "explanationStatus": "stale" },
      "stateChanges": [{ "field": "diagramVersion", "from": 1, "to": 2 }],
      "revision": 1,
      "recordedAt": "2026-08-16T05:47:55.363Z"
    }
  ]
}
```

This endpoint is **read-only**. It replays events to derive `currentState` but writes no
audit records — a `GET` that mutates is a trap for anything that caches or retries. Records
are written on ingest, and the full replay there backfills any that are missing.

An unknown `diagramId` is not an error. It returns `200` with the empty initial state
(`diagramVersion: 0`, `diagram: null`) and an empty `history`, matching how
`GET /events/:diagramId` reports a diagram with no events.

## Reconciliation Rules

The engine is a pure function: `reconcile(events, { diagramId })` → frozen result. No
Express, no Mongoose, no clock. Replaying the same events always yields byte-identical
state — there is deliberately no `reconciledAt` field, because a timestamp would make two
replays of identical input differ.

### Replay order

One canonical total order, and every consumer agrees on it:

1. `timestamp` ascending, compared as an **absolute instant**
2. `eventId` ascending as a deterministic tie-break

Timestamps are reduced to epoch milliseconds before comparison, never compared as strings.
`2026-08-17T00:30:00+05:30` sorts *after* `2026-08-16T23:00:00Z` as text but is the
*earlier* instant. Midnight and timezone-offset events only order correctly once both sides
are numbers. `eventId` comparison uses code units rather than `localeCompare`, because ICU
collation differs between Node builds and would make replay non-deterministic across
machines.

### Authority

`system > user > ai`.

A system event reflects what the running system actually did — a deployment, an API change,
a merge — so it outranks a human's drawing, which outranks an AI's. **Authority is checked
before time**: "latest wins" only settles a tie between changes of equal authority.

| Reason | When |
| --- | --- |
| `first_change` | Nothing held the diagram yet |
| `higher_authority_applied` | The incoming change outranks the one in state |
| `lower_authority_rejected` | The incoming change is outranked and loses |
| `latest_timestamp_applied` | Equal authority, incoming is later |
| `event_id_order_applied` | Equal authority, identical timestamp — eventId decides |
| `superseded_by_later_event` | Equal authority, incoming is older than what is in state |
| `explanation_applied` | An `ai_explanation` was recorded |
| `duplicate_event` | The `eventId` was already processed in this replay |
| `unsupported_event_type` | An event type the engine has no rule for |

Every processed event gets exactly one decision — `applied`, `rejected`, or `ignored` —
which is what makes the audit trail complete rather than a log of interesting moments only.
`rejected` means a real diagram change that lost to another change; `ignored` means the
event never competed.

### Event effects

- `diagram_edit` replaces `diagram.content` from `diagram_json` and bumps `diagramVersion`.
- `system_event` bumps `diagramVersion` and records `changes` in `diagram.systemChanges`,
  keeping the existing content — a deployment does not redraw the diagram, it changes what
  the diagram ought to say — while still taking authority over it.
- `ai_explanation` sets `explanation`, bumps `explanationVersion`, and records which diagram
  version it was written for. It **never** touches `diagram` or `diagramVersion`; that rule
  is enforced by the shape of `applyExplanation`, not by a check that could be forgotten.

Bumping `diagramVersion` is what invalidates an explanation written for the old one, so
`explanationStatus` follows from the versions rather than being set by hand:

| Status | Meaning |
| --- | --- |
| `none` | No explanation recorded (dashboard shows **MISSING**) |
| `current` | Generated from the diagram version currently in state |
| `stale` | `generatedFromDiagramVersion` is behind `diagramVersion` |

### Conflicts

Detection only observes and describes — the engine decides what to do, the detector records
what happened and why.

| `type` | Raised when |
| --- | --- |
| `duplicate_event` | A repeated `eventId` inside one replay |
| `conflicting_edit` | Two diagram changes competing, where authority differed or the timestamps were identical. An ordinary later edit from the same authority is a sequential revision, not a conflict |
| `stale_explanation` | A diagram change is about to strand a `current` explanation |
| `late_event` | An event arrived after one with a later timestamp |

Late arrival is a fact about the order events *came in*, so it is measured against the raw
input before that order is thrown away. `getEventsForReconciliation` therefore sorts by
`ingestedAt` rather than `timestamp` — which looks wrong and is deliberate. The engine sorts
chronologically itself; what it cannot recover on its own is arrival order, and handing it a
timestamp-sorted list would silently make every history look like it arrived in perfect
order.

## Audit Trail

Every reconciliation decision becomes an immutable record in `audit_records`.

| Field | Notes |
| --- | --- |
| `auditId` | Unique. `aud-<eventId>`, suffixed `-r<n>` from revision 2 on |
| `eventId` | The event whose processing produced this decision |
| `diagramId` | |
| `timestamp` | The triggering **event's** timestamp — history is ordered by this |
| `decision` | `applied` \| `rejected` \| `ignored` |
| `reason` | The rule that produced the decision |
| `conflicts` | Conflicts attributable to this event |
| `previousVersion` | `{diagramVersion, explanationVersion, explanationStatus}` before |
| `resultingVersion` | The same three fields after |
| `stateChanges` | Field-level diff as `[{field, from, to}]` |
| `revision` | Which time this decision was written down. Normally `1` |
| `recordedAt` | When it was written down, as opposed to when the event happened |

`recordedAt` is kept separate from `timestamp` so a late-arriving event is visibly a late
arrival rather than looking like it was processed on time.

`auditId` is derived from the `eventId` rather than random, and that is what makes recording
idempotent: replaying a diagram's history re-derives the same ids, the unique index refuses
them, and no duplicates accumulate. Because recording is called with a full replay, it also
doubles as a **backfill** — events ingested before the audit trail existed get records the
next time their diagram is reconciled.

### Audit revisions

A late-arriving event can change how an *earlier* event was resolved, and audit records are
immutable. So the change is recorded by appending a new revision, never by rewriting the
original — the trail shows both what was decided then and what is decided now.

Each decision therefore has three outcomes: no record yet → write revision 1; record matches
→ skip; record disagrees → append the next revision. "Matches" is a canonical fingerprint
built field by field in a fixed order, not a whole-object stringify: one side of the
comparison has been through MongoDB and the other has not, and assuming two documents
serialize their keys identically is the kind of thing that fails quietly and appends a
duplicate revision on every single write.

> **Never order revisions by `auditId`.** The suffix is decimal and unpadded, so
> `aud-x-r10` sorts before `aud-x-r2` and the sequence breaks at the tenth revision.
> Both "which revision is newest" and history ordering read the numeric `revision` field
> instead. This is a real bug that shipped and was fixed; `audit.test.js` case `6g` seeds
> eleven revisions specifically to keep it fixed.

### Immutability

Enforced at the model layer, not just by omitting routes. On **both** stores every field is
declared `immutable`, and `updateOne`, `updateMany`, `findOneAndUpdate`, `findOneAndReplace`,
`replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and re-saving a loaded document
all reject — with `EVENT_IMMUTABLE` (`events`) or `AUDIT_IMMUTABLE` (`audit_records`). An
audit trail that can be edited is not an audit trail.

Test cleanup has to go through `Model.collection.deleteMany({})` — the raw driver — because
the models refuse it. That the guard forces this is itself the point.

### Indexes

Deliberately minimal; four on `events`, three on `audit_records`.

| Collection | Index | Serves |
| --- | --- | --- |
| `events` | `_id` | default |
| `events` | `eventId` **unique** | the guarantee behind duplicate rejection |
| `events` | `diagramId + timestamp + eventId` | the history query |
| `events` | `timestamp` | time-range sweeps across all diagrams |
| `audit_records` | `_id` | default |
| `audit_records` | `auditId` **unique** | idempotent recording |
| `audit_records` | `diagramId + timestamp + auditId` | reads of one diagram's trail |

Ordering an event's revisions is left to an in-memory sort rather than given its own index —
one diagram's trail is small enough that that is cheaper than carrying another index.

## Tests

See the [Dockerization test report](docker/step-8-integration.md) for the
isolated workflow, recovery results, evidence limits and read-only checks.

The database tests delete fixtures at hardcoded loopback addresses. Run the
suite only with a disposable MongoDB instance in an isolated network namespace.
Use the [read-only smoke tests](docker/compose.md#read-only-smoke-tests) for Compose.

```powershell
cd backend
npm test
```

For the 46 database-independent tests, run from the repository root.

```powershell
node --test backend/tests/environment.test.js backend/tests/health.test.js backend/tests/reconciliation.test.js
```

The full suite contains 94 tests across six files.

| File | Tests | Needs MongoDB | Covers |
| --- | --- | --- | --- |
| `environment.test.js` | 8 | no | production validation, secret files and safe logging |
| `health.test.js` | 6 | no | health contract, error envelope, CORS, request id |
| `event.test.js` | 22 | yes | validation, dedupe, immutability, indexes |
| `reconciliation.test.js` | 32 | no | the engine as a pure function |
| `reconciliation.integration.test.js` | 4 | yes | stored events → engine |
| `audit.test.js` | 22 | yes | decisions → records, revisions, the API |

`reconciliation.test.js` is deliberately database-free — the engine is a pure function, so
proving determinism does not need MongoDB. It checks that all 120 arrival orders of five
events reconcile to the same state, that three replays produce byte-identical output, that
the input is never mutated, and that the returned state is frozen.

The three database-backed files use three **separate** databases —
`documentation_reconciliation_test`, `documentation_reconciliation_reconcile_test`, and
`documentation_reconciliation_audit_test`. `node --test` runs files in parallel, so sharing
one would let a file's cleanup delete another's fixtures mid-run. None of them touch
development data.

`tests/manual-api-check.ps1` is a separate curl-based smoke run against an already-running
server; it is not part of `npm test`.

## Notes

- The frontend has no test script — the dashboard was verified by building it, serving the
  built bundle, and rendering it against the live API.
- `npm run build` currently emits ~156 kB of JS (~50 kB gzipped) from 46 modules; that is
  React plus the app, with no other runtime dependencies.
