import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A dedicated database. `node --test` runs test files in parallel, so sharing a
// database with event.test.js would let one file's cleanup delete the other's
// fixtures mid-run. Set before any config module is imported: dotenv does not
// override variables that are already set, so this wins.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/documentation_reconciliation_audit_test';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { connectDatabase, disconnectDatabase, ensureIndexes } = await import(
  '../src/config/database.js'
);
const { default: Event } = await import('../src/models/Event.js');
const { default: AuditRecord } = await import('../src/models/AuditRecord.js');
const { auditIdFor, getAuditHistory, recordDecisions } = await import(
  '../src/services/auditService.js'
);

let server;
let baseUrl;

// Both models block deleteMany, so cleanup goes through the raw driver
// collections. That the guards force this is itself the point.
async function clearAll() {
  await Event.collection.deleteMany({});
  await AuditRecord.collection.deleteMany({});
}

test.before(async () => {
  await connectDatabase();
  await ensureIndexes();
  await clearAll();

  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await clearAll();
  await new Promise((resolve) => server.close(resolve));
  await disconnectDatabase();
});

async function postEvent(body) {
  const response = await fetch(`${baseUrl}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function getReconciliation(diagramId) {
  const response = await fetch(`${baseUrl}/reconciliation/${diagramId}`);
  return { status: response.status, body: await response.json() };
}

const edit = (eventId, diagramId, timestamp, source, nodes) => ({
  eventId,
  eventType: 'diagram_edit',
  id: diagramId,
  diagram_json: { nodes, edges: [] },
  timestamp,
  source,
});

const explain = (eventId, diagramId, timestamp, text) => ({
  eventId,
  eventType: 'ai_explanation',
  diagram_id: diagramId,
  explanation_text: text,
  timestamp,
  source: 'ai',
});

const deploy = (eventId, diagramId, timestamp, changes) => ({
  eventId,
  eventType: 'system_event',
  event_type: 'deployment',
  related_diagram_id: diagramId,
  timestamp,
  changes,
  source: 'system',
});

function auditFor(history, eventId) {
  const records = history.filter((record) => record.eventId === eventId);
  return records[records.length - 1] ?? null;
}

function changedFields(record) {
  return record.stateChanges.map((change) => change.field);
}

// ---------------------------------------------------------------- 1

test('1. a normal diagram edit is applied and audited', async () => {
  const diagramId = 'audit-normal-edit';
  const { status, body } = await postEvent(
    edit('ane-1', diagramId, '2026-08-16T10:00:00.000Z', 'user', ['A', 'B']),
  );

  assert.equal(status, 201);
  assert.equal(body.reconciliation.decision, 'applied');
  assert.equal(body.reconciliation.reason, 'first_change');
  assert.equal(body.reconciliation.auditRecordsCreated, 1);
  assert.equal(body.reconciliation.currentState.diagramVersion, 1);
  assert.deepEqual(body.reconciliation.currentState.diagram.content, {
    nodes: ['A', 'B'],
    edges: [],
  });
  assert.equal(body.reconciliation.currentState.diagram.authority, 'user');
  assert.equal(body.reconciliation.currentState.explanationStatus, 'none');

  const record = await AuditRecord.collection.findOne({ eventId: 'ane-1' });
  assert.equal(record.decision, 'applied');
  assert.equal(record.diagramId, diagramId);
  assert.deepEqual(record.previousVersion, {
    diagramVersion: 0,
    explanationVersion: 0,
    explanationStatus: 'none',
  });
  assert.deepEqual(record.resultingVersion, {
    diagramVersion: 1,
    explanationVersion: 0,
    explanationStatus: 'none',
  });
});

// ---------------------------------------------------------------- 2

test('2. an AI explanation is applied without touching the diagram', async () => {
  const diagramId = 'audit-ai-explanation';
  await postEvent(edit('aai-1', diagramId, '2026-08-16T10:00:00.000Z', 'user', ['A']));

  const { status, body } = await postEvent(
    explain('aai-2', diagramId, '2026-08-16T10:01:00.000Z', 'A stands alone.'),
  );

  assert.equal(status, 201);
  assert.equal(body.reconciliation.decision, 'applied');
  assert.equal(body.reconciliation.reason, 'explanation_applied');

  const state = body.reconciliation.currentState;
  assert.equal(state.explanation, 'A stands alone.');
  assert.equal(state.explanationVersion, 1);
  assert.equal(state.explanationStatus, 'current');
  assert.equal(state.generatedFromDiagramVersion, 1);
  // The rule that matters: an explanation never redraws the diagram.
  assert.equal(state.diagramVersion, 1);
  assert.deepEqual(state.diagram.content, { nodes: ['A'], edges: [] });

  const { body: view } = await getReconciliation(diagramId);
  const record = auditFor(view.history, 'aai-2');
  assert.deepEqual(changedFields(record), [
    'explanation',
    'explanationVersion',
    'explanationStatus',
    'generatedFromDiagramVersion',
  ]);
  assert.ok(
    !changedFields(record).some((field) => field.startsWith('diagram')),
    'an explanation must not report a diagram change',
  );
});

// ---------------------------------------------------------------- 3

test('3. two conflicting edits at the same timestamp are resolved and audited', async () => {
  const diagramId = 'audit-conflict';
  const sameMoment = '2026-08-16T11:00:00.000Z';

  const first = await postEvent(edit('acf-a', diagramId, sameMoment, 'user', ['FIRST']));
  assert.equal(first.body.reconciliation.decision, 'applied');

  const second = await postEvent(edit('acf-b', diagramId, sameMoment, 'user', ['SECOND']));
  assert.equal(second.status, 201);
  assert.equal(second.body.reconciliation.decision, 'applied');
  assert.equal(second.body.reconciliation.reason, 'event_id_order_applied');

  const conflict = second.body.reconciliation.conflicts.find(
    (c) => c.type === 'conflicting_edit',
  );
  assert.ok(conflict, 'a same-timestamp edit must be reported as a conflict');
  assert.equal(conflict.concurrent, true);
  assert.equal(conflict.winnerEventId, 'acf-b');
  assert.equal(conflict.loserEventId, 'acf-a');

  // eventId ascending breaks the tie, so acf-b holds the diagram.
  assert.deepEqual(second.body.reconciliation.currentState.diagram.content.nodes, ['SECOND']);

  const { body: view } = await getReconciliation(diagramId);
  const record = auditFor(view.history, 'acf-b');
  assert.equal(record.reason, 'event_id_order_applied');
  assert.equal(record.conflicts.filter((c) => c.type === 'conflicting_edit').length, 1);
});

// ---------------------------------------------------------------- 4

test('4. a system event overrides an AI edit, and an AI edit cannot override a system event', async () => {
  const diagramId = 'audit-system-override';

  await postEvent(edit('aso-1', diagramId, '2026-08-16T12:00:00.000Z', 'ai', ['AI-GUESS']));

  const override = await postEvent(
    deploy('aso-2', diagramId, '2026-08-16T12:01:00.000Z', { deployment: 'v2' }),
  );
  assert.equal(override.body.reconciliation.decision, 'applied');
  assert.equal(override.body.reconciliation.reason, 'higher_authority_applied');
  assert.equal(override.body.reconciliation.currentState.diagram.authority, 'system');
  assert.equal(override.body.reconciliation.currentState.diagramVersion, 2);

  // The reverse direction: a lower authority arriving later is refused.
  const rejected = await postEvent(
    edit('aso-3', diagramId, '2026-08-16T12:02:00.000Z', 'ai', ['AI-OVERWRITE']),
  );
  assert.equal(rejected.status, 201, 'the event is still stored — only the change is refused');
  assert.equal(rejected.body.reconciliation.decision, 'rejected');
  assert.equal(rejected.body.reconciliation.reason, 'lower_authority_rejected');
  assert.deepEqual(rejected.body.reconciliation.stateChanges, [], 'a rejected event moves nothing');
  assert.equal(rejected.body.reconciliation.currentState.diagram.authority, 'system');
  assert.equal(rejected.body.reconciliation.currentState.diagramVersion, 2);

  const { body: view } = await getReconciliation(diagramId);
  const record = auditFor(view.history, 'aso-3');
  assert.equal(record.decision, 'rejected');
  assert.deepEqual(record.previousVersion, record.resultingVersion, 'nothing moved');
  const conflict = record.conflicts.find((c) => c.type === 'conflicting_edit');
  assert.equal(conflict.applied, false);
  assert.equal(conflict.currentAuthority, 'system');
  assert.equal(conflict.incomingAuthority, 'ai');
});

// ---------------------------------------------------------------- 5

test('5. a diagram change strands the AI explanation and the audit says so', async () => {
  const diagramId = 'audit-stale';

  await postEvent(edit('ast-1', diagramId, '2026-08-16T13:00:00.000Z', 'user', ['A']));
  await postEvent(explain('ast-2', diagramId, '2026-08-16T13:01:00.000Z', 'Describes v1.'));

  const stranding = await postEvent(
    edit('ast-3', diagramId, '2026-08-16T13:02:00.000Z', 'user', ['A', 'B']),
  );

  assert.equal(stranding.body.reconciliation.currentState.explanationStatus, 'stale');
  assert.equal(stranding.body.reconciliation.currentState.generatedFromDiagramVersion, 1);
  assert.equal(stranding.body.reconciliation.currentState.diagramVersion, 2);
  // The text is kept: it is stale, not deleted.
  assert.equal(stranding.body.reconciliation.currentState.explanation, 'Describes v1.');

  const stale = stranding.body.reconciliation.conflicts.find(
    (c) => c.type === 'stale_explanation',
  );
  assert.ok(stale, 'the diagram change must report the explanation as stale');
  assert.equal(stale.generatedFromDiagramVersion, 1);
  assert.equal(stale.newDiagramVersion, 2);

  const { body: view } = await getReconciliation(diagramId);
  const record = auditFor(view.history, 'ast-3');
  assert.equal(record.previousVersion.explanationStatus, 'current');
  assert.equal(record.resultingVersion.explanationStatus, 'stale');
  assert.ok(
    changedFields(record).includes('explanationStatus'),
    'the audit must record the status transition',
  );
});

test('5b. a system deployment also strands an explanation', async () => {
  const diagramId = 'audit-stale-system';

  await postEvent(edit('ass-1', diagramId, '2026-08-16T14:00:00.000Z', 'user', ['A']));
  await postEvent(explain('ass-2', diagramId, '2026-08-16T14:01:00.000Z', 'Describes v1.'));
  const { body } = await postEvent(
    deploy('ass-3', diagramId, '2026-08-16T14:02:00.000Z', { deployment: 'v3' }),
  );

  assert.equal(body.reconciliation.currentState.explanationStatus, 'stale');
  assert.ok(
    body.reconciliation.conflicts.some((c) => c.type === 'stale_explanation'),
    'a deployment changes what the diagram should say, so the explanation is stale',
  );
});

// ---------------------------------------------------------------- 6

test('6. every processed event produces exactly one audit record', async () => {
  const diagramId = 'audit-creation';
  const submissions = [
    edit('acr-1', diagramId, '2026-08-16T15:00:00.000Z', 'user', ['A']),
    explain('acr-2', diagramId, '2026-08-16T15:01:00.000Z', 'Describes A.'),
    deploy('acr-3', diagramId, '2026-08-16T15:02:00.000Z', { deployment: 'v2' }),
    edit('acr-4', diagramId, '2026-08-16T15:03:00.000Z', 'ai', ['AI']),
  ];

  for (const submission of submissions) {
    const { status } = await postEvent(submission);
    assert.equal(status, 201);
  }

  const records = await AuditRecord.collection.find({ diagramId }).toArray();
  assert.equal(records.length, 4, 'one record per event, no more and no fewer');

  for (const record of records) {
    assert.equal(record.auditId, `aud-${record.eventId}`);
    assert.equal(record.revision, 1);
    assert.equal(record.schemaVersion, 1);
    assert.ok(record.recordedAt instanceof Date);
    assert.ok(record.timestamp instanceof Date);
    assert.ok(['applied', 'rejected', 'ignored'].includes(record.decision));
    assert.ok(typeof record.reason === 'string' && record.reason.length > 0);
    assert.ok(Array.isArray(record.conflicts));
    assert.ok(Array.isArray(record.stateChanges));
    assert.ok(record.previousVersion && record.resultingVersion);
  }

  // The AI edit lost to the deployment that preceded it.
  const aiRecord = records.find((r) => r.eventId === 'acr-4');
  assert.equal(aiRecord.decision, 'rejected');
  assert.equal(aiRecord.reason, 'lower_authority_rejected');
});

test('6b. an audit record is never modified after it is written', async () => {
  const diagramId = 'audit-immutable';
  await postEvent(edit('aim-1', diagramId, '2026-08-16T16:00:00.000Z', 'user', ['A']));

  const before = await AuditRecord.collection.findOne({ eventId: 'aim-1' });
  assert.ok(before);

  for (const attempt of [
    () => AuditRecord.updateOne({ eventId: 'aim-1' }, { $set: { decision: 'ignored' } }),
    () => AuditRecord.findOneAndUpdate({ eventId: 'aim-1' }, { $set: { reason: 'tampered' } }),
    () => AuditRecord.updateMany({}, { $set: { decision: 'ignored' } }),
    () => AuditRecord.deleteOne({ eventId: 'aim-1' }),
    () => AuditRecord.deleteMany({}),
    () => AuditRecord.findOneAndDelete({ eventId: 'aim-1' }),
  ]) {
    await assert.rejects(attempt, (err) => err.code === 'AUDIT_IMMUTABLE');
  }

  const after = await AuditRecord.collection.findOne({ eventId: 'aim-1' });
  assert.deepEqual(after, before, 'the record must be byte-identical afterwards');
});

test('6c. re-reconciling the same history creates no extra records', async () => {
  const diagramId = 'audit-idempotent';
  await postEvent(edit('aid-1', diagramId, '2026-08-16T17:00:00.000Z', 'user', ['A']));

  const { reconcileAndAudit } = await import('../src/services/reconciliationService.js');

  const firstReplay = await reconcileAndAudit(diagramId);
  assert.equal(firstReplay.created, 0, 'the POST already recorded it');
  assert.equal(firstReplay.skipped, 1);

  const secondReplay = await reconcileAndAudit(diagramId);
  assert.equal(secondReplay.created, 0);

  assert.equal(await AuditRecord.collection.countDocuments({ diagramId }), 1);
});

test('6d. events ingested without the API are backfilled on the next reconciliation', async () => {
  const diagramId = 'audit-backfill';
  const { ingestEvent } = await import('../src/services/eventService.js');

  // Straight into the store, bypassing the route, so no audit record exists —
  // which is the state of any event stored before this phase existed.
  await ingestEvent(edit('abf-1', diagramId, '2026-08-16T18:00:00.000Z', 'user', ['A']));
  await ingestEvent(explain('abf-2', diagramId, '2026-08-16T18:01:00.000Z', 'Describes A.'));
  assert.equal(await AuditRecord.collection.countDocuments({ diagramId }), 0);

  // A later POST replays the whole history, so the untracked events get records.
  const { body } = await postEvent(
    edit('abf-3', diagramId, '2026-08-16T18:02:00.000Z', 'user', ['A', 'B']),
  );
  assert.equal(body.reconciliation.auditRecordsCreated, 3);

  const { body: view } = await getReconciliation(diagramId);
  assert.deepEqual(
    view.history.map((r) => r.eventId),
    ['abf-1', 'abf-2', 'abf-3'],
  );
});

test('6e. a late arrival that changes an earlier decision appends a revision', async () => {
  const diagramId = 'audit-revision';
  const sameMoment = '2026-08-16T19:00:00.000Z';

  // 'arv-b' arrives alone, so it is recorded as the first change.
  const first = await postEvent(edit('arv-b', diagramId, sameMoment, 'user', ['B']));
  assert.equal(first.body.reconciliation.reason, 'first_change');

  // 'arv-a' sorts ahead of it on eventId, so the engine now resolves arv-b
  // differently than it did a moment ago.
  const second = await postEvent(edit('arv-a', diagramId, sameMoment, 'user', ['A']));
  assert.equal(second.body.reconciliation.auditRecordsRevised, 1);

  const records = await AuditRecord.collection
    .find({ eventId: 'arv-b' })
    .sort({ revision: 1 })
    .toArray();

  assert.equal(records.length, 2, 'the changed decision is appended, not rewritten');
  assert.equal(records[0].revision, 1);
  assert.equal(records[0].reason, 'first_change');
  assert.equal(records[0].auditId, 'aud-arv-b');
  assert.equal(records[1].revision, 2);
  assert.equal(records[1].reason, 'event_id_order_applied');
  assert.equal(records[1].auditId, 'aud-arv-b-r2');
});

test('6f. an out-of-order arrival is recorded as a late event', async () => {
  const diagramId = 'audit-late';

  await postEvent(edit('alt-2', diagramId, '2026-08-16T20:05:00.000Z', 'user', ['SECOND']));
  const late = await postEvent(
    edit('alt-1', diagramId, '2026-08-16T20:00:00.000Z', 'user', ['FIRST']),
  );

  assert.ok(
    late.body.reconciliation.conflicts.some((c) => c.type === 'late_event'),
    'an event arriving after a later-stamped one must be flagged',
  );
  // Ordering still wins: the chronologically last edit holds the diagram.
  assert.deepEqual(late.body.reconciliation.currentState.diagram.content.nodes, ['SECOND']);

  const { body: view } = await getReconciliation(diagramId);

  assert.deepEqual(
    view.history.map((r) => `${r.eventId}#${r.revision}`),
    ['alt-1#1', 'alt-2#1', 'alt-2#2'],
    'history is ordered by event timestamp, not by arrival, and revisions stay in sequence',
  );

  // Inserting an earlier event moved alt-2 from being the first change to being
  // the later of two, so its resolution changed and the trail appended it.
  assert.equal(late.body.reconciliation.auditRecordsRevised, 1);
  const [, original, revised] = view.history;
  assert.equal(original.reason, 'first_change');
  assert.equal(original.resultingVersion.diagramVersion, 1);
  assert.equal(revised.reason, 'latest_timestamp_applied');
  assert.equal(revised.resultingVersion.diagramVersion, 2);
});

