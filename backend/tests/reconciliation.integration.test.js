import test from 'node:test';
import assert from 'node:assert/strict';

// A dedicated database: `node --test` runs test files in parallel, so sharing
// documentation_reconciliation_test with event.test.js would let one file's
// cleanup delete the other's fixtures mid-run.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/documentation_reconciliation_reconcile_test';
process.env.NODE_ENV = 'test';

const { connectDatabase, disconnectDatabase, ensureIndexes } = await import(
  '../src/config/database.js'
);
const { default: Event } = await import('../src/models/Event.js');
const { ingestEvent, getEventsForReconciliation } = await import('../src/services/eventService.js');
const { reconcile } = await import('../src/reconciliation/engine.js');

const DIAGRAM = 'diagram-001';

test.before(async () => {
  await connectDatabase();
  await ensureIndexes();
  await Event.collection.deleteMany({});
});

test.after(async () => {
  await Event.collection.deleteMany({});
  await disconnectDatabase();
});

const specEvents = [
  {
    eventId: 'evt-001',
    eventType: 'diagram_edit',
    id: DIAGRAM,
    diagram_json: { nodes: ['A', 'B'], edges: [['A', 'B']] },
    timestamp: '2026-08-16T10:00:00.000Z',
    source: 'user',
  },
  {
    eventId: 'evt-002',
    eventType: 'ai_explanation',
    diagram_id: DIAGRAM,
    explanation_text: 'A connects to B.',
    timestamp: '2026-08-16T10:01:00.000Z',
    source: 'ai',
  },
  {
    eventId: 'evt-003',
    eventType: 'system_event',
    event_type: 'deployment',
    related_diagram_id: DIAGRAM,
    timestamp: '2026-08-16T10:02:00.000Z',
    changes: { deployment: 'v2' },
    source: 'system',
  },
];

test('events stored in MongoDB reconcile into the expected state', async () => {
  for (const event of specEvents) {
    await ingestEvent(event);
  }

  const stored = await getEventsForReconciliation(DIAGRAM);
  assert.equal(stored.length, 3);
  // Proof the engine is consuming real driver output: Mongoose casts timestamp
  // to a Date, not the ISO string that was submitted.
  assert.ok(stored[0].timestamp instanceof Date);
  assert.ok(stored[0].payload.diagram_json, 'payload must survive the round trip');

  const { state, conflicts } = reconcile(stored, { diagramId: DIAGRAM });

  assert.equal(state.diagramId, DIAGRAM);
  assert.deepEqual(state.diagram.content, { nodes: ['A', 'B'], edges: [['A', 'B']] });
  assert.deepEqual(state.diagram.systemChanges, { deployment: 'v2' });
  assert.equal(state.diagram.authority, 'system');
  assert.equal(state.diagramVersion, 2);

  assert.equal(state.explanation, 'A connects to B.');
  assert.equal(state.explanationVersion, 1);
  assert.equal(state.generatedFromDiagramVersion, 1);
  // The deployment moved the diagram past the version the explanation described.
  assert.equal(state.explanationStatus, 'stale');

  assert.equal(state.lastProcessedEvent.eventId, 'evt-003');
  assert.equal(conflicts.filter((c) => c.type === 'stale_explanation').length, 1);
});

test('a re-submitted event never reaches the engine twice', async () => {
  const before = await getEventsForReconciliation(DIAGRAM);
  const { duplicate } = await ingestEvent(specEvents[0]);
  const after = await getEventsForReconciliation(DIAGRAM);

  assert.equal(duplicate, true);
  assert.equal(after.length, before.length, 'the store must not grow on a duplicate');

  const result = reconcile(after, { diagramId: DIAGRAM });
  assert.equal(result.state.diagramVersion, 2);
  assert.deepEqual(result.ignoredEvents, []);
});

test('reconciling the stored history twice gives byte-identical state', async () => {
  const stored = await getEventsForReconciliation(DIAGRAM);

  const first = reconcile(stored, { diagramId: DIAGRAM });
  const second = reconcile([...stored].reverse(), { diagramId: DIAGRAM });

  assert.deepEqual(second.state, first.state);
  assert.equal(JSON.stringify(second.state), JSON.stringify(first.state));
});

test('an out-of-order ingest still reconciles chronologically', async () => {
  const diagramId = 'diagram-late';

  // The later edit is stored first; the earlier one arrives afterwards.
  await ingestEvent({
    eventId: 'late-2',
    eventType: 'diagram_edit',
    id: diagramId,
    diagram_json: { nodes: ['SECOND'], edges: [] },
    timestamp: '2026-08-16T12:05:00.000Z',
    source: 'user',
  });
  await ingestEvent({
    eventId: 'late-1',
    eventType: 'diagram_edit',
    id: diagramId,
    diagram_json: { nodes: ['FIRST'], edges: [] },
    timestamp: '2026-08-16T12:00:00.000Z',
    source: 'user',
  });

  const stored = await getEventsForReconciliation(diagramId);
  const { state, orderedEventIds } = reconcile(stored, { diagramId });

  assert.deepEqual(orderedEventIds, ['late-1', 'late-2']);
  assert.deepEqual(state.diagram.content.nodes, ['SECOND']);
  assert.equal(state.diagramVersion, 2);
});
