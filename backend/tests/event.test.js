import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Point at an isolated test database BEFORE any config module is imported.
// dotenv does not override variables that are already set, so this wins.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/documentation_reconciliation_test';
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { connectDatabase, disconnectDatabase, ensureIndexes } = await import(
  '../src/config/database.js'
);
const { default: Event } = await import('../src/models/Event.js');
const { default: AuditRecord } = await import('../src/models/AuditRecord.js');

let server;
let baseUrl;

// The models block deleteMany, so test cleanup goes through the raw driver
// collections. That the guard forces this is itself the point. Audit records are
// cleared too: posting an event now reconciles and audits it, so this database
// accumulates them as a side effect.
async function clearEvents() {
  await Event.collection.deleteMany({});
  await AuditRecord.collection.deleteMany({});
}

test.before(async () => {
  await connectDatabase();
  await ensureIndexes();
  await clearEvents();

  server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await clearEvents();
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

const diagramEdit = {
  eventId: 'test-diagram-edit-1',
  eventType: 'diagram_edit',
  id: 'diagram-test-1',
  diagram_json: { nodes: ['A', 'B'], edges: [['A', 'B']] },
  timestamp: '2026-08-16T10:00:00.000Z',
  source: 'user',
};

const aiExplanation = {
  eventId: 'test-ai-explanation-1',
  eventType: 'ai_explanation',
  diagram_id: 'diagram-test-1',
  explanation_text: 'A connects to B.',
  timestamp: '2026-08-16T10:01:00.000Z',
  source: 'ai',
};

const systemEvent = {
  eventId: 'test-system-event-1',
  eventType: 'system_event',
  event_type: 'deployment',
  related_diagram_id: 'diagram-test-1',
  timestamp: '2026-08-16T10:02:00.000Z',
  changes: { deployment: 'v2' },
  source: 'system',
};

// ---------------------------------------------------------------- 1, 2, 3

test('1. a valid diagram_edit is stored and returns 201', async () => {
  const { status, body } = await postEvent(diagramEdit);

  assert.equal(status, 201);
  assert.equal(body.success, true);
  assert.equal(body.duplicate, false);
  assert.deepEqual(body.event, {
    eventId: 'test-diagram-edit-1',
    eventType: 'diagram_edit',
    diagramId: 'diagram-test-1',
    timestamp: '2026-08-16T10:00:00.000Z',
    source: 'user',
  });

  // No Mongo internals in the response.
  assert.equal(body.event._id, undefined);
  assert.equal(body.event.payload, undefined);
});

test('2. a valid ai_explanation is stored and returns 201', async () => {
  const { status, body } = await postEvent(aiExplanation);

  assert.equal(status, 201);
  assert.equal(body.duplicate, false);
  assert.equal(body.event.eventType, 'ai_explanation');
  // diagram_id is normalized into diagramId
  assert.equal(body.event.diagramId, 'diagram-test-1');
  assert.equal(body.event.source, 'ai');
});

test('3. a valid system_event is stored and returns 201', async () => {
  const { status, body } = await postEvent(systemEvent);

  assert.equal(status, 201);
  assert.equal(body.event.eventType, 'system_event');
  // related_diagram_id is normalized into diagramId
  assert.equal(body.event.diagramId, 'diagram-test-1');
  assert.equal(body.event.source, 'system');
});

test('3b. a system_event without source defaults to "system"', async () => {
  const { status, body } = await postEvent({
    ...systemEvent,
    eventId: 'test-system-event-nosource',
    source: undefined,
  });

  assert.equal(status, 201);
  assert.equal(body.event.source, 'system');
});

// ---------------------------------------------------------------- 4 to 8

test('4. an unknown eventType is rejected with 400', async () => {
  const { status, body } = await postEvent({ ...diagramEdit, eventId: 'bad-type', eventType: 'nonsense' });

  assert.equal(status, 400);
  assert.equal(body.success, false);
  assert.equal(body.error.message, 'Invalid event');
  assert.ok(
    body.error.details.some((d) => d.includes('eventType must be one of')),
    `unexpected details: ${JSON.stringify(body.error.details)}`,
  );
});

test('5. a source not allowed for the event type is rejected with 400', async () => {
  // ai_explanation may only come from "ai"
  const { status, body } = await postEvent({ ...aiExplanation, eventId: 'bad-source', source: 'user' });

  assert.equal(status, 400);
  assert.ok(body.error.details.some((d) => d.includes('source must be "ai"')));
});

test('5b. an unknown source value is rejected with 400', async () => {
  const { status, body } = await postEvent({ ...diagramEdit, eventId: 'bad-source-2', source: 'robot' });

  assert.equal(status, 400);
  assert.ok(body.error.details.some((d) => d.includes('source must be')));
});

test('6. a missing eventId is rejected with 400', async () => {
  const { eventId, ...withoutId } = diagramEdit;
  const { status, body } = await postEvent(withoutId);

  assert.equal(status, 400);
  assert.deepEqual(body.error.details, ['eventId is required']);
});

test('7. a missing timestamp is rejected with 400', async () => {
  const { timestamp, ...withoutTimestamp } = diagramEdit;
  const { status, body } = await postEvent({ ...withoutTimestamp, eventId: 'no-timestamp' });

  assert.equal(status, 400);
  assert.deepEqual(body.error.details, ['timestamp is required']);
});

test('8. a malformed timestamp is rejected with 400', async () => {
  const { status, body } = await postEvent({
    ...diagramEdit,
    eventId: 'bad-timestamp',
    timestamp: '16-08-2026',
  });

  assert.equal(status, 400);
  assert.ok(body.error.details.some((d) => d.includes('ISO 8601')));
});

test('8b. an ISO-shaped but impossible date is rejected with 400', async () => {
  const { status, body } = await postEvent({
    ...diagramEdit,
    eventId: 'impossible-date',
    timestamp: '2026-13-45T10:00:00.000Z',
  });

  assert.equal(status, 400);
  assert.ok(body.error.details.some((d) => d.includes('not a valid date')));
});

test('8c. type-specific required fields are enforced', async () => {
  const { diagram_json, ...withoutJson } = diagramEdit;
  const { status, body } = await postEvent({ ...withoutJson, eventId: 'no-diagram-json' });

  assert.equal(status, 400);
  assert.ok(body.error.details.some((d) => d.includes('diagram_json is required')));
});

test('8d. every problem is reported at once, not one at a time', async () => {
  const { status, body } = await postEvent({ eventType: 'diagram_edit' });

  assert.equal(status, 400);
  assert.ok(body.error.details.length >= 3, `expected several details, got ${JSON.stringify(body.error.details)}`);
});

// ---------------------------------------------------------------- 9

test('9. a duplicate eventId returns 200 and inserts nothing', async () => {
  const event = { ...diagramEdit, eventId: 'test-duplicate-1' };

  const first = await postEvent(event);
  assert.equal(first.status, 201);
  assert.equal(first.body.duplicate, false);

  const second = await postEvent(event);
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, {
    success: true,
    duplicate: true,
    message: 'Event already exists',
    eventId: 'test-duplicate-1',
  });

  const stored = await Event.collection.countDocuments({ eventId: 'test-duplicate-1' });
  assert.equal(stored, 1, 'a duplicate submission must not create a second document');
});

test('9b. a duplicate id with a different body still does not overwrite', async () => {
  const original = { ...diagramEdit, eventId: 'test-no-overwrite', source: 'user' };
  await postEvent(original);

  const tampered = { ...original, source: 'ai', diagram_json: { nodes: ['HACKED'], edges: [] } };
  const { status } = await postEvent(tampered);
  assert.equal(status, 200);

  const doc = await Event.collection.findOne({ eventId: 'test-no-overwrite' });
  assert.equal(doc.source, 'user', 'stored source must not change');
  assert.deepEqual(doc.payload.diagram_json, original.diagram_json);
});

test('9c. concurrent submissions of the same id insert exactly one document', async () => {
  const event = { ...diagramEdit, eventId: 'test-race-1' };

  const results = await Promise.all([postEvent(event), postEvent(event), postEvent(event)]);
  const created = results.filter((r) => r.status === 201);
  const duplicates = results.filter((r) => r.status === 200);

  assert.equal(created.length, 1, 'exactly one request should create the event');
  assert.equal(duplicates.length, 2);
  assert.equal(await Event.collection.countDocuments({ eventId: 'test-race-1' }), 1);
});

// ---------------------------------------------------------------- 10

test('10. a stored event is never modified after insertion', async () => {
  const submission = {
    eventId: 'test-immutable-1',
    eventType: 'diagram_edit',
    id: 'diagram-immutable',
    diagram_json: { nodes: ['X'], edges: [] },
    timestamp: '2026-08-16T11:00:00.000Z',
    source: 'user',
  };

  await postEvent(submission);
  const before = await Event.collection.findOne({ eventId: 'test-immutable-1' });

  // The original submission is preserved verbatim.
  assert.deepEqual(before.payload, submission);
  assert.equal(before.schemaVersion, 1);
  assert.ok(before.ingestedAt instanceof Date);

  // Every mutating model operation is refused.
  for (const attempt of [
    () => Event.updateOne({ eventId: 'test-immutable-1' }, { $set: { source: 'ai' } }),
    () => Event.findOneAndUpdate({ eventId: 'test-immutable-1' }, { $set: { source: 'ai' } }),
    () => Event.updateMany({}, { $set: { source: 'ai' } }),
    () => Event.deleteOne({ eventId: 'test-immutable-1' }),
    () => Event.deleteMany({}),
    () => Event.findOneAndDelete({ eventId: 'test-immutable-1' }),
  ]) {
    await assert.rejects(attempt, (err) => err.code === 'EVENT_IMMUTABLE');
  }

  const after = await Event.collection.findOne({ eventId: 'test-immutable-1' });
  assert.deepEqual(after, before, 'the document must be byte-identical afterwards');
});

test('10b. no update or delete endpoint is exposed', async () => {
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const response = await fetch(`${baseUrl}/events/test-immutable-1`, { method });
    assert.equal(response.status, 404, `${method} /events/:id must not be routed`);
  }
});

