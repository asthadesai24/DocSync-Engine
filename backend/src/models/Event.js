import mongoose from 'mongoose';

export const EVENT_TYPES = Object.freeze(['diagram_edit', 'ai_explanation', 'system_event']);
export const EVENT_SOURCES = Object.freeze(['user', 'ai', 'system']);
export const SCHEMA_VERSION = 1;

// Every write path that could alter history. Blocked at the model layer so an
// accidental update cannot slip in through a future service or script.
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

const eventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      enum: EVENT_TYPES,
      immutable: true,
    },
    diagramId: {
      type: String,
      required: true,
      immutable: true,
      trim: true,
    },
    timestamp: {
      type: Date,
      required: true,
      immutable: true,
    },
    source: {
      type: String,
      required: true,
      enum: EVENT_SOURCES,
      immutable: true,
    },
    // The original event body, preserved verbatim. Mixed because each event
    // type carries a different shape; the validator guards it before insert.
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      immutable: true,
    },
    ingestedAt: {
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
    collection: 'events',
    // Append-only store: there is no updatedAt because nothing is ever updated.
    timestamps: false,
    minimize: false,
    versionKey: false,
  },
);

// eventId already has a unique index via the field definition above.
// Reconciliation replays a diagram's history in order:
eventSchema.index({ diagramId: 1, timestamp: 1, eventId: 1 });
// Time-range sweeps across all diagrams:
eventSchema.index({ timestamp: 1 });

// Mongoose 9 middleware is promise-based: hooks reject rather than call next().
function assertAppendOnly() {
  const error = new Error(
    'Events are append-only; updating or deleting a stored event is not permitted.',
  );
  error.status = 405;
  error.code = 'EVENT_IMMUTABLE';
  error.expose = true;
  throw error;
}

for (const hook of MUTATING_HOOKS) {
  eventSchema.pre(hook, async function preventMutation() {
    assertAppendOnly();
  });
}

eventSchema.pre('save', async function preventResave() {
  if (!this.isNew) {
    assertAppendOnly();
  }
});

/**
 * Public projection for API responses — no _id, no payload, no driver internals.
 */
eventSchema.methods.toSummary = function toSummary() {
  return {
    eventId: this.eventId,
    eventType: this.eventType,
    diagramId: this.diagramId,
    timestamp: this.timestamp.toISOString(),
    source: this.source,
  };
};

const Event = mongoose.model('Event', eventSchema);

export default Event;
