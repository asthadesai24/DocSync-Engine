---
name: mongodb
description: Model, query, secure, and optimize MongoDB data
version: 1.0.0
category: database
dependencies: []
---

## Purpose

Use MongoDB for document-oriented data with flexible but deliberately designed schemas. Mongoose may provide schemas, validation, and query helpers in Node applications.

## Core concepts

Documents live in collections and use BSON types including `ObjectId`. Model query shape before schema shape. Embed bounded data read/written together; reference independently growing, frequently shared, or separately authorized entities. Use aggregation for server-side transformation and transactions only when atomicity spans documents/collections.

## Project structure

Keep connection configuration separate from models/repositories. Put Mongoose schemas in `src/models/`, access/query logic in repositories/services, migrations/backfills in reviewed scripts, and index declarations near the schema.

## Conventions

Validate schema and API input, select only required fields, use UTC dates, set explicit unique/compound indexes, and use stable cursor pagination for large/mutable result sets. Treat a Mongoose `unique` index as a database constraint, not validation; handle duplicate-key errors.

## Patterns

Create indexes matching filter then sort order, verify them with `explain('executionStats')`, and use projections. For ownership queries use `{ ownerId, createdAt: -1, _id: -1 }` indexes. Use `$lookup` sparingly; precompute/read-models when repeated joins dominate.

## Mistakes to avoid

Avoid unbounded arrays/documents, queries without indexes, `$where`, fetching whole documents for lists, relying on `skip` for deep pagination, and assuming multi-document writes are atomic.

## Debugging

Inspect query filters/types (especially ObjectId), duplicate-key codes, schema casting, index definitions, and `explain` results. Check connection pool/timeout logs and reproduce queries in a non-production shell or test database.

## Testing

Integration-test schema constraints, indexes, CRUD, aggregation, transaction rollback, and pagination against an isolated MongoDB instance. Seed deterministic fixtures and clean only the test database.

## Security

Use authenticated, TLS-protected least-privilege users; never pass raw user objects as query filters/operators; disable public exposure; protect backups; and keep connection strings in secrets/config.

## Performance

Index frequent filters/sorts, limit projections/result size, avoid scatter-gather queries, monitor slow queries, and set sensible connection pool/timeouts. Every index increases write/storage cost.

## Integration

Pair with Node/Express for repositories and APIs, React for document-backed UI, JavaScript for ObjectId/input handling, and Docker Compose for local replica/service configuration.

## Good implementation

A `tasks` collection references `ownerId`, embeds a small status history, validates required fields, has `{ ownerId, updatedAt: -1 }`, and returns a cursor-limited projection.

## Anti-patterns

Avoid modeling MongoDB exactly like SQL tables, embedding unbounded comments, dynamic user-controlled operators, unindexed regex scans, and using transactions to compensate for unclear boundaries.

## Load this skill

Load for MongoDB/Mongoose models, document schema decisions, queries, indexes, aggregations, transactions, backup/security, or Mongo performance incidents.
