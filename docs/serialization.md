# Versioned serialization

**Related:** [event-sourcing.md](event-sourcing.md) · Source: `src/framework/serialization/index.ts`

## Purpose

Support checkpoint/replay and future schema migrations without breaking stored event logs.

## Envelope format

```ts
interface VersionedData {
  schemaVersion: number;
  type: string;      // e.g. "framework.EventLog"
  data: unknown;
}
```

## API

### `createSerializable<T>(options)`

```ts
const ser = createSerializable<MyType>({
  typeName: 'my.Type',
  currentVersion: 1,
  toData: (value) => /* plain object */,
  fromData: (data) => /* MyType */,
  registry?: MigrationRegistry,
});
```

### `MigrationRegistry`

```ts
registry.register('my.Type', 1, (data) => {
  // transform v1 → v2 shape
  return migratedData;
});
```

On deserialize, migrations run from `payload.schemaVersion` to `currentVersion` step by step.

## Versioned artifacts

| Type name | Version | Location | Contents |
|-----------|---------|----------|----------|
| `framework.EventLog` | 1 | `EventStore.serialize()` | `{ gameId, nextSequence, events[] }` |
| `framework.RuntimeCheckpoint` | 1 | `GameRuntime.serializeCheckpoint()` | phase, focus, event log |
| `framework.SeededRandomProvider` | 1 | `SeededRandomProvider.getState()` | `{ state: number }` |
| `framework.ScriptedRandomProvider` | 1 | `ScriptedRandomProvider.getState()` | `{ index, values }` |
| Game events | 1 | per-event `schemaVersion` in `DomainEvent` | game payloads |
| Game snapshots | 1 | `GameSnapshot.schemaVersion` | from engine |

## Migration policy

1. **Never mutate meaning** of an existing version in place
2. Add `registry.register(type, N, fn)` for each N → N+1 step
3. Bump `currentVersion` on the serializer
4. Document the change here and add a round-trip test
5. Game event payloads: bump `DomainEvent.schemaVersion` when payload shape changes; handle in `apply` with migration or dual-read during transition

## Utilities

| Function | Purpose |
|----------|---------|
| `deepFreeze(obj)` | Recursive freeze for snapshots |
| `structuredCloneJson(obj)` | JSON clone for envelope copies |
| `defaultMigrationRegistry` | Global registry instance |

## Agent checklist: schema change

- [ ] Bump version number
- [ ] Add migration function
- [ ] Update `apply` to handle new shape
- [ ] Update `execute` / `projectSnapshot` consistently
- [ ] Add test: old version deserializes correctly
- [ ] Add test: replay still works
- [ ] Update this doc and [api-reference.md](api-reference.md)

## Current release

All types at **version 1**. No migrations registered yet.
