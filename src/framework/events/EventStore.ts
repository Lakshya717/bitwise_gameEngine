import type { DomainEvent, EventEnvelope, TurnDirective } from '../types.js';
import {
  createSerializable,
  structuredCloneJson,
  type VersionedData,
} from '../serialization/index.js';

const ENVELOPE_SCHEMA_VERSION = 1;

export class EventStore {
  private readonly events: EventEnvelope[] = [];
  private nextSequence = 0;

  constructor(private readonly gameId: string) {}

  get length(): number {
    return this.events.length;
  }

  getLastSequence(): number {
    return this.nextSequence === 0 ? -1 : this.nextSequence - 1;
  }

  append(
    domainEvents: readonly DomainEvent[],
    timestamp: number,
  ): EventEnvelope[] {
    const appended: EventEnvelope[] = [];
    for (const event of domainEvents) {
      const envelope: EventEnvelope = {
        schemaVersion: ENVELOPE_SCHEMA_VERSION,
        type: event.type,
        sequence: this.nextSequence++,
        gameId: this.gameId,
        timestamp,
        payload: structuredCloneJson(event.payload),
        ...(event.turnDirective
          ? { turnDirective: structuredCloneJson(event.turnDirective) }
          : {}),
      };
      this.events.push(envelope);
      appended.push(envelope);
    }
    return appended;
  }

  getAll(): readonly EventEnvelope[] {
    return this.events.map((e) => structuredCloneJson(e));
  }

  clear(): void {
    this.events.length = 0;
    this.nextSequence = 0;
  }

  load(envelopes: readonly EventEnvelope[]): void {
    this.clear();
    for (const env of envelopes) {
      this.events.push(structuredCloneJson(env));
      this.nextSequence = Math.max(this.nextSequence, env.sequence + 1);
    }
  }

  /**
   * Append pre-formed envelopes (e.g. from remote authority).
   * Validates monotonic sequence starting at nextSequence.
   */
  appendEnvelopes(envelopes: readonly EventEnvelope[]): EventEnvelope[] {
    const appended: EventEnvelope[] = [];
    for (const env of envelopes) {
      if (env.sequence !== this.nextSequence) {
        throw new Error(
          `Event sequence gap: expected ${this.nextSequence}, got ${env.sequence}`,
        );
      }
      if (env.gameId !== this.gameId) {
        throw new Error(
          `Event gameId mismatch: expected ${this.gameId}, got ${env.gameId}`,
        );
      }
      const clone = structuredCloneJson(env);
      this.events.push(clone);
      this.nextSequence += 1;
      appended.push(clone);
    }
    return appended;
  }

  serialize(): VersionedData {
    return eventLogSerializer.serialize({
      gameId: this.gameId,
      nextSequence: this.nextSequence,
      events: this.events,
    });
  }

  static deserialize(payload: VersionedData): EventStore {
    const data = eventLogSerializer.deserialize(payload);
    const store = new EventStore(data.gameId);
    store.nextSequence = data.nextSequence;
    store.events.push(...data.events);
    return store;
  }
}

interface EventLogData {
  gameId: string;
  nextSequence: number;
  events: EventEnvelope[];
}

export const eventLogSerializer = createSerializable<EventLogData>({
  typeName: 'framework.EventLog',
  currentVersion: 1,
  toData: (value) => value,
  fromData: (data) => data as EventLogData,
});

export function domainEvent(
  type: string,
  payload: Readonly<Record<string, unknown>>,
  options?: { schemaVersion?: number; turnDirective?: TurnDirective },
): DomainEvent {
  return {
    type,
    schemaVersion: options?.schemaVersion ?? 1,
    payload,
    ...(options?.turnDirective ? { turnDirective: options.turnDirective } : {}),
  };
}
