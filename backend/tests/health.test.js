import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp } from '../src/app.js';

let server;
let baseUrl;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('GET /health returns the exact health contract', async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await response.json(), {
    status: 'ok',
    service: 'documentation-reconciliation-engine',
  });
});

test('GET /health echoes a request id header', async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.ok(response.headers.get('x-request-id'), 'expected an x-request-id header');
});

test('GET /api/v1/health adds operational detail', async () => {
  const response = await fetch(`${baseUrl}/api/v1/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.service, 'documentation-reconciliation-engine');
  assert.equal(typeof body.environment, 'string');
  assert.equal(typeof body.uptimeSeconds, 'number');
  assert.ok(!Number.isNaN(Date.parse(body.timestamp)), 'expected an ISO timestamp');
});

test('unknown routes return a 404 error envelope', async () => {
  const response = await fetch(`${baseUrl}/does-not-exist`);
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.error.code, 'NOT_FOUND');
  assert.equal(typeof body.error.message, 'string');
  assert.equal(typeof body.error.requestId, 'string');
});

test('a browser origin outside the allowlist is rejected', async () => {
  const response = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'http://evil.example.com' },
  });
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error.code, 'CORS_ORIGIN_NOT_ALLOWED');
});

test('an allowlisted origin receives CORS headers', async () => {
  const response = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'http://localhost:5173' },
  });

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('access-control-allow-origin'),
    'http://localhost:5173',
  );
});
