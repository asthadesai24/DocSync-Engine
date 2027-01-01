import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config/environment.js';
import { logFailure } from '../src/config/logging.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

const production = { NODE_ENV: 'production', MONGODB_URI: 'mongodb://mongo:27017/demo' };
const marker = 'synthetic-sensitive-value';

test('development defaults and ephemeral test ports still work', () => {
  const config = readConfig({});
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.port, 5000);
  assert.match(config.mongodbUri, /^mongodb:\/\/localhost:27017\//);
  assert.equal(readConfig({ NODE_ENV: 'test', PORT: '0' }).port, 0);
});

test('production needs a database and a usable TCP port', () => {
  for (const MONGODB_URI of [undefined, '', '   ']) {
    assert.throws(() => readConfig({ NODE_ENV: 'production', MONGODB_URI }), /Production requires/);
  }
  for (const PORT of ['0', '65536', '-1', '1.5', '1e3', '0x10']) {
    assert.throws(() => readConfig({ ...production, PORT }), /Invalid PORT/);
  }
  assert.equal(readConfig({ ...production, PORT: '65535' }).port, 65535);
});

test('MongoDB authority checks preserve multi-host, IPv6 and SRV syntax', () => {
  for (const MONGODB_URI of ['mongodb://a:27017,b:27017/db?replicaSet=rs',
    'mongodb://[::1]:27017/db', 'mongodb+srv://cluster.example.org/db']) {
    assert.equal(readConfig({ ...production, MONGODB_URI }).mongodbUri, MONGODB_URI);
  }
  for (const MONGODB_URI of ['http://mongo', 'mongodb:///db', 'mongodb://u:p@/db',
    'mongodb://:27017/db', 'mongodb://bad host', 'mongodb://a,,b']) {
    assert.throws(() => readConfig({ MONGODB_URI }), /Invalid MONGODB_URI/);
  }
});

test('CORS normalizes valid origins and rejects unsafe entries', () => {
  assert.deepEqual(readConfig({ CORS_ORIGINS: 'https://EXAMPLE.org:443/, http://[::1]:8080' }).corsOrigins,
    ['https://example.org', 'http://[::1]:8080']);
  for (const CORS_ORIGINS of ['*', 'https://*.example.org', 'ftp://host', 'https://u:p@host',
    'http://a/path', 'http://a/..', 'http://a?q=1', 'http://a#fragment', 'http://a,', 'bad']) {
    assert.throws(() => readConfig({ CORS_ORIGINS }), /Invalid CORS_ORIGINS/);
  }
});

test('Compose password file is required, validated and mutually exclusive with a URI', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'docsync-config-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'synthetic');
  const env = { NODE_ENV: 'production', MONGODB_PASSWORD_FILE: path };
  assert.throws(() => readConfig(env), /Cannot read/);
  assert.throws(() => readConfig({ ...production, ...env }), /only one/);
  writeFileSync(path, marker);
  assert.throws(() => readConfig(env), /password format/);
  writeFileSync(path, 'x'.repeat(43) + '\r\n');
  const uri = new URL(readConfig(env).mongodbUri);
  assert.equal(uri.username, 'docsync_app');
  assert.equal(uri.host, 'mongo:27017');
  assert.equal(uri.searchParams.get('authSource'), 'documentation_reconciliation');
  assert.equal(uri.searchParams.get('authMechanism'), 'SCRAM-SHA-256');
});

test('configuration errors omit supplied values', () => {
  for (const key of ['PORT', 'NODE_ENV', 'CORS_ORIGINS', 'MONGODB_URI', 'MONGODB_PASSWORD_FILE']) {
    assert.throws(() => readConfig({ [key]: marker }), (err) => !err.message.includes(marker));
  }
});

test('failure logs retain known codes but omit driver messages, nested data and raw rejections', (t) => {
  const calls = [];
  t.mock.method(console, 'error', (...args) => calls.push(args));
  logFailure('Connection failed', { code: 18, message: marker, cause: { password: marker } });
  logFailure('Rejected', marker);
  assert.deepEqual(calls, [['[error] Connection failed code=18'], ['[error] Rejected']]);
});

test('HTTP warnings and errors omit user-controlled request and error fields', (t) => {
  const calls = [];
  for (const level of ['warn', 'error']) {
    t.mock.method(console, level, (...args) => calls.push([level, ...args]));
  }
  const req = { method: 'GET', originalUrl: '/events?token=' + marker, id: marker };
  const res = { status() { return this; }, json() {} };
  for (const status of [400, 500]) {
    errorHandler(Object.assign(new Error(marker), { status, code: marker }), req, res);
  }
  assert.deepEqual(calls, [
    ['warn', '[warn] HTTP request failed status=400'],
    ['error', '[error] HTTP request failed status=500'],
  ]);
});