test('6g. past the ninth revision, a decision still compares against the newest record', async () => {
  const diagramId = 'audit-revision-depth';
  const eventId = 'rvd-1';
  const timestamp = new Date('2026-08-16T22:00:00.000Z');

  // Ten revisions of one event, seeded through the raw driver. Reaching this depth
  // through the API would take ten separate re-resolutions, and what is under test
  // is only which existing record the eleventh comparison is made against.
  const seeded = [];
  for (let revision = 1; revision <= 10; revision += 1) {
    seeded.push({
      auditId: auditIdFor(eventId, revision),
      eventId,
      diagramId,
      timestamp,
      decision: 'applied',
      reason: `reason_v${revision}`,
      conflicts: [],
      previousVersion: {
        diagramVersion: revision - 1,
        explanationVersion: 0,
        explanationStatus: 'none',
      },
      resultingVersion: {
        diagramVersion: revision,
        explanationVersion: 0,
        explanationStatus: 'none',
      },
      stateChanges: [{ field: 'diagramVersion', from: revision - 1, to: revision }],
      revision,
      recordedAt: timestamp,
      schemaVersion: 1,
    });
  }
  await AuditRecord.collection.insertMany(seeded);

  // Identical to revision 10, the newest record, so it is already recorded.
  // Picking "newest" by sort order instead of by revision number lands on r9 here
  // — "aud-rvd-1-r10" sorts before "aud-rvd-1-r2" — which finds a difference that
  // is not there and appends a revision on this and every later reconcile.
  const unchanged = {
    eventId,
    diagramId,
    timestamp: timestamp.toISOString(),
    decision: 'applied',
    reason: 'reason_v10',
    conflicts: [],
    previousVersion: { diagramVersion: 9, explanationVersion: 0, explanationStatus: 'none' },
    resultingVersion: { diagramVersion: 10, explanationVersion: 0, explanationStatus: 'none' },
    stateChanges: [{ field: 'diagramVersion', from: 9, to: 10 }],
  };

  assert.deepEqual(await recordDecisions(diagramId, [unchanged]), {
    created: 0,
    skipped: 1,
    revised: 0,
  });
  assert.deepEqual(
    await recordDecisions(diagramId, [unchanged]),
    { created: 0, skipped: 1, revised: 0 },
    'and it stays stable however many times the history is replayed',
  );
  assert.equal(await AuditRecord.collection.countDocuments({ eventId }), 10);

  // A genuinely changed decision still appends, and lands at revision 11.
  assert.deepEqual(await recordDecisions(diagramId, [{ ...unchanged, reason: 'reason_v11' }]), {
    created: 1,
    skipped: 0,
    revised: 1,
  });

  const history = await getAuditHistory(diagramId);
  assert.deepEqual(
    history.map((record) => record.revision),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    'history reads in numeric revision order, not lexicographic auditId order',
  );
  assert.equal(history[10].auditId, auditIdFor(eventId, 11));
  assert.equal(history[10].reason, 'reason_v11');
});

