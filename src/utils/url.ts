/**
 * Trims an optional URL/link value without restricting its scheme or format.
 * Returns `null` when empty or whitespace-only.
 */
export function normalizeOptionalUrl(
  rawValue: string | null | undefined
): string | null {
  const trimmed = rawValue?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}
