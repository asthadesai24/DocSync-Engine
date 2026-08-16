import test from 'node:test';
import assert from 'node:assert/strict';

import { reconcile, reconcileAll } from '../src/reconciliation/engine.js';
import {
  compareEvents,
  findLateArrivals,
  isOrdered,
  orderEvents,
  toEpochMs,
} from '../src/reconciliation/eventOrdering.js';
import { SOURCE_PRIORITY, priorityOf, resolveDiagramChange } from '../src/reconciliation/rules.js';
import { CONFLICT_TYPES } from '../src/reconciliation/conflictDetector.js';
import { createInitialState } from '../src/reconciliation/stateManager.js';

// These tests are deliberately database-free: the engine is a pure function, so
// proving determinism does not need MongoDB. The DB -> engine path is covered in
// reconciliation.integration.test.js.

const DIAGRAM = 'diagram-1';

/** 2026-08-16T{hh}:{mm}:00.000Z — keeps the test bodies readable. */
function at(hh, mm = '00', ss = '00') {
  return `2026-08-16T${hh}:${mm}:${ss}.000Z`;
}

function diagramEdit({ eventId, timestamp, source = 'user', diagramId = DIAGRAM, nodes = ['A'] }) {
  const payload = {
    eventId,
    eventType: 'diagram_edit',
    id: diagramId,
    diagram_json: { nodes, edges: [] },
    timestamp,
    source,
  };
  return { eventId, eventType: 'diagram_edit', diagramId, timestamp, source, payload };
}

function aiExplanation({ eventId, timestamp, text = 'A connects to B.', diagramId = DIAGRAM }) {
  const payload = {
    eventId,
    eventType: 'ai_explanation',
    diagram_id: diagramId,
    explanation_text: text,
    timestamp,
    source: 'ai',
  };
  return { eventId, eventType: 'ai_explanation', diagramId, timestamp, source: 'ai', payload };
}

function systemEvent({
  eventId,
  timestamp,
  kind = 'deployment',
  changes = { deployment: 'v2' },
  diagramId = DIAGRAM,
}) {
  const payload = {
    eventId,
    eventType: 'system_event',
    event_type: kind,
    related_diagram_id: diagramId,
    timestamp,
    changes,
    source: 'system',
  };
  return { eventId, eventType: 'system_event', diagramId, timestamp, source: 'system', payload };
}

function conflictsOfType(result, type) {
  return result.conflicts.filter((c) => c.type === type);
}

function* permutations(items) {
  if (items.length <= 1) {
    yield [...items];
    return;
  }
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const perm of permutations(rest)) {
      yield [items[i], ...perm];
    }
  }
}

// ------------------------------------------------------------ 1. user edit

test('1. a user diagram edit becomes the current diagram', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A', 'B'] }),
  ]);

  assert.equal(result.state.diagramVersion, 1);
  assert.deepEqual(result.state.diagram.content, { nodes: ['A', 'B'], edges: [] });
  assert.equal(result.state.diagram.authority, 'user');
  assert.equal(result.state.diagram.updatedBy, 'e1');
  assert.equal(result.state.explanationStatus, 'none');
  assert.deepEqual(result.appliedEventIds, ['e1']);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.state.lastProcessedEvent.eventId, 'e1');
});

// ------------------------------------------------------- 2. AI explanation

test('2. an AI explanation is recorded as current for the diagram version it describes', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10') }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
  ]);

  assert.equal(result.state.explanation, 'A connects to B.');
  assert.equal(result.state.explanationVersion, 1);
  assert.equal(result.state.explanationStatus, 'current');
  assert.equal(result.state.generatedFromDiagramVersion, 1);
  // The explanation did not advance the diagram.
  assert.equal(result.state.diagramVersion, 1);
  assert.deepEqual(result.conflicts, []);
});