// ---------------------------------------------------------------- 7

test('7. GET /reconciliation/:diagramId returns the state and the ordered history', async () => {
  const diagramId = 'audit-view';
  await postEvent(edit('avw-1', diagramId, '2026-08-16T21:00:00.000Z', 'user', ['A']));
  await postEvent(explain('avw-2', diagramId, '2026-08-16T21:01:00.000Z', 'Describes A.'));
  await postEvent(deploy('avw-3', diagramId, '2026-08-16T21:02:00.000Z', { deployment: 'v2' }));

  const { status, body } = await getReconciliation(diagramId);

  assert.equal(status, 200);
  assert.equal(body.success, true);
  assert.equal(body.diagramId, diagramId);

  assert.deepEqual(Object.keys(body.currentState).sort(), [
    'diagram',
    'diagramId',
    'diagramVersion',
    'explanation',
    'explanationStatus',
    'explanationVersion',
    'generatedFromDiagramVersion',
    'lastProcessedEvent',
  ]);
  assert.equal(body.currentState.diagramVersion, 2);
  assert.equal(body.currentState.diagram.authority, 'system');
  assert.equal(body.currentState.explanationStatus, 'stale');
  assert.equal(body.currentState.lastProcessedEvent.eventId, 'avw-3');

  assert.equal(body.history.length, 3);
  assert.deepEqual(
    body.history.map((r) => r.eventId),
    ['avw-1', 'avw-2', 'avw-3'],
  );

  const timestamps = body.history.map((r) => Date.parse(r.timestamp));
  assert.deepEqual(timestamps, [...timestamps].sort((a, b) => a - b), 'history must be timestamp ASC');

  // No Mongo internals leak through.
  for (const record of body.history) {
    assert.equal(record._id, undefined);
    assert.equal(record.schemaVersion, undefined);
  }
});

