---
name: mysql
description: Model, query, secure, and optimize MySQL relational data
version: 1.0.0
category: database
dependencies: []
---

## Purpose

Use MySQL for relational data requiring constraints, joins, and transactional consistency.

## Core concepts

Model tables with primary keys, foreign keys, NOT NULL/CHECK/UNIQUE constraints, normal forms, transactions, isolation, joins, and B-tree indexes. Denormalize only after a measured read need and with a consistency plan.

## Project structure

Store ordered, reversible migrations in `db/migrations/`, seed data separately, connection-pool setup in one adapter, and repository queries near their domain service. Do not alter production schema manually.

## Conventions

Use `utf8mb4`, UTC timestamps, explicit column lists, `DECIMAL` for money, foreign keys, and meaningful index names. Always use parameterized prepared statements: `db.execute('SELECT * FROM users WHERE id = ?', [id])`. Define stable sort order for every paginated query.

## Patterns

Wrap related writes in a short transaction: acquire connection, begin, execute parameterized queries, commit; rollback and release in `finally`. Use keyset pagination for deep lists. Read `EXPLAIN ANALYZE` before index/query changes and index join/filter/sort access patterns.

## Mistakes to avoid

Never concatenate untrusted SQL, use `SELECT *` on hot endpoints, omit transaction rollback/release, run schema migrations on app startup, use offsets indefinitely, or assume an index always helps.

## Debugging

Log query name/duration and safe parameters, inspect SQL mode and error code, reproduce on a test database, then use `EXPLAIN ANALYZE`, slow-query logs, lock inspection, and migration history.

## Testing

Run migration-up/down checks and repository integration tests against an isolated MySQL database. Test constraints, rollback, concurrent uniqueness, joins, pagination, and injection-shaped input.

## Security

Use a least-privilege app account, TLS, secret-managed credentials, restricted network access, encrypted/protected backups, parameterized queries, and allowlisted dynamic identifiers (sort fields cannot be placeholders).

## Performance

Use connection pools, right-sized indexes, bounded transactions, batch writes where appropriate, projections, query limits, and metrics for pool saturation, latency, locks, and slow queries.

## Integration

Use with Node/Express repository adapters and React data views. Docker supplies a disposable local database, but migrations must execute intentionally rather than through arbitrary application startup.

## Good implementation

An order service transaction inserts an order, inserts lines, decrements inventory conditionally, checks affected rows, commits, and exposes a repository query backed by a composite index.

## Anti-patterns

Avoid SQL built with template literals, application-only referential integrity, long transactions around network calls, EAV tables by default, missing indexes on foreign keys, and shared root credentials.

## Load this skill

Load for MySQL schema, migrations, SQL, joins, query optimization, pooling, transaction, data integrity, or SQL-injection review.
