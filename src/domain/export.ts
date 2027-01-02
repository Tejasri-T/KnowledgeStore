import type { ExportPayload } from '@/data/repositories/types';
import { OTHERS_CATEGORY_ID } from '@/domain/models';
import { lightColors } from '@/theme/colors';
import { formatDisplayDateTime, formatLocalDateKey } from '@/utils/date';

export const BACKUP_FILE_PREFIX = 'KnowledgeStore_Backup_';
export const EXPORT_FILE_PREFIX = 'KnowledgeStore_Export_';
export const BACKUP_MIME_TYPE = 'application/json';
export const BACKUP_UTI = 'public.json';

export type ExportFormat = 'json' | 'pdf' | 'docx';

export const EXPORT_FORMAT_META: Record<
  ExportFormat,
  {
    label: string;
    extension: string;
    mimeType: string;
    uti: string;
    dialogTitle: string;
  }
> = {
  json: {
    label: 'JSON',
    extension: 'json',
    mimeType: BACKUP_MIME_TYPE,
    uti: BACKUP_UTI,
    dialogTitle: 'Export KnowledgeStore Backup (JSON)',
  },
  pdf: {
    label: 'PDF',
    extension: 'pdf',
    mimeType: 'application/pdf',
    uti: 'com.adobe.pdf',
    dialogTitle: 'Export KnowledgeStore Library (PDF)',
  },
  docx: {
    label: 'DOCX',
    extension: 'docx',
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    uti: 'org.openxmlformats.wordprocessingml.document',
    dialogTitle: 'Export KnowledgeStore Library (DOCX)',
  },
};

/**
 * Generates the versioned JSON backup filename in local calendar time:
 * `KnowledgeStore_Backup_YYYY-MM-DD.json`.
 */
export function buildBackupFilename(date: Date = new Date()): string {
  return `${BACKUP_FILE_PREFIX}${formatLocalDateKey(date)}.json`;
}

/**
 * Generates the export filename for the chosen format in local calendar time.
 */
export function buildExportFilename(
  format: ExportFormat,
  date: Date = new Date()
): string {
  if (format === 'json') {
    return buildBackupFilename(date);
  }
  const meta = EXPORT_FORMAT_META[format];
  return `${EXPORT_FILE_PREFIX}${formatLocalDateKey(date)}.${meta.extension}`;
}

/**
 * Serializes a versioned backup payload to formatted UTF-8 JSON.
 */
export function serializeBackupPayload(payload: ExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

export type BackupCountSummary = {
  items: number;
  categories: number;
  types: number;
  collections?: number;
};

/**
 * Formats item, category, type, and optional collection counts into a concise backup summary string.
 */
export function formatBackupSummary(counts: BackupCountSummary): string {
  const itemLabel = counts.items === 1 ? 'item' : 'items';
  const categoryLabel = counts.categories === 1 ? 'category' : 'categories';
  const typeLabel = counts.types === 1 ? 'type' : 'types';

  const parts = [
    `${counts.items} ${itemLabel}`,
    `${counts.categories} ${categoryLabel}`,
    `${counts.types} ${typeLabel}`,
  ];

  if (typeof counts.collections === 'number') {
    const collectionLabel =
      counts.collections === 1 ? 'collection' : 'collections';
    parts.push(`${counts.collections} ${collectionLabel}`);
  }

  return parts.join(' · ');
}

/**
 * Returns a concise summary of what is contained in a backup payload.
 */
export function summarizeBackupCounts(payload: {
  items: readonly unknown[];
  categories: readonly unknown[];
  types: readonly unknown[];
  collections?: readonly unknown[];
}): string {
  return formatBackupSummary({
    items: payload.items.length,
    categories: payload.categories.length,
    types: payload.types.length,
    collections: payload.collections?.length,
  });
}

export type ExportDocumentItem = {
  id: string;
  name: string;
  typeName: string;
  description: string | null;
  url: string | null;
  keywords: string[];
  createdAt: string;
  updatedAt: string;
};

export type ExportCategoryGroup = {
  id: string;
  title: string;
  isSubcategory: boolean;
  items: ExportDocumentItem[];
};

/**
 * Returns true only for safe `http://` or `https://` URLs suitable for document hyperlinks.
 */
export function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) {
    return false;
  }
  return /^https?:\/\/\S+$/i.test(url.trim());
}

