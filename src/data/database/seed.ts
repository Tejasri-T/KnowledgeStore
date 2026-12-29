import {
  normalizeName,
  OTHERS_CATEGORY_ID,
  OTHER_TYPE_ID,
} from '@/domain/models';
import { nowIsoString } from '@/utils/date';
import type { DatabaseExecutor } from './executor';

type CategorySeed = {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  isPredefined: 0 | 1;
  isFallback: 0 | 1;
  sortOrder: number;
};

type TypeSeed = {
  id: string;
  name: string;
  isPredefined: 0 | 1;
  isFallback: 0 | 1;
  sortOrder: number;
};

export const PREDEFINED_CATEGORIES: readonly CategorySeed[] = [
  {
    id: 'cat_technology',
    name: 'Technology',
    description: 'Software, tools, programming, gadgets, and tech resources.',
    parentId: null,
    isPredefined: 1,
    isFallback: 0,
    sortOrder: 1,
  },
  {
    id: 'cat_entertainment',
    name: 'Entertainment',
    description: 'Movies, series, anime, games, and leisure picks.',
    parentId: null,
    isPredefined: 1,
    isFallback: 0,
    sortOrder: 2,
  },
  {
    id: 'cat_education_learning',
    name: 'Education & Learning',
    description: 'Courses, tutorials, guides, research, and study notes.',
    parentId: null,
    isPredefined: 1,
    isFallback: 0,
    sortOrder: 3,
  },
  {
    id: 'cat_lifestyle',
    name: 'Lifestyle',
    description: 'Health, habits, travel, productivity, and everyday finds.',
    parentId: null,
    isPredefined: 1,
    isFallback: 0,
    sortOrder: 4,
  },
  {
    id: 'cat_ideas',
    name: 'Ideas',
    description: 'Creative sparks, projects, plans, and future thoughts.',
    parentId: null,
    isPredefined: 1,
    isFallback: 0,
    sortOrder: 5,
  },
  {
    id: OTHERS_CATEGORY_ID,
    name: 'Others',
    description: 'General fallback and parent for custom categories.',
    parentId: null,
    isPredefined: 1,
    isFallback: 1,
    sortOrder: 6,
  },
];

export const PREDEFINED_TYPES: readonly TypeSeed[] = [
  { id: 'type_website', name: 'Website', isPredefined: 1, isFallback: 0, sortOrder: 1 },
  { id: 'type_movie', name: 'Movie', isPredefined: 1, isFallback: 0, sortOrder: 2 },
  { id: 'type_series', name: 'Series', isPredefined: 1, isFallback: 0, sortOrder: 3 },
  { id: 'type_anime', name: 'Anime', isPredefined: 1, isFallback: 0, sortOrder: 4 },
  { id: 'type_game', name: 'Game', isPredefined: 1, isFallback: 0, sortOrder: 5 },
  { id: 'type_reel', name: 'Reel', isPredefined: 1, isFallback: 0, sortOrder: 6 },
  { id: 'type_video', name: 'Video', isPredefined: 1, isFallback: 0, sortOrder: 7 },
  { id: 'type_article', name: 'Article', isPredefined: 1, isFallback: 0, sortOrder: 8 },
  { id: 'type_idea', name: 'Idea', isPredefined: 1, isFallback: 0, sortOrder: 9 },
  { id: 'type_note', name: 'Note', isPredefined: 1, isFallback: 0, sortOrder: 10 },
  { id: OTHER_TYPE_ID, name: 'Other', isPredefined: 1, isFallback: 1, sortOrder: 11 },
];

/**
 * Inserts predefined categories and types idempotently using `INSERT OR IGNORE`.
 * Called inside the v1 migration transaction so user-deleted or renamed
 * non-fallback predefined entries are never resurrected on subsequent app launches.
 */
export async function seedPredefinedData(
  executor: DatabaseExecutor,
  timestamp: string = nowIsoString()
): Promise<void> {
  for (const category of PREDEFINED_CATEGORIES) {
    await executor.run(
      `INSERT OR IGNORE INTO categories (
        id,
        name,
        normalized_name,
        description,
        parent_id,
        is_predefined,
        is_fallback,
        sort_order,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        category.id,
        category.name,
        normalizeName(category.name),
        category.description,
        category.parentId,
        category.isPredefined,
        category.isFallback,
        category.sortOrder,
        timestamp,
        timestamp,
      ]
    );
  }

  for (const itemType of PREDEFINED_TYPES) {
    await executor.run(
      `INSERT OR IGNORE INTO types (
        id,
        name,
        normalized_name,
        is_predefined,
        is_fallback,
        sort_order,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      [
        itemType.id,
        itemType.name,
        normalizeName(itemType.name),
        itemType.isPredefined,
        itemType.isFallback,
        itemType.sortOrder,
        timestamp,
        timestamp,
      ]
    );
  }
}