test('7b. history ties on timestamp are ordered deterministically', async () => {
  const diagramId = 'audit-view-ties';
  const sameMoment = '2026-08-16T22:00:00.000Z';

  await postEvent(edit('avt-3', diagramId, sameMoment, 'user', ['C']));
  await postEvent(edit('avt-1', diagramId, sameMoment, 'user', ['A']));
  await postEvent(edit('avt-2', diagramId, sameMoment, 'user', ['B']));

  const { body } = await getReconciliation(diagramId);
  const firstRevisions = body.history.filter((r) => r.revision === 1);

  assert.deepEqual(
    firstRevisions.map((r) => r.eventId),
    ['avt-1', 'avt-2', 'avt-3'],
    'equal timestamps fall back to eventId ascending',
  );
});

test('7c. an unknown diagram returns an empty state rather than an error', async () => {
  const { status, body } = await getReconciliation('no-such-diagram');

  assert.equal(status, 200);
  assert.equal(body.diagramId, 'no-such-diagram');
  assert.equal(body.currentState.diagramVersion, 0);
  assert.equal(body.currentState.diagram, null);
  assert.equal(body.currentState.explanationStatus, 'none');
  assert.deepEqual(body.history, []);
});

test('7d. GET /reconciliation writes nothing', async () => {
  const diagramId = 'audit-readonly';
  await postEvent(edit('aro-1', diagramId, '2026-08-16T23:00:00.000Z', 'user', ['A']));

  const before = await AuditRecord.collection.countDocuments({});
  await getReconciliation(diagramId);
  await getReconciliation(diagramId);
  const after = await AuditRecord.collection.countDocuments({});

  assert.equal(after, before, 'a read must not create audit records');
});

