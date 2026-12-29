import { StyleSheet, View } from 'react-native';

import { Chip } from '@/components';
import {
  DEFAULT_SORT_OPTION,
  type ItemFilters,
  type SortOption,
} from '@/domain/filters';
import { useTheme } from '@/hooks/use-theme';
import type { RemovableFilterKind } from '@/store/library-store';
import { formatDisplayDateKey } from '@/utils/date';

export type ActiveFilterLabels = {
  categories: ReadonlyMap<string, string>;
  types: ReadonlyMap<string, string>;
  keywords: ReadonlyMap<string, string>;
};

export type ActiveFilterChip = {
  key: string;
  label: string;
  kind: RemovableFilterKind;
  id?: string;
  removeAccessibilityLabel: string;
};

const SORT_LABELS: Record<SortOption, string> = {
  newest: 'Newest',
  oldest: 'Oldest',
  alphabetical: 'A–Z',
};

/**
 * Builds the ordered list of removable filter chips reflecting currently applied filters.
 */
export function buildActiveFilterChips(
  filters: ItemFilters,
  labels: ActiveFilterLabels
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  for (const id of filters.categoryIds) {
    const name = labels.categories.get(id) ?? 'Category';
    chips.push({
      key: `cat:${id}`,
      label: `Cat: ${name}`,
      kind: 'category',
      id,
      removeAccessibilityLabel: `Remove category filter ${name}`,
    });
  }

  for (const id of filters.typeIds) {
    const name = labels.types.get(id) ?? 'Type';
    chips.push({
      key: `type:${id}`,
      label: `Type: ${name}`,
      kind: 'type',
      id,
      removeAccessibilityLabel: `Remove type filter ${name}`,
    });
  }

  for (const id of filters.keywordIds) {
    const name = labels.keywords.get(id) ?? 'Keyword';
    chips.push({
      key: `kw:${id}`,
      label: `#${name}`,
      kind: 'keyword',
      id,
      removeAccessibilityLabel: `Remove keyword filter ${name}`,
    });
  }

  if (filters.dateFrom !== null && filters.dateTo !== null) {
    const fromLabel = formatDisplayDateKey(filters.dateFrom);
    const toLabel = formatDisplayDateKey(filters.dateTo);
    const label =
      filters.dateFrom === filters.dateTo
        ? fromLabel
        : `${fromLabel} – ${toLabel}`;
    chips.push({
      key: 'dateRange',
      label,
      kind: 'dateRange',
      removeAccessibilityLabel: `Remove date range filter ${label}`,
    });
  } else if (filters.dateFrom !== null) {
    const fromLabel = formatDisplayDateKey(filters.dateFrom);
    chips.push({
      key: 'dateFrom',
      label: `From ${fromLabel}`,
      kind: 'dateFrom',
      removeAccessibilityLabel: `Remove start date filter ${fromLabel}`,
    });
  } else if (filters.dateTo !== null) {
    const toLabel = formatDisplayDateKey(filters.dateTo);
    chips.push({
      key: 'dateTo',
      label: `Until ${toLabel}`,
      kind: 'dateTo',
      removeAccessibilityLabel: `Remove end date filter ${toLabel}`,
    });
  }

  if (filters.sort !== DEFAULT_SORT_OPTION) {
    const sortLabel = SORT_LABELS[filters.sort];
    chips.push({
      key: 'sort',
      label: `Sort: ${sortLabel}`,
      kind: 'sort',
      removeAccessibilityLabel: `Reset sort filter (${sortLabel}) to newest`,
    });
  }

  return chips;
}

export type ActiveFiltersBarProps = {
  chips: readonly ActiveFilterChip[];
  onRemoveChip: (kind: RemovableFilterKind, id?: string) => void;
  onClearAll: () => void;
};

export function ActiveFiltersBar({
  chips,
  onRemoveChip,
  onClearAll,
}: ActiveFiltersBarProps) {
  const { borderWidth, colors, spacing } = useTheme();

  if (chips.length === 0) {
    return null;
  }

  return (
    <View
      style={[
        styles.wrapper,
        {
          borderBottomWidth: borderWidth.hairline,
          borderBottomColor: colors.border,
          backgroundColor: colors.background,
        },
      ]}
    >
      <View
        style={[
          styles.chipWrap,
          {
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            gap: spacing.sm,
          },
        ]}
      >
        {chips.map((chip) => (
          <Chip
            key={chip.key}
            label={chip.label}
            variant="accent"
            size="sm"
            onRemove={() => onRemoveChip(chip.kind, chip.id)}
            removeAccessibilityLabel={chip.removeAccessibilityLabel}
          />
        ))}
        {chips.length > 1 ? (
          <Chip
            label="Clear all"
            variant="filter"
            size="sm"
            onPress={onClearAll}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {},
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
});
