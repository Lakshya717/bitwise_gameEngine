/**
 * Versioned serialization contracts for events, snapshots, and checkpoints.
 */

export const SERIALIZATION_FORMAT_VERSION = 1;

export interface VersionedData {
  readonly schemaVersion: number;
  readonly type: string;
  readonly data: unknown;
}

export type MigrationFn = (data: unknown) => unknown;

export interface SerializableType<T> {
  readonly typeName: string;
  readonly currentVersion: number;
  serialize(value: T): VersionedData;
  deserialize(payload: VersionedData): T;
}

/**
 * Registry of migrations keyed by typeName → fromVersion → migrator to next version.
 */
export class MigrationRegistry {
  private readonly migrations = new Map<string, Map<number, MigrationFn>>();

  register(typeName: string, fromVersion: number, migrate: MigrationFn): void {
    let byVersion = this.migrations.get(typeName);
    if (!byVersion) {
      byVersion = new Map();
      this.migrations.set(typeName, byVersion);
    }
    byVersion.set(fromVersion, migrate);
  }

  migrateTo(
    typeName: string,
    fromVersion: number,
    targetVersion: number,
    data: unknown,
  ): unknown {
    if (fromVersion === targetVersion) {
      return data;
    }
    if (fromVersion > targetVersion) {
      throw new Error(
        `Cannot migrate ${typeName} from v${fromVersion} down to v${targetVersion}`,
      );
    }
    let current = data;
    let version = fromVersion;
    const byVersion = this.migrations.get(typeName);
    while (version < targetVersion) {
      const step = byVersion?.get(version);
      if (!step) {
        throw new Error(
          `Missing migration for ${typeName} from v${version} → v${version + 1}`,
        );
      }
      current = step(current);
      version += 1;
    }
    return current;
  }
}

export const defaultMigrationRegistry = new MigrationRegistry();

export function createSerializable<T>(options: {
  typeName: string;
  currentVersion: number;
  toData: (value: T) => unknown;
  fromData: (data: unknown) => T;
  registry?: MigrationRegistry;
}): SerializableType<T> {
  const registry = options.registry ?? defaultMigrationRegistry;

  return {
    typeName: options.typeName,
    currentVersion: options.currentVersion,
    serialize(value: T): VersionedData {
      return {
        schemaVersion: options.currentVersion,
        type: options.typeName,
        data: options.toData(value),
      };
    },
    deserialize(payload: VersionedData): T {
      if (payload.type !== options.typeName) {
        throw new Error(
          `Type mismatch: expected ${options.typeName}, got ${payload.type}`,
        );
      }
      const migrated = registry.migrateTo(
        options.typeName,
        payload.schemaVersion,
        options.currentVersion,
        payload.data,
      );
      return options.fromData(migrated);
    },
  };
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const key of Object.keys(value as object)) {
    const child = (value as Record<string, unknown>)[key];
    if (child !== null && typeof child === 'object') {
      deepFreeze(child);
    }
  }
  return value;
}

export function structuredCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