test('7e. the endpoint is also served under the versioned prefix', async () => {
  const diagramId = 'audit-versioned';
  await postEvent(edit('avr-1', diagramId, '2026-08-17T00:00:00.000Z', 'user', ['A']));

  const response = await fetch(`${baseUrl}/api/v1/reconciliation/${diagramId}`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.currentState.diagramVersion, 1);
});

test('7f. reconciliation exposes no write methods', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const response = await fetch(`${baseUrl}/reconciliation/audit-view`, { method });
    assert.equal(response.status, 404, `${method} /reconciliation/:id must not be routed`);
  }
});

// ---------------------------------------------------------------- 8

test('8. a duplicate event creates no second audit record', async () => {
  const diagramId = 'audit-duplicate';
  const submission = edit('adp-1', diagramId, '2026-08-17T01:00:00.000Z', 'user', ['A']);

  const first = await postEvent(submission);
  assert.equal(first.status, 201);
  assert.equal(first.body.reconciliation.auditRecordsCreated, 1);

  const second = await postEvent(submission);
  assert.equal(second.status, 200);
  // The duplicate response shape is unchanged by reconciliation: nothing was
  // appended, so nothing was decided.
  assert.deepEqual(second.body, {
    success: true,
    duplicate: true,
    message: 'Event already exists',
    eventId: 'adp-1',
  });

  assert.equal(await Event.collection.countDocuments({ eventId: 'adp-1' }), 1);
  assert.equal(await AuditRecord.collection.countDocuments({ eventId: 'adp-1' }), 1);

  const { body: view } = await getReconciliation(diagramId);
  assert.equal(view.history.length, 1);
  assert.equal(view.currentState.diagramVersion, 1);
});

