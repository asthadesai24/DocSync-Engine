# AI-Powered Documentation Reconciliation Engine

A MERN-stack service that will reconcile documentation against the systems it describes.
This repository contains the Phase 1 foundation (Express API, health endpoint, React
client) plus the Phase 2 persistence layer: an append-only MongoDB event store that
ingests diagram, AI, and system events exactly once.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 5, HTML5, CSS |
| Backend | Node.js 20+, Express 4 |
| Database | MongoDB 7 via Mongoose 9 |
| Language | JavaScript (ESM) |
| Tests | Node built-in test runner (`node:test`) |
| Planned | Docker (later phases) |

## Project Structure

```text
OnMysite/
  backend/
    src/
      config/environment.js        # validated env configuration (throws on bad input)
      config/database.js           # MongoDB connect / disconnect / status / index build
      controllers/health.controller.js
      controllers/eventController.js   # thin: maps service results to HTTP
      middleware/errorHandler.js   # single JSON error envelope writer
      middleware/notFound.js       # unmatched routes -> 404 error
      middleware/requestId.js      # correlation id per request
      models/Event.js              # immutable event schema + indexes
      routes/health.routes.js
      routes/eventRoutes.js        # POST /events, GET /events/:diagramId
      services/health.service.js   # health payload construction
      services/eventService.js     # validate -> dedupe -> persist
      validators/eventValidator.js # pure validation + normalization
      app.js                       # Express wiring only (importable by tests)
      server.js                    # DB connect + HTTP listen + graceful shutdown
    tests/health.test.js
    tests/event.test.js
    tests/manual-api-check.ps1     # curl-based smoke run against a live server
    .env.example
    package.json
  frontend/
    src/
      components/BackendStatusCard.jsx
      components/ErrorBoundary.jsx
      hooks/useBackendHealth.js    # request state: loading / connected / error
      pages/HomePage.jsx
      services/apiClient.js        # fetch transport: base URL, timeout, errors
      services/healthApi.js        # GET /health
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

All browser API calls go through `frontend/src/services/`; components never call `fetch`
directly. Database access lives only in the model and service layers — routes and
controllers never touch Mongoose.

## Installation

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

Copy each `.env.example` to `.env` in the same directory. The defaults work for local
development, so `.env` files are optional.

`backend/.env`

| Name | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Port the API listens on |
| `NODE_ENV` | `development` | One of `development`, `test`, `production` |
| `MONGODB_URI` | `mongodb://localhost:27017/documentation_reconciliation` | MongoDB connection string |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated browser origin allowlist |

Credentials belong in `.env`, which is git-ignored — never in source. Only
`.env.example` is committed.

`frontend/.env`

| Name | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL, no trailing slash |

```powershell
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Invalid configuration fails fast: the backend refuses to start on a bad `PORT`,
`NODE_ENV`, or empty `CORS_ORIGINS` rather than running half-configured.

## Run Backend

```powershell
npm run backend          # from the root, watch mode on http://localhost:5000
```

```powershell
cd backend
npm run dev              # watch mode
npm start                # no watcher
npm test                 # 28 API tests (needs MongoDB running)
```

The test suite uses a separate database, `documentation_reconciliation_test`, so running
it never touches development data.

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

Then open <http://localhost:5173>. The page shows **Backend Status: Connected** once the
API answers. Stop the backend and it shows **Disconnected** with the reason.

## Health Check

```powershell
curl http://localhost:5000/health
```

```json
{
  "status": "ok",
  "service": "documentation-reconciliation-engine"
}
```

A versioned endpoint adds operational detail for dashboards:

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

## Event Store API

Events are the raw input to reconciliation. The store is **append-only**: events are
written once, never updated or deleted, and re-submitting an event is a no-op.

Both paths below are also served under `/api/v1` (`POST /api/v1/events`).

### Event types

| `eventType` | Produced by | Diagram reference field | Also required |
| --- | --- | --- | --- |
| `diagram_edit` | `user`, `ai`, or `system` | `id` | `diagram_json` (object) |
| `ai_explanation` | `ai` only | `diagram_id` | `explanation_text` (string) |
| `system_event` | `system` only (default when omitted) | `related_diagram_id` | `event_type` — one of `deployment`, `api_change`, `code_merge` |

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

`201 Created` on first submission:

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
  }
}
```

`200 OK` when the same `eventId` arrives again — nothing is written, and the stored event
is left exactly as it was even if the body differs:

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

### How events are stored

Submissions are normalized into one shape so later phases read a single schema, while the
submitted body is preserved verbatim in `payload`:

```json
{
  "eventId": "evt-001",
  "eventType": "diagram_edit",
  "diagramId": "diagram-001",
  "timestamp": "2026-08-16T10:00:00.000Z",
  "source": "user",
  "payload": { "…": "the original request body, unchanged" },
  "ingestedAt": "2026-08-16T05:47:55.363Z",
  "schemaVersion": 1
}
```

Immutability is enforced at the model layer, not just by omitting routes: every field is
declared `immutable`, and `updateOne`, `updateMany`, `findOneAndUpdate`,
`findOneAndReplace`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`, and
re-saving a loaded document all reject with `EVENT_IMMUTABLE`. There are no `PUT`,
`PATCH`, or `DELETE` routes — those return `404`.

Collection `events` carries four indexes: `_id`, a **unique** index on `eventId` (the
guarantee behind duplicate rejection), a compound `diagramId + timestamp + eventId` index
serving the history query, and `timestamp` for time-range reads.

## Current Phase

**Current Phase: Phase 2 — MongoDB Persistence & Immutable Event Store**

Done in this phase:

- MongoDB connection module with status reporting, graceful disconnect, and an awaited
  index build (Mongoose builds indexes in the background, so writes that race the unique
  index would otherwise slip duplicates through)
- `Event` model: normalized shape, auto `ingestedAt`, `schemaVersion: 1`, original body
  kept in `payload`, immutability enforced in the schema and its hooks
- Standalone validator: required fields, ISO 8601 timestamps, per-type payload fields, and
  per-type source restrictions, reported as a structured `400` listing every problem
- `POST /events` and `GET /events/:diagramId` through routes → controller → service, with
  no database calls above the service layer
- Idempotent ingestion: pre-check plus a caught duplicate-key error, so concurrent
  submissions of one `eventId` insert exactly one document
- 22 event tests alongside the 6 Phase 1 tests, on an isolated test database

Completed in Phase 1:

- Express app with configuration, routing, and error layers separated
- `GET /health` through routes → controller → service
- CORS allowlist for the Vite dev server, rejections returned as `403 CORS_ORIGIN_NOT_ALLOWED`
- 404 handler plus a single error middleware; graceful shutdown on `SIGINT`/`SIGTERM`
- React page consuming `/health` through a service module and a `useBackendHealth` hook
- Root scripts, `.gitignore`, `.env.example` files, and API tests

Not implemented yet, by design: the reconciliation engine, conflict detection, authority
and resolution rules, the state manager, the audit engine, replay, AI regeneration,
reconciliation history, the React reconciliation dashboard, Docker, and authentication.
