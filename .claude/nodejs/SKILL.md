---
name: nodejs
description: Build reliable Node.js runtimes, services, and tooling
version: 1.0.0
category: backend
dependencies:
  - javascript
---

## Purpose

Use Node.js for server runtimes, scripts, HTTP clients, filesystem work, and process orchestration.

## Core concepts

Understand npm/package-lock, ESM versus CommonJS, `process.env`, async I/O, streams/backpressure, EventEmitter error events, HTTP, and process signals. Node is single-threaded for JavaScript: async I/O does not make CPU work free.

## Project structure

Keep executable entry points thin; put configuration in `src/config/`, application code in `src/`, scripts in `scripts/`, and tests in `test/`. Pin supported Node versions with `engines` or a version file.

## Conventions

Use native async APIs (`fs/promises`), `node:` imports, explicit timeouts, centralized structured logging, and one validated configuration module. Return/rethrow errors with useful context; never continue after an invalid startup configuration.

## Patterns

For a server, listen only after dependencies connect; on `SIGTERM`/`SIGINT`, stop accepting work, drain/close connections, enforce a timeout, then exit with an appropriate code. Use streams for files/large responses and handle `error` on every stream.

## Mistakes to avoid

Avoid `readFileSync` or crypto/compression loops in request handlers, unbounded concurrency, orphaned timers, ignored Promise rejections, and package installation without lockfile review.

## Debugging

Start with `node --inspect`, examine process exit codes and structured logs, verify Node version/configuration, then isolate I/O versus CPU waits. Detect handle leaks in tests and reproduce signal shutdown locally.

## Testing

Use `node:test` or the project runner for modules and lifecycle behavior. Test config parsing and graceful shutdown; use temporary directories for filesystem integration tests.

## Security

Use least-privilege filesystem access, keep dependency updates reviewed, set resource/time limits, validate all external data, and do not expose debug endpoints or stack traces in production.

## Performance

Use non-blocking I/O, connection pooling, streaming, concurrency limits, and worker threads only for measured CPU-bound work. Monitor event-loop delay, memory, and open handles.

## Integration

Express runs on Node; load JavaScript with it. Database skills define persistence adapters, Docker defines production runtime packaging, and React consumes its API through Express.

## Good implementation

An entry point validates env, creates dependencies, starts an app, logs a ready event, and registers a single idempotent graceful-shutdown function.

## Anti-patterns

Avoid globals as service locators, callback/Promise hybrids, secrets in npm scripts, synchronous request-path I/O, and calling `process.exit()` before asynchronous cleanup finishes.

## Load this skill

Load for Node runtime, npm, scripts, server lifecycle, filesystem, streams, environment configuration, or process performance work.
