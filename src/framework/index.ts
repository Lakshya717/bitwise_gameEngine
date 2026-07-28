export type {
  Action,
  DomainEvent,
  EngineContext,
  EventEnvelope,
  GameEngine,
  GameSnapshot,
  Observation,
  ObservationListener,
  PhaseDefinition,
  PlayerId,
  PlayerSeat,
  RandomProvider,
  Result,
  RuntimePlugin,
  TurnDirective,
} from './types.js';

export { ok, err } from './types.js';

export {
  SERIALIZATION_FORMAT_VERSION,
  MigrationRegistry,
  defaultMigrationRegistry,
  createSerializable,
  deepFreeze,
  structuredCloneJson,
} from './serialization/index.js';
export type { VersionedData, SerializableType, MigrationFn } from './serialization/index.js';

export { EventStore, domainEvent, eventLogSerializer } from './events/EventStore.js';
export { TurnManager } from './turns/TurnManager.js';
export { TimeManager } from './time/TimeManager.js';
export { PluginHost } from './plugins/PluginHost.js';
export { GameRuntime } from './runtime/GameRuntime.js';
export type { GameRuntimeOptions } from './runtime/GameRuntime.js';
export {
  SeededRandomProvider,
  MathRandomProvider,
  ScriptedRandomProvider,
} from './random/RandomProvider.js';
