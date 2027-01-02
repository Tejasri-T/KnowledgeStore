import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildBackupFilename,
  buildExportFilename,
  buildExportHtml,
  groupExportItemsByCategory,
  serializeBackupPayload,
  summarizeBackupCounts,
} from './export';
import { buildExportDocxBytes, escapeXml } from './export-docx';
import {
  countActiveFilters,
  createEmptyFilters,
  hasActiveFilters,
  resolveEffectiveCategoryIds,
} from './filters';
import { OTHERS_CATEGORY_ID, OTHER_TYPE_ID } from './models';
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

  it('defaults omitted or blank typeId and categoryId to Other / Others', () => {
    const omitted = validateItemInput({ name: 'Quick Note' });
    assert.equal(omitted.valid, true);
    if (omitted.valid) {
      assert.equal(omitted.data.typeId, OTHER_TYPE_ID);
      assert.equal(omitted.data.categoryId, OTHERS_CATEGORY_ID);
    }

    const blank = validateItemInput({
      name: 'Blank Fields',
      typeId: '  ',
      categoryId: null,
    });
    assert.equal(blank.valid, true);
    if (blank.valid) {
      assert.equal(blank.data.typeId, OTHER_TYPE_ID);
      assert.equal(blank.data.categoryId, OTHERS_CATEGORY_ID);
    }
  });

  it('rejects missing required name', () => {
    const result = validateItemInput({
      name: '   ',
      typeId: '',
      categoryId: '  ',
      url: 'example.com',
    });

    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.ok(result.errors.name);
      assert.equal(result.errors.typeId, undefined);
      assert.equal(result.errors.categoryId, undefined);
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

  it('isolates collection filters and prunes deleted category/type/keyword IDs', () => {
    const store = useLibraryStore;
    store.getState().clearFilters();
    store.getState().applyCollectionFilters('col_1', {
      ...createEmptyFilters(),
      categoryIds: ['cat_tech', 'cat_ideas'],
      typeIds: ['type_article'],
      keywordIds: ['kw_1'],
      sort: 'alphabetical',
    });

    // Global Home filters remain untouched
    assert.deepEqual(store.getState().filters.categoryIds, []);

    store.getState().pruneFilterEntityId('category', 'cat_tech');
    store.getState().pruneFilterEntityId('type', 'type_article');
    store.getState().pruneFilterEntityId('keyword', 'kw_1');

    const col1 = store.getState().collectionFiltersById.col_1;
    assert.deepEqual(col1.categoryIds, ['cat_ideas']);
    assert.deepEqual(col1.typeIds, []);
    assert.deepEqual(col1.keywordIds, []);
    assert.equal(col1.sort, 'alphabetical');

    store.getState().removeCollectionFilter('col_1', 'sort');
    assert.equal(
      store.getState().collectionFiltersById.col_1.sort,
      'newest'
    );

    store.getState().clearCollectionFilters('col_1');
    assert.deepEqual(
      store.getState().collectionFiltersById.col_1.categoryIds,
      []
    );

    store.getState().deleteCollectionFilters('col_1');
    assert.equal('col_1' in store.getState().collectionFiltersById, false);
  });
});

