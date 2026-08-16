---
name: fullstack
description: Coordinate frontend, API, database, testing, and Docker skills for complete applications
version: 1.0.0
category: orchestration
dependencies: []
---

## Purpose

Use this orchestration skill for a feature spanning UI, API, persistence, or deployment. It selects only the technology skills that own affected layers and keeps contracts aligned.

## Core concepts

Two supported shapes are MERN: `React -> Express on Node -> MongoDB`, and SQL: `React -> Express on Node -> MySQL`. Docker can package every layer. The UI owns presentation and local interaction; Express owns HTTP/auth boundaries; services own rules; databases own durable data and constraints.

## Project structure

For generated applications use:

```text
project/
  frontend/src/{components,pages,hooks,services,utils,context,assets}/
  backend/src/{routes,controllers,services,models,middleware,validators,utils}/
  docker/
  docker-compose.yml
  .env.example
  .gitignore
  README.md
```

## Conventions

Inspect the existing repository first. Trace one feature from form/component to API client, route, controller, service, repository/model, migration/index, and tests. Define request/response/error contracts before implementing. Keep secrets out of the client and repository.

## Patterns

For a login feature, load React, HTML5, CSS, JavaScript, Node.js, Express, and exactly one database skill. Build: accessible form -> client validation/status -> `POST /api/v1/auth/login` -> validator -> auth service -> parameterized/repository lookup -> secure session/token response. Add tests at form, route, and service layers. For a generated app, first scaffold package manifests/config, then a vertical-slice health feature, then domain features, database indexes/migrations, Compose, documentation, and test commands.

## Mistakes to avoid

Avoid selecting both databases without a real dual-store requirement, duplicating validation rules without a shared contract, direct frontend database access, putting database logic in controllers, or starting container/database work before environment contracts exist.

## Debugging

Follow the request ID and payload shape across browser network panel, API logs, service logs, and database query logs. Verify CORS/base URL/auth cookie settings, request validation, schema/index/migration state, and Docker DNS/health before rewriting code.

## Testing

Test each layer proportionally: unit tests for validators/services, API integration tests for contracts/auth, UI interaction tests for user states, database integration for queries/constraints, and one end-to-end smoke path. Run the actual relevant commands and report exact results.

## Security

Apply defense in depth: semantic safe UI output, server validation, authentication plus authorization, least-privilege DB credentials, parameterized/repository queries, TLS/secrets, rate limits, security headers, dependency review, and no secret logs.

## Performance

Set budgets and measure: avoid React waterfall requests, API N+1 calls, unbounded lists, missing indexes, blocking Node work, and oversized images/containers. Paginate APIs and make database query/index decisions from actual access patterns.

## Integration

Skill selection examples: login + MongoDB = `react html5 css javascript nodejs express mongodb`; SQL tuning = `mysql`; containerization only = `docker`; React page = `react javascript html5 css`. Docker is additive whenever runtime packaging changes.

## Good implementation

A task endpoint has an accessible React form, a typed/validated payload contract, thin Express controller, service authorization, Mongo compound index or MySQL foreign key/index, explicit loading/error UI, and tests that verify a user cannot access another user's task.

## Anti-patterns

Avoid big-bang rewrites, loading every skill for a simple CSS change, API contracts implied by UI code, database schema changes without migrations/index reviews, and claiming integration tests passed without running them.

## Load this skill

Load for MERN/SQL application generation, cross-layer feature work, authentication, end-to-end debugging, architecture decisions, or Dockerized complete-stack changes.
