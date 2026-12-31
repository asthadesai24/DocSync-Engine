// Run once with mongosh inside a fresh, isolated mongod --auth container.
// The first write relies on the localhost exception. Never supply an authenticated shell.
const admin = db.getSiblingDB('admin');
const app = db.getSiblingDB('documentation_reconciliation');
const role = 'docsyncAppendOnly';
let step = 'preflight';

try {
  const input = require('fs').readFileSync(0, 'utf8').trim().split(' ');
  if (input.length !== 2 || input[0] === input[1] ||
      !input.every(value => /^[A-Za-z0-9_-]{43}$/.test(value))) {
    throw new Error();
  }
  const [adminPassword, appPassword] = input;
  const status = admin.runCommand({ connectionStatus: 1 });
  if (status.authInfo.authenticatedUsers.length !== 0) throw new Error();

  // Fail closed if access control is disabled or the connection is unusable.
  let denied = false;
  try {
    app.events.findOne({}, { _id: 1 });
  } catch (error) {
    if (error.code !== 13) throw error;
    denied = true;
  }
  if (!denied) throw new Error();

  step = 'first administrator (requires a fresh instance)';
  if (admin.createUser({
    user: 'docsync_admin',
    pwd: adminPassword,
    roles: [{ role: 'userAdminAnyDatabase', db: 'admin' }],
    mechanisms: ['SCRAM-SHA-256'],
  }).ok !== 1) throw new Error();

  step = 'administrator authentication';
  admin.auth('docsync_admin', adminPassword);
  if (app.getRole(role) || app.getUser('docsync_app')) throw new Error();

  step = 'application role';
  const privileges = ['events', 'audit_records'].map(collection => ({
    resource: { db: app.getName(), collection },
    actions: ['find', 'insert', 'createCollection', 'createIndex', 'listIndexes'],
  }));
  if (app.createRole({ role, privileges, roles: [] }).ok !== 1) throw new Error();

  step = 'application user';
  if (app.createUser({
    user: 'docsync_app',
    pwd: appPassword,
    roles: [{ role, db: app.getName() }],
    mechanisms: ['SCRAM-SHA-256'],
  }).ok !== 1) throw new Error();

  print('PASS: created the administrator, append-only role and application user.');
} catch (error) {
  // Do not emit command objects or credentials on failure.
  print('STOP: ' + step + ' failed (code ' + (error.code ?? 'check') + ').');
  quit(1);
}