test('2b. an AI explanation never changes the diagram, even with no diagram present', () => {
  const result = reconcile([aiExplanation({ eventId: 'e1', timestamp: at('10') })]);

  assert.equal(result.state.diagram, null);
  assert.equal(result.state.diagramVersion, 0);
  assert.equal(result.state.explanationStatus, 'current');
  assert.equal(result.state.generatedFromDiagramVersion, 0);
});

// ------------------------------------------- 3. user edit after explanation

test('3. a user edit after an AI explanation makes that explanation stale', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10') }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
    diagramEdit({ eventId: 'e3', timestamp: at('10', '02'), nodes: ['A', 'B', 'C'] }),
  ]);

  assert.equal(result.state.diagramVersion, 2);
  assert.equal(result.state.explanationStatus, 'stale');
  // The text is kept — it is still the latest explanation, just outdated.
  assert.equal(result.state.explanation, 'A connects to B.');
  assert.equal(result.state.explanationVersion, 1);
  assert.equal(result.state.generatedFromDiagramVersion, 1);

  const stale = conflictsOfType(result, CONFLICT_TYPES.STALE_EXPLANATION);
  assert.equal(stale.length, 1);
  assert.equal(stale[0].eventId, 'e3');
  assert.equal(stale[0].generatedFromDiagramVersion, 1);
  assert.equal(stale[0].newDiagramVersion, 2);
});

test('3b. a regenerated explanation returns to current', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10') }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
    diagramEdit({ eventId: 'e3', timestamp: at('10', '02'), nodes: ['A', 'B', 'C'] }),
    aiExplanation({ eventId: 'e4', timestamp: at('10', '03'), text: 'A, B and C are connected.' }),
  ]);

  assert.equal(result.state.explanationStatus, 'current');
  assert.equal(result.state.explanationVersion, 2);
  assert.equal(result.state.generatedFromDiagramVersion, 2);
  assert.equal(result.state.explanation, 'A, B and C are connected.');
});

// --------------------------------------------------- 4. system priority

test('4. a system change overrides an AI diagram edit', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), source: 'ai', nodes: ['AI'] }),
    systemEvent({ eventId: 'e2', timestamp: at('10', '01') }),
  ]);

  assert.equal(result.state.diagram.authority, 'system');
  assert.equal(result.state.diagram.updatedBy, 'e2');
  assert.deepEqual(result.state.diagram.systemChanges, { deployment: 'v2' });
  assert.equal(result.state.diagramVersion, 2);

  const [conflict] = conflictsOfType(result, CONFLICT_TYPES.CONFLICTING_EDIT);
  assert.equal(conflict.resolution, 'higher_authority_applied');
  assert.equal(conflict.applied, true);
  assert.equal(conflict.winnerEventId, 'e2');
  assert.equal(conflict.loserEventId, 'e1');
});

test('4b. a later AI edit cannot overwrite a system change', () => {
  const result = reconcile([
    systemEvent({ eventId: 'e1', timestamp: at('10') }),
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01'), source: 'ai', nodes: ['AI'] }),
  ]);

  assert.equal(result.state.diagram.authority, 'system');
  assert.equal(result.state.diagramVersion, 1, 'the rejected edit must not bump the version');
  assert.deepEqual(result.appliedEventIds, ['e1']);

  assert.equal(result.ignoredEvents.length, 1);
  assert.equal(result.ignoredEvents[0].eventId, 'e2');
  assert.equal(result.ignoredEvents[0].reason, 'lower_authority_rejected');

  // Rejected, but still processed history — not silently dropped.
  assert.equal(result.state.lastProcessedEvent.eventId, 'e2');
  const [conflict] = conflictsOfType(result, CONFLICT_TYPES.CONFLICTING_EDIT);
  assert.equal(conflict.applied, false);
  assert.equal(conflict.winnerEventId, 'e1');
});

