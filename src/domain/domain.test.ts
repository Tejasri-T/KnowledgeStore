import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  countActiveFilters,
  createEmptyFilters,
  hasActiveFilters,
  resolveEffectiveCategoryIds,
} from './filters';
import { normalizeKeywords, validateItemInput } from './validation';
import { useLibraryStore } from '@/store/library-store';

describe('normalizeKeywords', () => {
  it('trims, drops empties, and deduplicates case-insensitively', () => {
    assert.deepEqual(
      normalizeKeywords([' Python ', '', 'python', 'SQLite', '  ', 'sqlite', 'Offline']),
      [
        { name: 'Python', normalizedName: 'python' },
        { name: 'SQLite', normalizedName: 'sqlite' },
        { name: 'Offline', normalizedName: 'offline' },
      ]
    );
  });
});

describe('validateItemInput', () => {
  it('accepts valid minimal and full inputs', () => {
    const result = validateItemInput({
      name: '  Guide  ',
      typeId: 'type_article',
      categoryId: 'cat_technology',
      description: '  Helpful guide  ',
      url: 'https://example.com/guide',
      keywords: ['Docs', 'docs', 'Guide'],
    });

    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.data.name, 'Guide');
      assert.equal(result.data.description, 'Helpful guide');
      assert.equal(result.data.url, 'https://example.com/guide');
      assert.equal(result.data.keywords.length, 2);
    }
  });

  it('accepts URLs of any kind without scheme validation', () => {
    const result = validateItemInput({
      name: 'Deep Link',
      typeId: 'type_website',
      categoryId: 'cat_technology',
      url: '  example.com/path  ',
    });

    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.data.url, 'example.com/path');
    }
  });

  it('rejects missing required fields', () => {
    const result = validateItemInput({
      name: '   ',
      typeId: '',
      categoryId: '  ',
      url: 'example.com',
    });

    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.ok(result.errors.name);
      assert.ok(result.errors.typeId);
      assert.ok(result.errors.categoryId);
    }
  });
});

describe('filter helpers & libraryStore', () => {
  it('overrides sidebar category when advanced filter categories are applied', () => {
    assert.deepEqual(
      resolveEffectiveCategoryIds('cat_technology', ['cat_entertainment']),
      ['cat_entertainment']
    );
    assert.deepEqual(resolveEffectiveCategoryIds('cat_technology', []), [
      'cat_technology',
    ]);
    assert.equal(resolveEffectiveCategoryIds(null, []), null);
  });

  it('counts active filters accurately', () => {
    const empty = createEmptyFilters();
    assert.equal(hasActiveFilters(empty), false);
    assert.equal(countActiveFilters(empty), 0);

    const active = {
      categoryIds: ['cat_technology'],
      typeIds: ['type_article', 'type_video'],
      keywordIds: [],
      dateFrom: '2026-01-01',
      dateTo: null,
      sort: 'alphabetical' as const,
    };
    assert.equal(hasActiveFilters(active), true);
    assert.equal(countActiveFilters(active), 5);
  });

  it('coordinates sidebar override, filter removal, and dataVersion cleanly', () => {
    const store = useLibraryStore;
    store.getState().clearFilters();
    store.getState().setSelectedCategory('cat_technology');
    const initialVersion = store.getState().dataVersion;

    store.getState().applyFilters({
      ...createEmptyFilters(),
      categoryIds: ['cat_entertainment'],
      typeIds: ['type_movie'],
    });

    assert.equal(store.getState().selectedCategoryId, null);
    assert.deepEqual(store.getState().filters.categoryIds, ['cat_entertainment']);

    store.getState().removeFilter('type', 'type_movie');
    assert.deepEqual(store.getState().filters.typeIds, []);

    // Clearing filters restores the overridden sidebar category.
    store.getState().clearFilters();
    assert.equal(store.getState().selectedCategoryId, 'cat_technology');

    // Removing the last category filter chip also restores the previous category & Others scope.
    store.getState().setSelectedCategory('cat_others');
    store.getState().setOthersScope('direct');
    store.getState().applyFilters({
      ...createEmptyFilters(),
      categoryIds: ['cat_entertainment'],
    });
    assert.equal(store.getState().selectedCategoryId, null);

    store.getState().applyFilters({
      ...createEmptyFilters(),
      categoryIds: ['cat_ideas'],
    });
    store.getState().removeFilter('category', 'cat_ideas');
    assert.equal(store.getState().selectedCategoryId, 'cat_others');
    assert.equal(store.getState().othersScope, 'direct');

    // Explicitly navigating in the sidebar drops any saved override.
    store.getState().applyFilters({
      ...createEmptyFilters(),
      categoryIds: ['cat_entertainment'],
    });
    store.getState().setSelectedCategory('cat_ideas');
    store.getState().clearFilters();
    assert.equal(store.getState().selectedCategoryId, 'cat_ideas');

    store.getState().bumpDataVersion();
    assert.equal(store.getState().dataVersion, initialVersion + 1);
  });
});
