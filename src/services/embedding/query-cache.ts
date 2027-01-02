const DEFAULT_MAX_ENTRIES = 80;

function normalizeQueryKey(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

export class QueryEmbeddingCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, Float32Array>();

  constructor(maxEntries: number = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  private buildKey(modelKey: string, query: string): string {
    return `${modelKey}\n${normalizeQueryKey(query)}`;
  }

  get(modelKey: string, query: string): Float32Array | null {
    const key = this.buildKey(modelKey, query);
    const hit = this.entries.get(key);
    if (!hit) {
      return null;
    }
    // Refresh recency for LRU eviction.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(modelKey: string, query: string, vector: Float32Array): void {
    const key = this.buildKey(modelKey, query);
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, vector);
  }

  clear(): void {
    this.entries.clear();
  }

  clearForOtherModels(activeModelKey: string): void {
    const prefix = `${activeModelKey}\n`;
    for (const key of this.entries.keys()) {
      if (!key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  get size(): number {
    return this.entries.size;
  }
}