/**
 * Groups items by category in the same hierarchy as the app:
 * Main categories → Others → Custom subcategories (Others › Name).
 * Only groups with at least one item are returned.
 */
export function groupExportItemsByCategory(
  payload: ExportPayload
): ExportCategoryGroup[] {
  const typeMap = new Map(payload.types.map((t) => [t.id, t.name]));
  const categoryMap = new Map(payload.categories.map((c) => [c.id, c]));
  const itemsByCategory = new Map<string, ExportDocumentItem[]>();

  for (const item of payload.items) {
    const mapped: ExportDocumentItem = {
      id: item.id,
      name: item.name,
      typeName: typeMap.get(item.typeId) ?? 'Other',
      description: item.description,
      url: item.url,
      keywords: item.keywords,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };

    const existing = itemsByCategory.get(item.categoryId);
    if (existing) {
      existing.push(mapped);
    } else {
      itemsByCategory.set(item.categoryId, [mapped]);
    }
  }

  const orderedGroups: ExportCategoryGroup[] = [];
  const mainCategories = payload.categories.filter(
    (c) => c.parentId === null && c.id !== OTHERS_CATEGORY_ID
  );
  const othersCategory = categoryMap.get(OTHERS_CATEGORY_ID);
  const customSubcategories = payload.categories.filter(
    (c) => c.parentId === OTHERS_CATEGORY_ID
  );

  const pushGroup = (id: string, title: string, isSubcategory: boolean) => {
    const items = itemsByCategory.get(id);
    if (!items || items.length === 0) {
      return;
    }
    orderedGroups.push({
      id,
      title,
      isSubcategory,
      items: [...items].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
        a.id.localeCompare(b.id)
      ),
    });
    itemsByCategory.delete(id);
  };

  for (const category of mainCategories) {
    pushGroup(category.id, category.name, false);
  }
  if (othersCategory) {
    pushGroup(othersCategory.id, othersCategory.name, false);
  }
  for (const subcategory of customSubcategories) {
    const parentLabel = othersCategory?.name ?? 'Others';
    pushGroup(subcategory.id, `${parentLabel} › ${subcategory.name}`, true);
  }

  // Defensive fallback for any category IDs not present in the category list.
  for (const [categoryId, items] of itemsByCategory.entries()) {
    if (items.length > 0) {
      orderedGroups.push({
        id: categoryId,
        title: categoryMap.get(categoryId)?.name ?? 'Uncategorized',
        isSubcategory: false,
        items,
      });
    }
  }

  return orderedGroups;
}

/**
 * Escapes HTML special characters for safe embedding inside generated HTML/PDF documents.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds a print-ready HTML document formatted for PDF export via `expo-print`.
 */
