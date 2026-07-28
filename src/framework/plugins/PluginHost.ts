import type { RuntimePlugin } from '../types.js';

export class PluginHost {
  private readonly plugins: RuntimePlugin[] = [];

  register(plugin: RuntimePlugin): void {
    if (this.plugins.some((p) => p.id === plugin.id)) {
      throw new Error(`Plugin already registered: ${plugin.id}`);
    }
    this.plugins.push(plugin);
  }

  unregister(pluginId: string): void {
    const idx = this.plugins.findIndex((p) => p.id === pluginId);
    if (idx >= 0) {
      const [plugin] = this.plugins.splice(idx, 1);
      plugin?.onDetach?.();
    }
  }

  attachAll(runtime: unknown): void {
    for (const plugin of this.plugins) {
      plugin.onAttach?.(runtime);
    }
  }

  list(): readonly RuntimePlugin[] {
    return [...this.plugins];
  }

  forEach(fn: (plugin: RuntimePlugin) => void): void {
    for (const plugin of this.plugins) {
      fn(plugin);
    }
  }

  clear(): void {
    for (const plugin of this.plugins) {
      plugin.onDetach?.();
    }
    this.plugins.length = 0;
  }
}