test('4c. authority ranks system > user > ai', () => {
  assert.ok(SOURCE_PRIORITY.system > SOURCE_PRIORITY.user);
  assert.ok(SOURCE_PRIORITY.user > SOURCE_PRIORITY.ai);
  assert.throws(() => priorityOf('robot'), (err) => err.code === 'UNKNOWN_EVENT_SOURCE');

  // A user edit outranks an AI edit.
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), source: 'ai', nodes: ['AI'] }),
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01'), source: 'user', nodes: ['USER'] }),
  ]);
  assert.deepEqual(result.state.diagram.content.nodes, ['USER']);
  assert.equal(result.state.diagram.authority, 'user');

  // And an AI edit does not overwrite a user edit.
  const reversed = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), source: 'user', nodes: ['USER'] }),
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01'), source: 'ai', nodes: ['AI'] }),
  ]);
  assert.deepEqual(reversed.state.diagram.content.nodes, ['USER']);
});

test('4d. a system event bumps the version and strands an AI explanation', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A'] }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
    systemEvent({ eventId: 'e3', timestamp: at('10', '02'), kind: 'code_merge' }),
  ]);

  // A deployment does not redraw the diagram, so content survives...
  assert.deepEqual(result.state.diagram.content, { nodes: ['A'], edges: [] });
  // ...but it is a diagram change, so the version moves and the explanation goes stale.
  assert.equal(result.state.diagramVersion, 2);
  assert.equal(result.state.explanationStatus, 'stale');
});

// --------------------------------------------------- 5. conflicting edits

test('5. two conflicting edits at the same timestamp resolve deterministically by eventId', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e-b', timestamp: at('10'), nodes: ['B'] }),
    diagramEdit({ eventId: 'e-a', timestamp: at('10'), nodes: ['A'] }),
  ]);

  // Canonical order is eventId ASC, so e-a replays first and e-b lands last.
  assert.deepEqual(result.orderedEventIds, ['e-a', 'e-b']);
  assert.deepEqual(result.state.diagram.content.nodes, ['B']);
  assert.equal(result.state.diagram.updatedBy, 'e-b');
  assert.equal(result.state.diagramVersion, 2);

  const [conflict] = conflictsOfType(result, CONFLICT_TYPES.CONFLICTING_EDIT);
  assert.equal(conflict.resolution, 'event_id_order_applied');
  assert.equal(conflict.concurrent, true);
});

test('5b. the same-timestamp winner does not depend on arrival order', () => {
  const a = diagramEdit({ eventId: 'e-a', timestamp: at('10'), nodes: ['A'] });
  const b = diagramEdit({ eventId: 'e-b', timestamp: at('10'), nodes: ['B'] });

  assert.deepEqual(reconcile([a, b]).state, reconcile([b, a]).state);
  assert.equal(reconcile([b, a]).state.diagram.updatedBy, 'e-b');
});

test('5c. sequential same-authority edits are revisions, not conflicts', () => {
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A'] }),
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01'), nodes: ['A', 'B'] }),
  ]);

  assert.equal(result.state.diagramVersion, 2);
  assert.deepEqual(result.state.diagram.content.nodes, ['A', 'B']);
  assert.deepEqual(conflictsOfType(result, CONFLICT_TYPES.CONFLICTING_EDIT), []);
});

test('5d. latest timestamp wins among equal authority', () => {
  const decision = resolveDiagramChange(
    { source: 'user', timestamp: at('10'), eventId: 'e1' },
    { source: 'user', timestamp: at('11'), eventId: 'e2' },
  );
  assert.equal(decision.winner, 'incoming');
  assert.equal(decision.reason, 'latest_timestamp_applied');
});

// ------------------------------------------------------- 6. out of order