describe('export helpers', () => {
  const samplePayload = {
    schemaVersion: 2 as const,
    exportedAt: '2026-12-29T10:00:00.000Z',
    categories: [
      {
        id: 'cat_technology',
        name: 'Technology',
        normalizedName: 'technology',
        description: null,
        parentId: null,
        isPredefined: true,
        isFallback: false,
        sortOrder: 1,
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:00:00.000Z',
      },
      {
        id: 'cat_others',
        name: 'Others',
        normalizedName: 'others',
        description: null,
        parentId: null,
        isPredefined: true,
        isFallback: true,
        sortOrder: 6,
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:00:00.000Z',
      },
      {
        id: 'cat_cooking',
        name: 'Cooking',
        normalizedName: 'cooking',
        description: null,
        parentId: 'cat_others',
        isPredefined: false,
        isFallback: false,
        sortOrder: 7,
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:00:00.000Z',
      },
    ],
    types: [
      {
        id: 'type_article',
        name: 'Article',
        normalizedName: 'article',
        isPredefined: true,
        isFallback: false,
        sortOrder: 1,
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:00:00.000Z',
      },
    ],
    items: [
      {
        id: 'item_1',
        name: 'A & B <Guide>',
        typeId: 'type_article',
        categoryId: 'cat_technology',
        description: 'Line 1\nLine 2 & "quotes"',
        url: 'https://example.com/guide?a=1&b=2',
        keywords: ['docs', 'c++'],
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:30:00.000Z',
      },
      {
        id: 'item_2',
        name: 'Pasta',
        typeId: 'type_article',
        categoryId: 'cat_cooking',
        description: 'Notes\u0000with control char',
        url: 'example.com/no-scheme',
        keywords: [],
        createdAt: '2026-12-29T09:10:00.000Z',
        updatedAt: '2026-12-29T09:10:00.000Z',
      },
    ],
    collections: [
      {
        id: 'col_1',
        name: 'Weekend Watchlist',
        normalizedName: 'weekend watchlist',
        description: 'Movies to catch up on',
        createdAt: '2026-12-29T09:00:00.000Z',
        updatedAt: '2026-12-29T09:05:00.000Z',
      },
    ],
    collectionItems: [
      {
        id: 'ci_1',
        collectionId: 'col_1',
        itemId: 'item_1',
        addedAt: '2026-12-29T09:15:00.000Z',
      },
    ],
    preferences: { theme: 'dark', view_mode: 'list' },
  };

  it('builds backup and document export filenames using local YYYY-MM-DD dates', () => {
    const sampleDate = new Date(2026, 11, 29, 15, 30, 0, 0);
    assert.equal(
      buildBackupFilename(sampleDate),
      'KnowledgeStore_Backup_2026-12-29.json'
    );
    assert.equal(
      buildExportFilename('json', sampleDate),
      'KnowledgeStore_Backup_2026-12-29.json'
    );
    assert.equal(
      buildExportFilename('pdf', sampleDate),
      'KnowledgeStore_Export_2026-12-29.pdf'
    );
    assert.equal(
      buildExportFilename('docx', sampleDate),
      'KnowledgeStore_Export_2026-12-29.docx'
    );
  });

  it('serializes a versioned backup payload to valid formatted JSON', () => {
    const json = serializeBackupPayload(samplePayload);
    assert.equal(json.includes('\n  "schemaVersion": 2'), true);
    assert.deepEqual(JSON.parse(json), samplePayload);
    assert.equal(
      summarizeBackupCounts(samplePayload),
      '2 items · 3 categories · 1 type · 1 collection'
    );
  });

  it('groups items in Main -> Others -> Custom subcategory order', () => {
    const groups = groupExportItemsByCategory(samplePayload);
    assert.deepEqual(
      groups.map((g) => g.title),
      ['Technology', 'Others › Cooking']
    );
    assert.equal(groups[0].isSubcategory, false);
    assert.equal(groups[1].isSubcategory, true);
  });

  it('builds escaped HTML/PDF output with safe hyperlinks only', () => {
    const html = buildExportHtml(samplePayload);
    assert.ok(html.includes('A &amp; B &lt;Guide&gt;'));
    assert.ok(html.includes('Line 1<br />Line 2 &amp; &quot;quotes&quot;'));
    assert.ok(
      html.includes(
        '<a href="https://example.com/guide?a=1&amp;b=2">https://example.com/guide?a=1&amp;b=2</a>'
      )
    );
    // Non-http URL renders as plain text, not an anchor tag.
    assert.equal(html.includes('href="example.com/no-scheme"'), false);
    assert.ok(html.includes('example.com/no-scheme'));

    const emptyHtml = buildExportHtml({ ...samplePayload, items: [] });
    assert.ok(emptyHtml.includes('No saved items yet.'));
  });

  it('builds a valid OOXML DOCX ZIP archive with escaped XML and hyperlinks', () => {
    assert.equal(escapeXml('a<b>&"\'\u0000c'), 'a&lt;b&gt;&amp;&quot;&apos;c');

    const bytes = buildExportDocxBytes(samplePayload);
    // ZIP local file header signature: PK\x03\x04
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    assert.equal(bytes[2], 0x03);
    assert.equal(bytes[3], 0x04);

    // End of central directory signature: PK\x05\x06 near the tail
    const eocdOffset = bytes.length - 22;
    assert.equal(bytes[eocdOffset], 0x50);
    assert.equal(bytes[eocdOffset + 1], 0x4b);
    assert.equal(bytes[eocdOffset + 2], 0x05);
    assert.equal(bytes[eocdOffset + 3], 0x06);

    const text = new TextDecoder('utf-8').decode(bytes);
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/styles.xml',
      'word/document.xml',
    ]) {
      assert.ok(text.includes(part), `Missing DOCX part: ${part}`);
    }

    assert.ok(text.includes('A &amp; B &lt;Guide&gt;'));
    assert.ok(text.includes('Target="https://example.com/guide?a=1&amp;b=2"'));
    assert.equal(text.includes('Target="example.com/no-scheme"'), false);
    assert.ok(text.includes('Noteswith control char'));
  });
});
