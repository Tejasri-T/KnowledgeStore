import * as Crypto from 'expo-crypto';

/**
 * Generates a stable UUID v4 identifier for user-created database records.
 */
export function createId(): string {
  return Crypto.randomUUID();
}
