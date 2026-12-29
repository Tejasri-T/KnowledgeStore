/**
 * Returns the current UTC timestamp formatted as an ISO-8601 string.
 */
export function nowIsoString(): string {
  return new Date().toISOString();
}
