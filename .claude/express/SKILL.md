---
name: express
description: Build REST APIs and backend services using Express.js
version: 1.0.0
category: backend
dependencies:
  - javascript
  - nodejs
---

## Purpose

Use Express to expose HTTP APIs with clear routing, thin controllers, and testable business services.

## Core concepts

Requests move through middleware, routes, controllers, services, and persistence. Middleware order matters. A controller translates HTTP to a service call; services enforce business rules; models/repositories persist data.

## Project structure

Use `src/routes/`, `controllers/`, `services/`, `middleware/`, `models/`, `validators/`, `utils/`, and `app.js`. Keep server startup separate from `app.js` so tests can import the app.

## Conventions

Version APIs (`/api/v1`), use plural resource nouns, validate `params`, `query`, and `body` before controllers, and return consistent JSON error envelopes such as `{ error: { code, message, details } }`. Use `201` with `Location` for creates, `204` only with no response body, `400` validation, `401` unauthenticated, `403` unauthorized, `404` absent, `409` conflict, and `500` unexpected failures.

## Patterns

Register authentication, request IDs, parsing with size limits, validation, routes, a 404 handler, then one four-argument error middleware. Wrap async route errors or use an error-forwarding helper. Put password/session/token logic in dedicated auth services and apply authorization checks against the loaded resource.

## Mistakes to avoid

Avoid business/database logic in routes/controllers, sending a response twice, exposing internal errors, trusting `req.body`, using `200` for every case, and authentication without authorization.

## Debugging

Trace a request ID through middleware, log method/path/status/duration without secrets, reproduce with a focused HTTP request, and check route order, JSON parsing, validation, and async error forwarding.

## Testing

Test services independently and test routes through the app with a real test database or controlled adapter. Cover validation, auth/authz, not-found, conflict, and error serialization. Verify API contracts and status codes.

## Security

Set body size limits, CORS allowlists, security headers, rate limits for sensitive endpoints, secure cookies/token handling, password hashing, and request validation. Prevent mass assignment by picking allowed fields. Never log authorization headers.

## Performance

Paginate collections, avoid synchronous handlers, set timeouts, reuse database pools, cache only with invalidation rules, and measure route latency by endpoint/status.

## Integration

Requires Node.js and JavaScript. Pair with MongoDB or MySQL for persistence; React consumes the documented API; Docker packages the process and its runtime configuration.

## Good implementation

`POST /users` validates a DTO, controller calls `userService.create`, service enforces uniqueness via repository, and centralized middleware maps a domain conflict to `409`.

## Anti-patterns

Avoid `app.use` catch-alls before routes, raw database queries in controllers, `catch { res.status(500) }` everywhere, wildcard production CORS, and permission checks based only on client-supplied roles.

## Load this skill

Load for Express setup, endpoints, middleware, REST semantics, authentication/authorization architecture, API tests, or backend request debugging.
