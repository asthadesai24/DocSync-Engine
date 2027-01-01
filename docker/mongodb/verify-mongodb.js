// Read-only mongosh checks. Use separate connections so admin privileges cannot
// influence the application or anonymous authorization checks.
const database = 'documentation_reconciliation';
const collections = ['events', 'audit_records'];
const actions = ['createCollection', 'createIndex', 'find', 'insert', 'listIndexes'];
let step = 'credential input';

function requireDenied(target, collection) {
  try {
    target.getCollection(collection).findOne({}, { _id: 1 });
  } catch (error) {
    if (error.code === 13) return;
    throw error;
  }
  throw new Error();
}

function authenticate(source, user, password, role) {
  const connection = new Mongo('mongodb://127.0.0.1:27017/?directConnection=true');
  const target = connection.getDB(source);
  target.auth(user, password);
  const info = target.runCommand({ connectionStatus: 1, showPrivileges: true }).authInfo;
  const users = info.authenticatedUsers;
  const roles = info.authenticatedUserRoles;
  if (users.length !== 1 || users[0].user !== user || users[0].db !== source ||
      roles.length !== 1 || roles[0].role !== role || roles[0].db !== source) {
    throw new Error();
  }
  return { target, privileges: info.authenticatedUserPrivileges };
}

try {
  const input = require('fs').readFileSync(0, 'utf8').trim().split(' ');
  if (input.length !== 2 || input[0] === input[1] ||
      !input.every(value => /^[A-Za-z0-9_-]{43}$/.test(value))) {
    throw new Error();
  }

  step = 'anonymous access';
  requireDenied(db.getSiblingDB(database), 'events');
  print('PASS: anonymous read denied (13).');

  step = 'administrator authentication';
  authenticate('admin', 'docsync_admin', input[0], 'userAdminAnyDatabase');
  print('PASS: administrator identity and role.');

  step = 'application authentication';
  const { target, privileges } = authenticate(database, 'docsync_app', input[1], 'docsyncAppendOnly');
  step = 'exact application privileges';
  if (privileges.length !== collections.length || !collections.every(collection =>
    privileges.some(p => p.resource.db === database && p.resource.collection === collection &&
      p.actions.slice().sort().join() === actions.join())
  )) throw new Error();

  step = 'authorized collection reads';
  for (const collection of collections) target.getCollection(collection).findOne({}, { _id: 1 });
  print('PASS: application identity, role, exact permissions and both reads.');

  step = 'forbidden collection and database reads';
  requireDenied(target, 'unrelated');
  requireDenied(target.getSiblingDB('docsync_i1_verification'), 'persistence_probe');
  requireDenied(target.getSiblingDB('admin'), 'system.users');
  print('PASS: unrelated collection, cross-database and administrative reads denied (13).');
} catch (error) {
  print('FAIL: ' + step + ' (code ' + (error.code ?? 'check') + ').');
  quit(1);
}