test('8b. concurrent submissions of the same event audit it once', async () => {
  const diagramId = 'audit-race';
  const submission = edit('arc-1', diagramId, '2026-08-17T02:00:00.000Z', 'user', ['A']);

  const results = await Promise.all([
    postEvent(submission),
    postEvent(submission),
    postEvent(submission),
  ]);

  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 200).length, 2);
  assert.equal(await AuditRecord.collection.countDocuments({ eventId: 'arc-1' }), 1);
});

// ---------------------------------------------------------------- indexes

test('the audit collection declares exactly the indexes it needs', async () => {
  const indexes = await AuditRecord.collection.indexes();
  const byKey = new Map(indexes.map((i) => [JSON.stringify(i.key), i]));

  const unique = byKey.get(JSON.stringify({ auditId: 1 }));
  assert.ok(unique, 'auditId index missing');
  assert.equal(unique.unique, true, 'auditId must be unique for idempotent recording');

  assert.ok(
    byKey.get(JSON.stringify({ diagramId: 1, timestamp: 1, auditId: 1 })),
    'the history-ordering index is missing',
  );

  // _id plus the two declared indexes, and nothing surplus.
  assert.equal(indexes.length, 3, `unexpected index count: ${indexes.map((i) => i.name).join(', ')}`);
});