test('6. out-of-order arrival reconciles to the same state as ordered arrival', () => {
  const e1 = diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A'] });
  const e2 = aiExplanation({ eventId: 'e2', timestamp: at('10', '01') });
  const e3 = diagramEdit({ eventId: 'e3', timestamp: at('10', '02'), nodes: ['A', 'B'] });

  const inOrder = reconcile([e1, e2, e3]);
  const shuffled = reconcile([e3, e1, e2]);

  assert.deepEqual(shuffled.state, inOrder.state);
  assert.deepEqual(shuffled.orderedEventIds, ['e1', 'e2', 'e3']);

  // The late arrivals are reported, since ordering silently corrected them.
  const late = conflictsOfType(shuffled, CONFLICT_TYPES.LATE_EVENT).map((c) => c.eventId);
  assert.deepEqual(late, ['e1', 'e2']);
  assert.deepEqual(conflictsOfType(inOrder, CONFLICT_TYPES.LATE_EVENT), []);
});

test('6b. a late low-authority edit still loses to the system change it predates', () => {
  const system = systemEvent({ eventId: 'e2', timestamp: at('10', '01') });
  const lateAi = diagramEdit({ eventId: 'e1', timestamp: at('10'), source: 'ai', nodes: ['AI'] });

  // The AI edit is older but arrives second.
  const result = reconcile([system, lateAi]);

  assert.deepEqual(result.orderedEventIds, ['e1', 'e2']);
  assert.equal(result.state.diagram.authority, 'system');
  assert.equal(result.state.diagramVersion, 2);
  assert.equal(conflictsOfType(result, CONFLICT_TYPES.LATE_EVENT).length, 1);
});

test('6c. ordering helpers agree on what is ordered', () => {
  const early = diagramEdit({ eventId: 'e1', timestamp: at('10') });
  const later = diagramEdit({ eventId: 'e2', timestamp: at('11') });

  assert.ok(compareEvents(early, later) < 0);
  assert.ok(compareEvents(later, early) > 0);
  assert.equal(compareEvents(early, early), 0);
  assert.ok(isOrdered([early, later]));
  assert.ok(!isOrdered([later, early]));
  assert.deepEqual(orderEvents([later, early]).map((e) => e.eventId), ['e1', 'e2']);
  assert.deepEqual(findLateArrivals([later, early]).map((e) => e.eventId), ['e1']);
});

// --------------------------------------------------------- 7. duplicates

test('7. a duplicate event is ignored', () => {
  const edit = diagramEdit({ eventId: 'e1', timestamp: at('10') });
  const result = reconcile([edit, { ...edit }]);

  assert.equal(result.state.diagramVersion, 1);
  assert.deepEqual(result.appliedEventIds, ['e1']);
  assert.equal(result.ignoredEvents.length, 1);
  assert.equal(result.ignoredEvents[0].reason, 'duplicate_event');

  const duplicates = conflictsOfType(result, CONFLICT_TYPES.DUPLICATE_EVENT);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].eventId, 'e1');
});

test('7b. a duplicate eventId carrying a different body does not alter state', () => {
  // Array#sort is stable per ES2019, so for two events the comparator ranks
  // equal the first-supplied one is processed first and wins.
  const first = diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['ORIGINAL'] });
  const tampered = diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['TAMPERED'] });

  const result = reconcile([first, tampered]);

  assert.deepEqual(result.state.diagram.content.nodes, ['ORIGINAL']);
  assert.equal(result.state.diagramVersion, 1);
});

test('7c. a duplicate explanation does not bump the explanation version', () => {
  const explanation = aiExplanation({ eventId: 'e2', timestamp: at('10', '01') });
  const result = reconcile([
    diagramEdit({ eventId: 'e1', timestamp: at('10') }),
    explanation,
    { ...explanation },
  ]);

  assert.equal(result.state.explanationVersion, 1);
});

// ----------------------------------------------------------- 8. midnight

test('8. events crossing midnight order by instant, not by calendar day', () => {
  const before = {
    ...diagramEdit({ eventId: 'e1', timestamp: '2026-08-16T23:59:59.000Z', nodes: ['before'] }),
  };
  const after = {
    ...diagramEdit({ eventId: 'e2', timestamp: '2026-08-17T00:00:01.000Z', nodes: ['after'] }),
  };

  const result = reconcile([after, before]);

  assert.deepEqual(result.orderedEventIds, ['e1', 'e2']);
  assert.deepEqual(result.state.diagram.content.nodes, ['after']);
  assert.equal(result.state.diagram.updatedAt, '2026-08-17T00:00:01.000Z');
});