export function buildExportHtml(payload: ExportPayload): string {
  const groups = groupExportItemsByCategory(payload);
  const summary = summarizeBackupCounts(payload);
  const exportedLabel = formatDisplayDateTime(payload.exportedAt);

  const sectionsHtml =
    groups.length === 0
      ? `<div class="empty-state">No saved items yet.</div>`
      : groups
          .map((group) => {
            const countText =
              group.items.length === 1
                ? '1 item'
                : `${group.items.length} items`;

            const cardsHtml = group.items
              .map((item) => {
                const descriptionHtml = item.description
                  ? `<p class="item-description">${escapeHtml(item.description).replace(/\n/g, '<br />')}</p>`
                  : '';

                const urlHtml = item.url
                  ? isSafeHttpUrl(item.url)
                    ? `<p class="item-url"><a href="${escapeHtml(item.url)}">${escapeHtml(item.url)}</a></p>`
                    : `<p class="item-url plain">${escapeHtml(item.url)}</p>`
                  : '';

                const keywordsHtml =
                  item.keywords.length > 0
                    ? `<div class="keywords">${item.keywords
                        .map((kw) => `<span class="keyword">${escapeHtml(kw)}</span>`)
                        .join('')}</div>`
                    : '';

                return `
                  <article class="item-card">
                    <div class="item-header">
                      <h3 class="item-name">${escapeHtml(item.name)}</h3>
                      <span class="type-badge">${escapeHtml(item.typeName)}</span>
                    </div>
                    ${descriptionHtml}
                    ${urlHtml}
                    ${keywordsHtml}
                    <p class="item-meta">Created ${escapeHtml(formatDisplayDateTime(item.createdAt))} · Updated ${escapeHtml(formatDisplayDateTime(item.updatedAt))}</p>
                  </article>
                `;
              })
              .join('\n');

            return `
              <section class="category-section">
                <div class="category-header">
                  <h2 class="category-title">${escapeHtml(group.title)}</h2>
                  <span class="category-count">${escapeHtml(countText)}</span>
                </div>
                ${cardsHtml}
              </section>
            `;
          })
          .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>KnowledgeStore Library Export</title>
    <style>
      @page {
        margin: 18mm 14mm;
      }
      * {
        box-sizing: border-box;
      }
      body {
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: ${lightColors.text};
        background: ${lightColors.surface};
        font-size: 11px;
        line-height: 1.45;
      }
      .doc-header {
        border-bottom: 2px solid ${lightColors.borderStrong};
        padding-bottom: 12px;
        margin-bottom: 20px;
      }
      .doc-title {
        margin: 0 0 4px 0;
        font-family: Georgia, serif;
        font-size: 24px;
        line-height: 1.2;
        color: ${lightColors.text};
      }
      .doc-subtitle {
        margin: 0;
        color: ${lightColors.accentText};
        font-weight: 600;
        font-size: 11px;
      }
      .doc-meta {
        margin: 4px 0 0 0;
        color: ${lightColors.textMuted};
        font-size: 10px;
      }
      .category-section {
        margin-bottom: 20px;
      }
      .category-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        border-bottom: 1px solid ${lightColors.border};
        padding-bottom: 4px;
        margin-bottom: 10px;
        break-after: avoid;
      }
      .category-title {
        margin: 0;
        font-family: Georgia, serif;
        font-size: 15px;
        color: ${lightColors.accentText};
      }
      .category-count {
        font-size: 10px;
        color: ${lightColors.textMuted};
      }
      .item-card {
        border: 1px solid ${lightColors.border};
        border-left: 3px solid ${lightColors.accent};
        border-radius: 6px;
        background: ${lightColors.background};
        padding: 9px 12px;
        margin-bottom: 8px;
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .item-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .item-name {
        margin: 0;
        font-size: 12.5px;
        font-weight: 700;
        color: ${lightColors.text};
      }
      .type-badge {
        flex-shrink: 0;
        display: inline-block;
        padding: 2px 7px;
        border-radius: 999px;
        background: ${lightColors.accentSoft};
        color: ${lightColors.accentText};
        font-size: 9px;
        font-weight: 600;
      }
      .item-description {
        margin: 5px 0 0 0;
        color: ${lightColors.textSecondary};
        font-size: 10.5px;
      }
      .item-url {
        margin: 4px 0 0 0;
        font-size: 10px;
        word-break: break-all;
      }
      .item-url a {
        color: ${lightColors.accent};
        text-decoration: underline;
      }
      .item-url.plain {
        color: ${lightColors.textSecondary};
      }
      .keywords {
        margin-top: 6px;
      }
      .keyword {
        display: inline-block;
        margin: 0 4px 3px 0;
        padding: 1px 6px;
        border-radius: 999px;
        background: ${lightColors.surfaceSubtle};
        border: 1px solid ${lightColors.border};
        color: ${lightColors.textSecondary};
        font-size: 9px;
      }
      .item-meta {
        margin: 6px 0 0 0;
        font-size: 9px;
        color: ${lightColors.textMuted};
      }
      .empty-state {
        padding: 24px;
        text-align: center;
        border: 1px dashed ${lightColors.border};
        border-radius: 8px;
        color: ${lightColors.textMuted};
      }
    </style>
  </head>
  <body>
    <header class="doc-header">
      <h1 class="doc-title">KnowledgeStore Library</h1>
      <p class="doc-subtitle">${escapeHtml(summary)}</p>
      <p class="doc-meta">Exported ${escapeHtml(exportedLabel)} · Schema v${payload.schemaVersion}</p>
    </header>
    ${sectionsHtml}
  </body>
</html>`;
}
