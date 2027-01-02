import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { EmbeddingProviderId } from '@/data/repositories/types';
import { nowIsoString } from '@/utils/date';
import { createId } from '@/utils/id';

const LEGACY_KEY_PREFIX = 'knowledgestore_embedding_api_key_';
const META_INDEX_PREFIX = 'knowledgestore_embedding_key_index_';
const KEY_VALUE_PREFIX = 'knowledgestore_embedding_key_val_';
const MAX_KEY_BYTES = 2000;
const MAX_NAME_LENGTH = 60;

export type StoredApiKeyMeta = {
  id: string;
  name: string;
  createdAt: string;
};

// Web fallback keeps API keys and metadata strictly in session memory (never localStorage or SQLite).
const webSessionStorage = new Map<string, string>();

async function rawGetItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return webSessionStorage.get(key) ?? null;
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function rawSetItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionStorage.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function rawDeleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionStorage.delete(key);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore missing/already-deleted entries.
  }
}

function legacyStorageKey(provider: EmbeddingProviderId): string {
  return `${LEGACY_KEY_PREFIX}${provider}`;
}

function metaIndexStorageKey(provider: EmbeddingProviderId): string {
  return `${META_INDEX_PREFIX}${provider}`;
}

function valueStorageKey(provider: EmbeddingProviderId, id: string): string {
  return `${KEY_VALUE_PREFIX}${provider}_${id}`;
}

function parseMetaIndex(raw: string | null): StoredApiKeyMeta[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const items: StoredApiKeyMeta[] = [];
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as StoredApiKeyMeta).id === 'string' &&
        typeof (entry as StoredApiKeyMeta).name === 'string' &&
        typeof (entry as StoredApiKeyMeta).createdAt === 'string'
      ) {
        const id = (entry as StoredApiKeyMeta).id.trim();
        const name = (entry as StoredApiKeyMeta).name.trim();
        const createdAt = (entry as StoredApiKeyMeta).createdAt;
        if (id.length > 0 && name.length > 0) {
          items.push({ id, name, createdAt });
        }
      }
    }
    return items;
  } catch {
    return [];
  }
}

/**
 * Sorts metadata entries newest-first.
 * Array position breaks ties deterministically if two keys share the exact same millisecond.
 */
function sortLatestFirst(entries: readonly StoredApiKeyMeta[]): StoredApiKeyMeta[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      if (a.entry.createdAt !== b.entry.createdAt) {
        return a.entry.createdAt > b.entry.createdAt ? -1 : 1;
      }
      return b.index - a.index;
    })
    .map(({ entry }) => entry);
}

async function migrateLegacyKeyIfNeeded(
  provider: EmbeddingProviderId
): Promise<StoredApiKeyMeta[]> {
  const existingMeta = parseMetaIndex(await rawGetItem(metaIndexStorageKey(provider)));
  if (existingMeta.length > 0) {
    return existingMeta;
  }

  const legacyValue = (await rawGetItem(legacyStorageKey(provider)))?.trim() ?? '';
  if (legacyValue.length === 0) {
    return [];
  }

  const migrated: StoredApiKeyMeta = {
    id: createId(),
    name: 'Default Key',
    createdAt: nowIsoString(),
  };

  await rawSetItem(valueStorageKey(provider, migrated.id), legacyValue);
  await rawSetItem(metaIndexStorageKey(provider), JSON.stringify([migrated]));
  await rawDeleteItem(legacyStorageKey(provider));
  return [migrated];
}

export function isPersistentSecretStorageSupported(): boolean {
  return Platform.OS !== 'web';
}

/**
 * Lists stored API key metadata (no raw secrets) for the given provider, newest first.
 * The first item in the returned list is the currently active key.
 */
export async function listEmbeddingApiKeys(
  provider: EmbeddingProviderId
): Promise<StoredApiKeyMeta[]> {
  const entries = await migrateLegacyKeyIfNeeded(provider);
  return sortLatestFirst(entries);
}

/**
 * Adds a new named API key WITHOUT replacing existing keys.
 * Because the active key is the latest one, the newly added key becomes active immediately.
 * Each secret is stored in its own SecureStore entry to respect OS per-entry size limits.
 */
export async function addEmbeddingApiKey(
  provider: EmbeddingProviderId,
  input: { name: string; apiKey: string }
): Promise<StoredApiKeyMeta[]> {
  const name = input.name.trim().slice(0, MAX_NAME_LENGTH);
  const apiKey = input.apiKey.trim();

  if (name.length === 0) {
    throw new Error('Enter a name for this API key.');
  }
  if (apiKey.length === 0) {
    throw new Error('Enter an API key.');
  }
  if (apiKey.length > MAX_KEY_BYTES) {
    throw new Error('API key is too long to store securely on this device.');
  }

  const existing = await migrateLegacyKeyIfNeeded(provider);
  const newEntry: StoredApiKeyMeta = {
    id: createId(),
    name,
    createdAt: nowIsoString(),
  };

  await rawSetItem(valueStorageKey(provider, newEntry.id), apiKey);
  const updated = [...existing, newEntry];
  await rawSetItem(metaIndexStorageKey(provider), JSON.stringify(updated));

  return sortLatestFirst(updated);
}

/**
 * Removes a single stored API key by ID while keeping all other saved keys intact.
 * Returns the remaining keys sorted newest-first.
 */
export async function deleteEmbeddingApiKeyById(
  provider: EmbeddingProviderId,
  id: string
): Promise<StoredApiKeyMeta[]> {
  const existing = await migrateLegacyKeyIfNeeded(provider);
  const remaining = existing.filter((entry) => entry.id !== id);

  await rawDeleteItem(valueStorageKey(provider, id));
  if (remaining.length === 0) {
    await rawDeleteItem(metaIndexStorageKey(provider));
  } else {
    await rawSetItem(metaIndexStorageKey(provider), JSON.stringify(remaining));
  }

  return sortLatestFirst(remaining);
}

/**
 * Returns the latest (active) stored API key value for the given provider, or `null` if none exist.
 * Never logs or exposes the key in errors.
 */
export async function getEmbeddingApiKey(
  provider: EmbeddingProviderId
): Promise<string | null> {
  const latestFirst = await listEmbeddingApiKeys(provider);
  for (const entry of latestFirst) {
    const value = (await rawGetItem(valueStorageKey(provider, entry.id)))?.trim() ?? '';
    if (value.length > 0) {
      return value;
    }
  }
  return null;
}

/**
 * Returns true if at least one non-empty API key is stored for the given provider.
 */
export async function hasEmbeddingApiKey(
  provider: EmbeddingProviderId
): Promise<boolean> {
  const value = await getEmbeddingApiKey(provider);
  return value !== null && value.length > 0;
}
