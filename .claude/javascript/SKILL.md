---
name: javascript
description: Build, debug, test, and review modern JavaScript safely
version: 1.0.0
category: language
dependencies: []
---

## Purpose

Use JavaScript for browser behavior, Node services, shared validation, and tooling. Prefer clear ES2022+ code over clever abstractions.

## Core concepts

Use `const` by default and `let` only for reassignment; never use `var`. Understand lexical scope, closures, `this`, objects/arrays, destructuring, spread/rest, optional chaining, and nullish coalescing. Use named functions for stack traces and arrow functions for short callbacks. Treat Promises as values: `await` them inside `try/catch`; do not mix callback, Promise, and async styles in one API. Know the event loop: do not put CPU-heavy work on the request/UI path. Use ESM consistently (`import`/`export`) unless the existing package is CommonJS.

## Project structure

Keep feature code together where practical: `src/features/<feature>/`, shared pure helpers in `src/utils/`, external clients in `src/services/`, and tests adjacent or in `test/`. Put configuration parsing in one module.

## Conventions

Use descriptive camelCase names, strict equality, early returns, small pure functions, and JSDoc when types are non-obvious. Parse environment variables once; validate their required presence and shape at startup. Validate untrusted data at boundaries and return typed/structured errors. Avoid mutation; use `map`, `filter`, `reduce`, `some`, and `find` where they clarify intent.

## Patterns

```js
export async function getProfile(id, client) {
  if (!Number.isInteger(id) || id < 1) throw new TypeError('id must be a positive integer');
  const response = await client.get(`/profiles/${id}`);
  return response.data;
}
```

Use `Promise.all` only for independent work. On `fetch`, check `response.ok` before parsing expected data; use `AbortController` for cancellable requests. Serialize only JSON-safe data and handle malformed JSON explicitly.

## Mistakes to avoid

Avoid implicit coercion, swallowed errors, floating promises, `async` callbacks in `forEach`, global mutable state, deep nested conditionals, and secrets in source or client bundles.

## Debugging

Reproduce with a minimal input, inspect the error stack and values at the failing boundary, then use the Node/browser debugger and targeted logging with request IDs. Check async ordering, module format, environment loading, and JSON shape before changing logic.

## Testing

Unit-test pure functions and error paths with `node:test` or the project runner. Mock network/time/randomness at boundaries; integration-test real serialization and API contracts. Test invalid, empty, and boundary inputs as well as the happy path.

## Security

Never evaluate user input. Validate and normalize inputs, escape output in the rendering layer, keep secrets in environment variables, and avoid logging credentials, tokens, or complete personal data.

## Performance

Avoid synchronous filesystem and CPU work on servers, repeated allocations in hot loops, N+1 asynchronous calls, and unnecessary copies of large arrays. Measure using profiling before optimizing.

## Integration

This is a dependency of React, Node.js, and Express. Apply its boundary validation and error rules to HTML forms, database adapters, and Docker configuration parsing.

## Good implementation

Use a pure validator returning `{ value, errors }`, call it at an HTTP/form boundary, and let a thin adapter translate errors into UI or HTTP responses.

## Anti-patterns

Do not build dynamic code with `eval`, hide failures with empty catches, use `any`-shaped unchecked JSON throughout an app, or add a utility library for a single native operation.

## Load this skill

Load for any JavaScript modification, async/API behavior, validation, client logic, Node tooling, or when another selected skill lists it as a dependency.
