import mongoose from 'mongoose';

export const AUDIT_DECISIONS = Object.freeze(['applied', 'rejected', 'ignored']);
export const SCHEMA_VERSION = 1;

// Same guard list as the event store. An audit trail that can be edited is not
// an audit trail, so the ban is enforced at the model layer rather than by
// convention in the service.
const MUTATING_HOOKS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'findOneAndReplace',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];

const auditRecordSchema = new mongoose.Schema(
  {
    auditId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
    },
    // The event whose processing produced this decision.
    eventId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
    },
    diagramId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
    },
    // The triggering event's timestamp, not the time the record was written.
    // History is ordered by this so the audit trail reads in the same order the
    // engine replayed the events.
    timestamp: {
      type: Date,
      required: true,
      immutable: true,
    },
    decision: {
      type: String,
      required: true,
      enum: AUDIT_DECISIONS,
      immutable: true,
    },
    // The rule that produced the decision, e.g. higher_authority_applied.
    reason: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
    },
    // Conflicts attributable to this event. Mixed because each conflict type
    // carries different fields; the engine builds them, nothing else writes here.
    conflicts: {
      type: [mongoose.Schema.Types.Mixed],
      required: true,
      immutable: true,
      default: () => [],
    },
    previousVersion: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      immutable: true,
    },
    resultingVersion: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      immutable: true,
    },
    // Field-level diff as [{field, from, to}]. Empty when the event moved
    // nothing, which is itself the record of a rejected or duplicate event.
    stateChanges: {
      type: [mongoose.Schema.Types.Mixed],
      required: true,
      immutable: true,
      default: () => [],
    },
    // Which time this event's decision was written down. Normally 1. A later
    // event can change how an earlier one was resolved — a late-arriving edit
    // reorders history — and an append-only trail records that by writing a new
    // revision rather than editing the original. Beyond the field list Phase 4
    // asked for, but without it the trail would silently keep a decision that
    // the engine no longer makes.
    revision: {
      type: Number,
      required: true,
      immutable: true,
      default: 1,
      min: 1,
    },
    // When the decision was written down, as opposed to when the event happened.
    // Kept separate from `timestamp` so a late-arriving event is visibly a late
    // arrival rather than looking like it was processed on time.
    recordedAt: {
      type: Date,
      required: true,
      immutable: true,
      default: () => new Date(),
    },
    schemaVersion: {
      type: Number,
      required: true,
      immutable: true,
      default: SCHEMA_VERSION,
    },
  },
  {
    collection: 'audit_records',
    timestamps: false,
    minimize: false,
    versionKey: false,
  },
);

// auditId already has a unique index via the field definition above. This one
// serves reads of a single diagram's trail; because auditId is derived from the
// eventId it also matches the engine's "timestamp, then eventId" replay order.
// It deliberately does not try to cover ordering an event's revisions — the
// unpadded suffix sorts r10 before r2, so callers order on `revision`.
auditRecordSchema.index({ diagramId: 1, timestamp: 1, auditId: 1 });

// Mongoose 9 middleware is promise-based: hooks reject rather than call next().
function assertAppendOnly() {
  const error = new Error(
    'Audit records are append-only; updating or deleting one is not permitted.',
  );
  error.status = 405;
  error.code = 'AUDIT_IMMUTABLE';
  error.expose = true;
  throw error;
}

for (const hook of MUTATING_HOOKS) {
  auditRecordSchema.pre(hook, async function preventMutation() {
    assertAppendOnly();
  });
}

auditRecordSchema.pre('save', async function preventResave() {
  if (!this.isNew) {
    assertAppendOnly();
  }
});

/**
 * Public projection for API responses — no _id, no schemaVersion, no driver
 * internals. Dates go out as ISO strings so `history` is stable across clients.
 */
export function toAuditSummary(doc) {
  return {
    auditId: doc.auditId,
    eventId: doc.eventId,
    diagramId: doc.diagramId,
    timestamp: new Date(doc.timestamp).toISOString(),
    decision: doc.decision,
    reason: doc.reason,
    conflicts: doc.conflicts ?? [],
    previousVersion: doc.previousVersion,
    resultingVersion: doc.resultingVersion,
    stateChanges: doc.stateChanges ?? [],
    revision: doc.revision ?? 1,
    recordedAt: new Date(doc.recordedAt).toISOString(),
  };
}

auditRecordSchema.methods.toSummary = function toSummary() {
  return toAuditSummary(this);
};

const AuditRecord = mongoose.model('AuditRecord', auditRecordSchema);

export default AuditRecord;
