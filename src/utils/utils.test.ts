import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  formatDisplayDateKey,
  formatLocalDateKey,
  localDateKeyToDate,
  localDayEndToUtcIso,
  localDayStartToUtcIso,
  parseLocalDateKey,
  validateDateRange,
} from './date';
import {
  buildFtsMatchQuery,
  extractSymbolSearchTerms,
  flattenKeywordsForFts,
  hasSearchText,
  matchesSymbolSearchTerms,
  tokenizeSearchQuery,
} from './fts';
import { normalizeOptionalUrl } from './url';

describe('normalizeOptionalUrl', () => {
  it('turns empty, whitespace, null, and undefined into null', () => {
    assert.equal(normalizeOptionalUrl(''), null);
    assert.equal(normalizeOptionalUrl('   '), null);
    assert.equal(normalizeOptionalUrl(null), null);
    assert.equal(normalizeOptionalUrl(undefined), null);
  });

  it('accepts URLs of any kind and trims outer whitespace', () => {
    assert.equal(
      normalizeOptionalUrl('https://example.com/docs?a=1'),
      'https://example.com/docs?a=1'
    );
    assert.equal(normalizeOptionalUrl('  example.com  '), 'example.com');
    assert.equal(
      normalizeOptionalUrl('ftp://files.local/share'),
      'ftp://files.local/share'
    );
    assert.equal(
      normalizeOptionalUrl('spotify:track:12345'),
      'spotify:track:12345'
    );
    assert.equal(
      normalizeOptionalUrl('file:///home/user/notes.md'),
      'file:///home/user/notes.md'
    );
  });
});

describe('FTS5 sanitizer', () => {
  it('builds safe AND prefix queries for multiple terms', () => {
    assert.equal(
      buildFtsMatchQuery('Python decorators'),
      '"python"* "decorators"*'
    );
    assert.equal(buildFtsMatchQuery('  Pyth   pyth  '), '"pyth"*');
  });

  it('handles special characters and FTS5 operators safely', () => {
    assert.equal(buildFtsMatchQuery('C++'), '"c"*');
    assert.equal(buildFtsMatchQuery('C#'), '"c"*');
    assert.equal(buildFtsMatchQuery('"test"'), '"test"*');
    assert.equal(buildFtsMatchQuery('foo-bar'), '"foo"* "bar"*');
    assert.equal(buildFtsMatchQuery('bread AND butter OR NOT jam'), '"bread"* "and"* "butter"* "or"* "not"* "jam"*');
    assert.equal(buildFtsMatchQuery('a:b (c*d)'), '"a"* "b"* "c"* "d"*');
  });

  it('returns null for empty or punctuation-only input', () => {
    assert.equal(hasSearchText('   '), false);
    assert.equal(hasSearchText('()'), true);
    assert.deepEqual(tokenizeSearchQuery('() --- ***'), []);
    assert.equal(buildFtsMatchQuery('() --- ***'), null);
    assert.equal(buildFtsMatchQuery('   '), null);
  });

  it('flattens keyword names cleanly', () => {
    assert.equal(
      flattenKeywordsForFts(['  python ', '', 'sqlite', 'offline  ']),
      'python sqlite offline'
    );
  });

  it('extracts and matches symbol-bearing search terms case-insensitively', () => {
    assert.deepEqual(extractSymbolSearchTerms('C++'), ['c++']);
    assert.deepEqual(extractSymbolSearchTerms('C#'), ['c#']);
    assert.deepEqual(extractSymbolSearchTerms('("C++"), C# basics'), ['c++', 'c#']);
    assert.deepEqual(extractSymbolSearchTerms('"test"'), []);
    assert.deepEqual(extractSymbolSearchTerms('foo-bar .NET'), ['foo-bar', '.net']);
    assert.deepEqual(extractSymbolSearchTerms('a +++ b'), []);
    assert.equal(
      matchesSymbolSearchTerms(['c++'], ['Learn C', 'Plain guide']),
      false
    );
    assert.equal(
      matchesSymbolSearchTerms(['c++'], ['Learn C', 'C++20 templates']),
      true
    );
    assert.equal(
      matchesSymbolSearchTerms(['c++'], ['C', '++']),
      false
    );
  });
});

describe('date range utilities', () => {
  it('validates strict local YYYY-MM-DD dates', () => {
    assert.deepEqual(parseLocalDateKey('2026-12-29'), {
      year: 2026,
      month: 12,
      day: 29,
    });
    assert.equal(parseLocalDateKey('2026-02-30'), null);
    assert.equal(parseLocalDateKey('29-12-2026'), null);
  });

  it('converts local day boundaries inclusively to UTC ISO strings', () => {
    const start = new Date(localDayStartToUtcIso('2026-06-15'));
    const end = new Date(localDayEndToUtcIso('2026-06-15'));

    assert.equal(formatLocalDateKey(start), '2026-06-15');
    assert.equal(start.getHours(), 0);
    assert.equal(start.getMinutes(), 0);
    assert.equal(start.getSeconds(), 0);
    assert.equal(start.getMilliseconds(), 0);

    assert.equal(formatLocalDateKey(end), '2026-06-15');
    assert.equal(end.getHours(), 23);
    assert.equal(end.getMinutes(), 59);
    assert.equal(end.getSeconds(), 59);
    assert.equal(end.getMilliseconds(), 999);
    assert.ok(start.getTime() < end.getTime());
  });

  it('validates from <= to ordering', () => {
    assert.deepEqual(validateDateRange(null, null), { valid: true });
    assert.deepEqual(validateDateRange('2026-01-10', '2026-01-10'), {
      valid: true,
    });
    assert.deepEqual(validateDateRange('2026-01-10', '2026-01-20'), {
      valid: true,
    });
    assert.equal(validateDateRange('2026-01-21', '2026-01-20').valid, false);
    assert.equal(validateDateRange('2026-02-30', null).valid, false);
  });

  it('converts local date keys to noon Dates and formats them safely', () => {
    const date = localDateKeyToDate('2026-06-15');
    assert.ok(date !== null);
    assert.equal(formatLocalDateKey(date), '2026-06-15');
    assert.equal(date.getHours(), 12);
    assert.equal(localDateKeyToDate('2026-02-30'), null);
    assert.ok(formatDisplayDateKey('2026-06-15').length > 0);
    assert.equal(formatDisplayDateKey('bad-date'), 'bad-date');
  });
});