test('8b. a midnight event with a timezone offset orders by instant, not by text', () => {
  // 2026-08-17T00:30:00+05:30 is 2026-08-16T19:00:00Z — EARLIER than 23:00Z,
  // even though it sorts later as a string. Lexicographic ISO comparison would
  // pick the wrong winner here.
  const offsetMidnight = diagramEdit({
    eventId: 'e-offset',
    timestamp: '2026-08-17T00:30:00+05:30',
    nodes: ['offset'],
  });
  const utcEvening = diagramEdit({
    eventId: 'e-utc',
    timestamp: '2026-08-16T23:00:00.000Z',
    nodes: ['utc'],
  });

  assert.ok(
    'e-offset' < 'e-utc' && offsetMidnight.timestamp > utcEvening.timestamp,
    'the fixture must be one where text order and instant order disagree',
  );

  const result = reconcile([utcEvening, offsetMidnight]);

  assert.deepEqual(result.orderedEventIds, ['e-offset', 'e-utc']);
  assert.deepEqual(result.state.diagram.content.nodes, ['utc']);
});

test('8c. a midnight boundary is exact, and equal instants fall back to eventId', () => {
  const midnight = '2026-08-17T00:00:00.000Z';
  assert.equal(toEpochMs(midnight), Date.parse(midnight));
  // A Date and its ISO string must reduce to the same instant.
  assert.equal(toEpochMs(new Date(midnight)), toEpochMs(midnight));

  // Same instant expressed two ways -> tie broken by eventId.
  const utc = diagramEdit({ eventId: 'e-a', timestamp: '2026-08-16T19:00:00.000Z' });
  const offset = diagramEdit({ eventId: 'e-b', timestamp: '2026-08-17T00:30:00+05:30' });
  assert.equal(toEpochMs(utc.timestamp), toEpochMs(offset.timestamp));
  assert.ok(compareEvents(utc, offset) < 0);
});

test('8d. an unusable timestamp is rejected rather than silently sorted', () => {
  assert.throws(
    () => reconcile([diagramEdit({ eventId: 'e1', timestamp: 'not-a-date' })]),
    (err) => err.code === 'INVALID_EVENT_TIMESTAMP',
  );
});

// ------------------------------------------------------- 9. determinism

test('9. replaying the same events produces byte-identical results', () => {
  const events = [
    diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A'] }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
    diagramEdit({ eventId: 'e3', timestamp: at('10', '02'), source: 'ai', nodes: ['AI'] }),
    systemEvent({ eventId: 'e4', timestamp: at('10', '03') }),
    diagramEdit({ eventId: 'e5', timestamp: at('10', '04'), nodes: ['LATER'] }),
  ];

  const runs = [reconcile(events), reconcile(events), reconcile(events)];

  assert.equal(new Set(runs.map((r) => JSON.stringify(r.state))).size, 1);
  assert.equal(new Set(runs.map((r) => JSON.stringify(r.conflicts))).size, 1);
  assert.equal(new Set(runs.map((r) => JSON.stringify(r.appliedEventIds))).size, 1);
});

test('9b. every possible arrival order yields the same reconciled state', () => {
  const events = [
    diagramEdit({ eventId: 'e1', timestamp: at('10'), nodes: ['A'] }),
    aiExplanation({ eventId: 'e2', timestamp: at('10', '01') }),
    diagramEdit({ eventId: 'e3', timestamp: at('10', '02'), source: 'ai', nodes: ['AI'] }),
    systemEvent({ eventId: 'e4', timestamp: at('10', '03') }),
    diagramEdit({ eventId: 'e5', timestamp: at('10', '04'), source: 'user', nodes: ['LATER'] }),
  ];

  const baseline = JSON.stringify(reconcile(events).state);
  let checked = 0;

  for (const permutation of permutations(events)) {
    assert.equal(
      JSON.stringify(reconcile(permutation).state),
      baseline,
      `arrival order ${permutation.map((e) => e.eventId).join(',')} diverged`,
    );
    checked += 1;
  }

  assert.equal(checked, 120, 'all 5! arrival orders should have been checked');
});

