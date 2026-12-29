const TOKEN_PATTERN = /[\p{L}\p{N}_]+/gu;
const EDGE_WRAPPER_PATTERN = /^["'()\[\]{},;]+|["'()\[\]{},;]+$/g;
const HAS_WORD_CHAR_PATTERN = /[\p{L}\p{N}_]/u;
const HAS_SYMBOL_CHAR_PATTERN = /[^\p{L}\p{N}_]/u;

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
 * Extracts lowercased whitespace-delimited raw terms that contain at least one
 * non-alphanumeric symbol (e.g. `c++`, `c#`, `foo-bar`, `.net`) after stripping
 * outer query wrapper punctuation (`"`, `'`, parens, brackets, commas, semicolons).
 * Used as a post-filter after FTS5 candidate lookup because `unicode61` drops symbols.
 */
export function extractSymbolSearchTerms(rawQuery: string): string[] {
  const parts = rawQuery.trim().split(/\s+/);
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const part of parts) {
    const cleaned = part.replace(EDGE_WRAPPER_PATTERN, '').toLowerCase();
    if (
      cleaned.length > 0 &&
      HAS_WORD_CHAR_PATTERN.test(cleaned) &&
      HAS_SYMBOL_CHAR_PATTERN.test(cleaned) &&
      !seen.has(cleaned)
    ) {
      seen.add(cleaned);
      terms.push(cleaned);
    }
  }

  return terms;
}

/**
 * Checks whether every symbol-bearing search term appears as a case-insensitive
 * substring in at least one of the provided searchable fields.
 */
export function matchesSymbolSearchTerms(
  symbolTerms: readonly string[],
  fields: readonly string[]
): boolean {
  if (symbolTerms.length === 0) {
    return true;
  }

  const normalizedFields = fields.map((field) => field.toLowerCase());
  return symbolTerms.every((term) =>
    normalizedFields.some((field) => field.includes(term))
  );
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