// ---------------------------------------------------------------- history + indexes

test('GET /events/:diagramId returns history ordered by timestamp then eventId', async () => {
  const diagramId = 'diagram-ordering';
  const submissions = [
    { eventId: 'ord-3', timestamp: '2026-08-16T12:00:02.000Z' },
    { eventId: 'ord-1', timestamp: '2026-08-16T12:00:00.000Z' },
    { eventId: 'ord-2b', timestamp: '2026-08-16T12:00:01.000Z' },
    { eventId: 'ord-2a', timestamp: '2026-08-16T12:00:01.000Z' },
  ];

  for (const { eventId, timestamp } of submissions) {
    const { status } = await postEvent({ ...diagramEdit, eventId, id: diagramId, timestamp });
    assert.equal(status, 201);
  }

  const response = await fetch(`${baseUrl}/events/${diagramId}`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.count, 4);
  assert.deepEqual(
    body.events.map((e) => e.eventId),
    ['ord-1', 'ord-2a', 'ord-2b', 'ord-3'],
    'ties on timestamp must break on eventId ascending',
  );
});

test('GET /events/:diagramId returns an empty list for an unknown diagram', async () => {
  const response = await fetch(`${baseUrl}/events/no-such-diagram`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.count, 0);
  assert.deepEqual(body.events, []);
});

test('the declared indexes exist in MongoDB', async () => {
  const indexes = await Event.collection.indexes();
  const byKey = new Map(indexes.map((i) => [JSON.stringify(i.key), i]));

  const unique = byKey.get(JSON.stringify({ eventId: 1 }));
  assert.ok(unique, 'eventId index missing');
  assert.equal(unique.unique, true, 'eventId index must be unique');

  assert.ok(
    byKey.get(JSON.stringify({ diagramId: 1, timestamp: 1, eventId: 1 })),
    'diagramId+timestamp index missing',
  );
  assert.ok(byKey.get(JSON.stringify({ timestamp: 1 })), 'timestamp index missing');

  // _id plus the three declared indexes, and nothing surplus.
  assert.equal(indexes.length, 4, `unexpected index count: ${indexes.map((i) => i.name).join(', ')}`);
});

test('a non-object body is rejected with 400', async () => {
  const response = await fetch(`${baseUrl}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(['not', 'an', 'object']),
  });
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
});