test('9c. reconcile does not mutate its input', () => {
  const events = [
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01') }),
    diagramEdit({ eventId: 'e1', timestamp: at('10') }),
  ];
  const before = JSON.stringify(events);

  reconcile(events);

  assert.equal(JSON.stringify(events), before);
  assert.deepEqual(events.map((e) => e.eventId), ['e2', 'e1'], 'input order preserved');
});

test('9d. the returned state is frozen', () => {
  const result = reconcile([diagramEdit({ eventId: 'e1', timestamp: at('10') })]);

  assert.throws(() => {
    result.state.diagramVersion = 99;
  }, TypeError);
  assert.throws(() => {
    result.state.diagram.authority = 'system';
  }, TypeError);
});

// ------------------------------------------------------------ state shape

test('the state exposes exactly the documented fields', () => {
  const result = reconcile([]);

  assert.deepEqual(Object.keys(result.state).sort(), [
    'diagram',
    'diagramId',
    'diagramVersion',
    'explanation',
    'explanationStatus',
    'explanationVersion',
    'generatedFromDiagramVersion',
    'lastProcessedEvent',
  ]);
});

test('an empty event list yields the initial state', () => {
  const result = reconcile([]);

  assert.deepEqual(result.state, createInitialState(null));
  assert.equal(result.eventCount, 0);
  assert.deepEqual(result.conflicts, []);
});

test('the engine works on raw submissions as well as stored events', () => {
  // A raw submission has no `payload` wrapper and uses the per-type id field.
  const raw = {
    eventId: 'e1',
    eventType: 'diagram_edit',
    diagramId: DIAGRAM,
    id: DIAGRAM,
    diagram_json: { nodes: ['RAW'], edges: [] },
    timestamp: at('10'),
    source: 'user',
  };

  const result = reconcile([raw]);
  assert.deepEqual(result.state.diagram.content.nodes, ['RAW']);
});

// ------------------------------------------------------ multiple diagrams

test('mixed diagrams are rejected unless scoped', () => {
  const events = [
    diagramEdit({ eventId: 'e1', timestamp: at('10'), diagramId: 'diagram-a' }),
    diagramEdit({ eventId: 'e2', timestamp: at('10', '01'), diagramId: 'diagram-b' }),
  ];

  assert.throws(() => reconcile(events), (err) => err.code === 'MIXED_DIAGRAM_EVENTS');

  const scoped = reconcile(events, { diagramId: 'diagram-a' });
  assert.equal(scoped.eventCount, 1);
  assert.equal(scoped.state.diagramId, 'diagram-a');
});

test('reconcileAll reconciles each diagram independently and in a stable order', () => {
  const events = [
    diagramEdit({ eventId: 'b1', timestamp: at('10'), diagramId: 'diagram-b' }),
    diagramEdit({ eventId: 'a1', timestamp: at('10'), diagramId: 'diagram-a' }),
    systemEvent({ eventId: 'a2', timestamp: at('10', '01'), diagramId: 'diagram-a' }),
  ];

  const results = reconcileAll(events);

  assert.deepEqual([...results.keys()], ['diagram-a', 'diagram-b']);
  assert.equal(results.get('diagram-a').state.diagramVersion, 2);
  assert.equal(results.get('diagram-a').state.diagram.authority, 'system');
  assert.equal(results.get('diagram-b').state.diagramVersion, 1);
  assert.equal(results.get('diagram-b').state.diagram.authority, 'user');
});
