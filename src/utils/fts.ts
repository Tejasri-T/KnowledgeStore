const TOKEN_PATTERN = /[\p{L}\p{N}_]+/gu;

/**
 * Extracts lowercased word/number tokens aligned with SQLite FTS5 `unicode61`.
 * Strips quotes and FTS5 operator syntax (`"`, `-`, `*`, `(`, `)`, `:`, `+`, `#`, etc.).
 */
export function tokenizeSearchQuery(rawQuery: string): string[] {
  const matches = rawQuery.toLowerCase().match(TOKEN_PATTERN);
  if (!matches) {
    return [];
  }

  const seen = new Set<string>();
  const tokens: string[] = [];

  for (const token of matches) {
    if (!seen.has(token)) {
      seen.add(token);
      tokens.push(token);
    }
  }

  return tokens;
}

/**
 * Returns true when the user typed any non-whitespace search input.
 */
export function hasSearchText(rawQuery: string | null | undefined): boolean {
  return (rawQuery?.trim().length ?? 0) > 0;
}

/**
 * Converts free-form user text into a safe FTS5 AND prefix query string.
 * Quoting each token ensures words like `AND`, `OR`, `NOT`, or `NEAR`
 * are treated as literal prefix terms rather than FTS5 operators.
 *
 * Returns `null` if the input contains no searchable tokens.
 */
export function buildFtsMatchQuery(rawQuery: string): string | null {
  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) {
    return null;
  }

  return tokens.map((token) => `"${token}"*`).join(' ');
}

/**
 * Flattens keyword display names into the space-separated text stored in `items_fts`.
 */
export function flattenKeywordsForFts(keywordNames: readonly string[]): string {
  return keywordNames
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
    .join(' ');
}
