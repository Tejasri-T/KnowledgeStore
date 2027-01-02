import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, {
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AppButton,
  AppInput,
  AppText,
  Chip,
  ErrorState,
} from '@/components';
import { getRepositories } from '@/data/repositories';
import {
  cloneFilters,
  countActiveFilters,
  createEmptyFilters,
  type ItemFilters,
  type SortOption,
} from '@/domain/filters';
import {
  OTHERS_CATEGORY_ID,
  type Category,
  type ItemType,
  type Keyword,
} from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';
import { useLibraryStore } from '@/store/library-store';
import {
  formatDisplayDateKey,
  formatLocalDateKey,
  localDateKeyToDate,
  validateDateRange,
} from '@/utils/date';
import { KeywordPickerSheet } from './keyword-picker-sheet';

type LoadStatus = 'loading' | 'ready' | 'error';
type DatePickerTarget = 'from' | 'to';

const PREVIEW_KEYWORD_LIMIT = 6;

const SORT_OPTIONS: readonly { value: SortOption; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'alphabetical', label: 'Alphabetical' },
];

function toggleSelection(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Could not load filter options from local storage.';
}

type FilterSectionProps = {
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  children: ReactNode;
};

function FilterSection({
  title,
  subtitle,
  headerRight,
  children,
}: FilterSectionProps) {
  const { borderWidth, colors, radius, spacing } = useTheme();

  return (
    <View
      style={[
        styles.sectionCard,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderWidth: borderWidth.hairline,
          borderRadius: radius.lg,
          padding: spacing.lg,
          gap: spacing.md,
        },
      ]}
    >
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleGroup}>
          <AppText variant="subheading">{title}</AppText>
          {subtitle ? (
            <AppText variant="caption" color="textMuted">
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {headerRight}
      </View>
      {children}
    </View>
  );
}

type DateFieldButtonProps = {
  label: string;
  value: string | null;
  hasError: boolean;
  onPress: () => void;
  onClear: () => void;
};

function DateFieldButton({
  label,
  value,
  hasError,
  onPress,
  onClear,
}: DateFieldButtonProps) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();

  return (
    <View style={styles.dateFieldWrapper}>
      <AppText
        variant="label"
        color="textSecondary"
        style={{ marginBottom: spacing.xs }}
      >
        {label}
      </AppText>
      <View
        style={[
          styles.dateFieldRow,
          {
            minHeight: touchTarget.min,
            borderRadius: radius.md,
            borderCurve: 'continuous',
            borderWidth: hasError ? borderWidth.focus : borderWidth.crisp,
            borderColor: hasError ? colors.danger : colors.borderStrong,
            backgroundColor: colors.background,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            value
              ? `${label} date: ${formatDisplayDateKey(value)}. Tap to change`
              : `Select ${label.toLowerCase()} date`
          }
          onPress={onPress}
          style={({ pressed }) => [
            styles.datePressable,
            {
              paddingHorizontal: spacing.md,
              gap: spacing.sm,
              opacity: pressed ? 0.65 : 1,
            },
          ]}
        >
          <Ionicons
            name="calendar-outline"
            size={18}
            color={value ? colors.accentText : colors.textMuted}
            accessible={false}
          />
          <AppText
            variant="body"
            color={value ? 'text' : 'textMuted'}
            numberOfLines={1}
            style={styles.flexOne}
          >
            {value ? formatDisplayDateKey(value) : 'Any date'}
          </AppText>
        </Pressable>

        {value ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Clear ${label.toLowerCase()} date`}
            hitSlop={8}
            onPress={onClear}
            style={({ pressed }) => [
              styles.dateClearButton,
              {
                width: touchTarget.min - 4,
                minHeight: touchTarget.min - 4,
                opacity: pressed ? 0.55 : 1,
              },
            ]}
          >
            <Ionicons
              name="close-circle"
              size={18}
              color={colors.textMuted}
              accessible={false}
            />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export type FiltersScreenProps = {
  collectionId?: string;
};

/**
 * Dedicated Advanced Filters screen with draft state.
 * Selections are never applied until the user taps Apply.
 */
export function FiltersScreen({ collectionId }: FiltersScreenProps = {}) {
  const { borderWidth, colors, isDark, radius, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const isCollectionScoped = Boolean(collectionId);

  const selectedCategoryId = useLibraryStore(
    (state) => state.selectedCategoryId
  );
  const applyFilters = useLibraryStore((state) => state.applyFilters);
  const applyCollectionFilters = useLibraryStore(
    (state) => state.applyCollectionFilters
  );
  const dataVersion = useLibraryStore((state) => state.dataVersion);

  // Local draft snapshot — navigating back discards unapplied changes.
  const [draft, setDraft] = useState<ItemFilters>(() => {
    const state = useLibraryStore.getState();
    const source = collectionId
      ? (state.collectionFiltersById[collectionId] ?? createEmptyFilters())
      : state.filters;
    return cloneFilters(source);
  });

  const [categories, setCategories] = useState<Category[]>([]);
  const [types, setTypes] = useState<ItemType[]>([]);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activePicker, setActivePicker] = useState<DatePickerTarget | null>(
    null
  );
  const [iosTempDate, setIosTempDate] = useState<Date>(() => new Date());
  const [keywordPickerVisible, setKeywordPickerVisible] = useState(false);

  const loadOptions = useCallback(async () => {
    setLoadStatus('loading');
    setErrorMessage(null);
    try {
      const repos = getRepositories();
      const [categoryRows, typeRows, keywordRows] = await Promise.all([
        repos.categories.list(),
        repos.types.list(),
        repos.items.listKeywords(),
      ]);
      setCategories(categoryRows);
      setTypes(typeRows);
      setKeywords(keywordRows);
      setLoadStatus('ready');
    } catch (error: unknown) {
      setErrorMessage(getErrorMessage(error));
      setLoadStatus('error');
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions, dataVersion]);

  const { topLevelCategories, customCategories } = useMemo(() => {
    const topLevel: Category[] = [];
    const custom: Category[] = [];
    for (const category of categories) {
      if (category.parentId === OTHERS_CATEGORY_ID) {
        custom.push(category);
      } else {
        topLevel.push(category);
      }
    }
    return { topLevelCategories: topLevel, customCategories: custom };
  }, [categories]);

  const dateValidation = useMemo(
    () => validateDateRange(draft.dateFrom, draft.dateTo),
    [draft.dateFrom, draft.dateTo]
  );

  const activeDraftCount = useMemo(() => countActiveFilters(draft), [draft]);
  const hasAnyDate = draft.dateFrom !== null || draft.dateTo !== null;

  const pickerInitialDate = useMemo(() => {
    const key = activePicker === 'to' ? draft.dateTo : draft.dateFrom;
    return (key ? localDateKeyToDate(key) : null) ?? new Date();
  }, [activePicker, draft.dateFrom, draft.dateTo]);

  const handleOpenPicker = useCallback(
    (target: DatePickerTarget) => {
      const currentKey = target === 'to' ? draft.dateTo : draft.dateFrom;
      const initial = (currentKey ? localDateKeyToDate(currentKey) : null) ?? new Date();
      setIosTempDate(initial);
      setActivePicker(target);
    },
    [draft.dateFrom, draft.dateTo]
  );

  const handleClosePicker = useCallback(() => {
    setActivePicker(null);
  }, []);

  const handlePickerValueChange = useCallback(
    (_event: DateTimePickerChangeEvent, date: Date) => {
      if (Platform.OS === 'ios') {
        setIosTempDate(date);
        return;
      }

      const dateKey = formatLocalDateKey(date);
      setDraft((prev) => ({
        ...prev,
        ...(activePicker === 'to' ? { dateTo: dateKey } : { dateFrom: dateKey }),
      }));
      setActivePicker(null);
    },
    [activePicker]
  );

  const handleConfirmIosDate = useCallback(() => {
    if (!activePicker) {
      return;
    }
    const dateKey = formatLocalDateKey(iosTempDate);
    setDraft((prev) => ({
      ...prev,
      ...(activePicker === 'to' ? { dateTo: dateKey } : { dateFrom: dateKey }),
    }));
    setActivePicker(null);
  }, [activePicker, iosTempDate]);

  const handleToggleCategory = useCallback((id: string) => {
    setDraft((prev) => ({
      ...prev,
      categoryIds: toggleSelection(prev.categoryIds, id),
    }));
  }, []);

  const allCustomCategoriesSelected = useMemo(
    () =>
      customCategories.length > 0 &&
      customCategories.every((category) =>
        draft.categoryIds.includes(category.id)
      ),
    [customCategories, draft.categoryIds]
  );

  const handleToggleAllCustomCategories = useCallback(() => {
    const customIds = customCategories.map((category) => category.id);
    if (customIds.length === 0) {
      return;
    }

    setDraft((prev) => {
      const customIdSet = new Set(customIds);
      const everySelected = customIds.every((id) =>
        prev.categoryIds.includes(id)
      );

      if (everySelected) {
        return {
          ...prev,
          categoryIds: prev.categoryIds.filter((id) => !customIdSet.has(id)),
        };
      }

      return {
        ...prev,
        categoryIds: [...new Set([...prev.categoryIds, ...customIds])],
      };
    });
  }, [customCategories]);

  const handleToggleType = useCallback((id: string) => {
    setDraft((prev) => ({
      ...prev,
      typeIds: toggleSelection(prev.typeIds, id),
    }));
  }, []);

  const handleToggleKeyword = useCallback((id: string) => {
    setDraft((prev) => ({
      ...prev,
      keywordIds: toggleSelection(prev.keywordIds, id),
    }));
  }, []);

  const handleSetKeywordIds = useCallback((keywordIds: string[]) => {
    setDraft((prev) => ({ ...prev, keywordIds }));
  }, []);

  const handleClearKeywords = useCallback(() => {
    setDraft((prev) => ({ ...prev, keywordIds: [] }));
  }, []);

  const { selectedKeywords, previewKeywords, hiddenKeywordCount } =
    useMemo(() => {
      const selectedSet = new Set(draft.keywordIds);
      const selected: Keyword[] = [];
      const unselected: Keyword[] = [];

      for (const keyword of keywords) {
        if (selectedSet.has(keyword.id)) {
          selected.push(keyword);
        } else {
          unselected.push(keyword);
        }
      }

      const preview = unselected.slice(0, PREVIEW_KEYWORD_LIMIT);
      return {
        selectedKeywords: selected,
        previewKeywords: preview,
        hiddenKeywordCount: Math.max(0, unselected.length - preview.length),
      };
    }, [keywords, draft.keywordIds]);

  const handleSelectSort = useCallback((sort: SortOption) => {
    setDraft((prev) => ({ ...prev, sort }));
  }, []);

  const handleClearDates = useCallback(() => {
    setDraft((prev) => ({ ...prev, dateFrom: null, dateTo: null }));
  }, []);

  const handleResetAll = useCallback(() => {
    setDraft(createEmptyFilters());
  }, []);

  const handleApply = useCallback(() => {
    if (!dateValidation.valid) {
      return;
    }
    if (collectionId) {
      applyCollectionFilters(collectionId, draft);
    } else {
      applyFilters(draft);
    }
    router.back();
  }, [applyCollectionFilters, applyFilters, collectionId, dateValidation.valid, draft]);

  if (loadStatus === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="small" color={colors.accent} />
        <AppText
          variant="caption"
          color="textMuted"
          style={{ marginTop: spacing.sm }}
        >
          Loading filter options...
        </AppText>
      </View>
    );
  }

  if (loadStatus === 'error') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load filters"
          message={
            errorMessage ?? 'Could not load filter options from local storage.'
          }
          retryLabel="Try again"
          onRetry={() => void loadOptions()}
        />
      </View>
    );
  }

  const applyTitle =
    activeDraftCount > 0 ? `Apply (${activeDraftCount})` : 'Apply';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          gap: spacing.md,
          paddingBottom: spacing.xl,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
              borderWidth: borderWidth.hairline,
              borderRadius: radius.md,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm,
              gap: spacing.sm,
            },
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={colors.textSecondary}
            accessible={false}
          />
          <AppText variant="caption" color="textSecondary" style={styles.flexOne}>
            Matches any choice within a group (OR) and combines all groups
            together (AND). Changes take effect when you tap Apply.
          </AppText>
        </View>

        <FilterSection title="Sort By">
          <View style={[styles.chipWrap, { gap: spacing.sm }]}>
            {SORT_OPTIONS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                variant="filter"
                selected={draft.sort === option.value}
                onPress={() => handleSelectSort(option.value)}
              />
            ))}
          </View>
        </FilterSection>

        <FilterSection
          title="Categories"
          subtitle={
            isCollectionScoped
              ? 'Filter items within this collection by category.'
              : selectedCategoryId !== null
                ? 'Selecting categories overrides your active sidebar category.'
                : 'Select one or more categories.'
          }
        >
          <View style={[styles.chipWrap, { gap: spacing.sm }]}>
            {topLevelCategories.map((category) => (
              <Chip
                key={category.id}
                label={category.name}
                variant="filter"
                selected={draft.categoryIds.includes(category.id)}
                onPress={() => handleToggleCategory(category.id)}
              />
            ))}
          </View>

          {customCategories.length > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <View style={styles.subGroupHeader}>
                <AppText variant="micro" color="textMuted">
                  CUSTOM UNDER OTHERS
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    allCustomCategoriesSelected
                      ? 'Clear all custom categories under Others'
                      : 'Select all custom categories under Others'
                  }
                  hitSlop={12}
                  onPress={handleToggleAllCustomCategories}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                >
                  <AppText variant="label" color="accentText">
                    {allCustomCategoriesSelected ? 'Clear' : 'Select all'}
                  </AppText>
                </Pressable>
              </View>
              <View style={[styles.chipWrap, { gap: spacing.sm }]}>
                {customCategories.map((category) => (
                  <Chip
                    key={category.id}
                    label={category.name}
                    variant="filter"
                    selected={draft.categoryIds.includes(category.id)}
                    onPress={() => handleToggleCategory(category.id)}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </FilterSection>

        <FilterSection
          title="Types"
          subtitle="Select one or more formats."
        >
          <View style={[styles.chipWrap, { gap: spacing.sm }]}>
            {types.map((type) => (
              <Chip
                key={type.id}
                label={type.name}
                variant="filter"
                selected={draft.typeIds.includes(type.id)}
                onPress={() => handleToggleType(type.id)}
              />
            ))}
          </View>
        </FilterSection>

        <FilterSection
          title="Keywords"
          subtitle="Match items containing any selected keyword."
          headerRight={
            draft.keywordIds.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear selected keywords"
                hitSlop={12}
                onPress={handleClearKeywords}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <AppText variant="label" color="accentText">
                  Clear
                </AppText>
              </Pressable>
            ) : null
          }
        >
          {keywords.length > 0 ? (
            <View style={{ gap: spacing.sm }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  selectedKeywords.length > 0
                    ? `Select keywords, ${selectedKeywords.length} selected`
                    : 'Select keywords'
                }
                onPress={() => setKeywordPickerVisible(true)}
                style={({ pressed }) => [
                  styles.dropdownButton,
                  {
                    minHeight: 44,
                    paddingHorizontal: spacing.md,
                    borderRadius: radius.md,
                    borderCurve: 'continuous',
                    borderWidth: borderWidth.crisp,
                    borderColor: colors.borderStrong,
                    backgroundColor: pressed
                      ? colors.surfaceSubtle
                      : colors.background,
                    gap: spacing.sm,
                  },
                ]}
              >
                <Ionicons
                  name="pricetags-outline"
                  size={18}
                  color={
                    selectedKeywords.length > 0
                      ? colors.accentText
                      : colors.textMuted
                  }
                  accessible={false}
                />
                <AppText
                  variant="body"
                  color={selectedKeywords.length > 0 ? 'text' : 'textMuted'}
                  numberOfLines={1}
                  style={styles.flexOne}
                >
                  {selectedKeywords.length === 0
                    ? `Select keywords`
                    : selectedKeywords.length === 1
                      ? '1 keyword selected'
                      : `${selectedKeywords.length} keywords selected`}
                </AppText>
                <Ionicons
                  name="chevron-down"
                  size={18}
                  color={colors.textSecondary}
                  accessible={false}
                />
              </Pressable>

              {selectedKeywords.length > 0 ? (
                <View style={[styles.chipWrap, { gap: spacing.sm }]}>
                  {selectedKeywords.map((keyword) => (
                    <Chip
                      key={keyword.id}
                      label={`#${keyword.name}`}
                      variant="accent"
                      size="sm"
                      onRemove={() => handleToggleKeyword(keyword.id)}
                      removeAccessibilityLabel={`Remove keyword ${keyword.name}`}
                    />
                  ))}
                </View>
              ) : null}

              {previewKeywords.length > 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <AppText variant="micro" color="textMuted">
                    {selectedKeywords.length > 0 ? 'MORE KEYWORDS' : 'KEYWORDS'}
                  </AppText>
                  <View style={[styles.chipWrap, { gap: spacing.sm }]}>
                    {previewKeywords.map((keyword) => (
                      <Chip
                        key={keyword.id}
                        label={`#${keyword.name}`}
                        variant="filter"
                        size="sm"
                        onPress={() => handleToggleKeyword(keyword.id)}
                      />
                    ))}
                    {hiddenKeywordCount > 0 ? (
                      <Chip
                        label={`+${hiddenKeywordCount} more`}
                        variant="neutral"
                        size="sm"
                        onPress={() => setKeywordPickerVisible(true)}
                      />
                    ) : null}
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            <AppText variant="caption" color="textMuted">
              No keywords saved yet. Add keywords to items to filter by them
              here.
            </AppText>
          )}
        </FilterSection>

        <FilterSection
          title="Date Added"
          subtitle="Inclusive range in your local timezone."
          headerRight={
            hasAnyDate ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear date range"
                hitSlop={12}
                onPress={handleClearDates}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <AppText variant="label" color="accentText">
                  Clear dates
                </AppText>
              </Pressable>
            ) : null
          }
        >
          {Platform.OS === 'web' ? (
            <View style={[styles.dateRow, { gap: spacing.md }]}>
              <AppInput
                label="From"
                value={draft.dateFrom ?? ''}
                onChangeText={(text) =>
                  setDraft((prev) => ({
                    ...prev,
                    dateFrom: text.trim().length > 0 ? text.trim() : null,
                  }))
                }
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
                autoCorrect={false}
                containerStyle={styles.flexOne}
              />
              <AppInput
                label="To"
                value={draft.dateTo ?? ''}
                onChangeText={(text) =>
                  setDraft((prev) => ({
                    ...prev,
                    dateTo: text.trim().length > 0 ? text.trim() : null,
                  }))
                }
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
                autoCorrect={false}
                containerStyle={styles.flexOne}
              />
            </View>
          ) : (
            <View style={[styles.dateRow, { gap: spacing.md }]}>
              <DateFieldButton
                label="From"
                value={draft.dateFrom}
                hasError={!dateValidation.valid}
                onPress={() => handleOpenPicker('from')}
                onClear={() =>
                  setDraft((prev) => ({ ...prev, dateFrom: null }))
                }
              />
              <DateFieldButton
                label="To"
                value={draft.dateTo}
                hasError={!dateValidation.valid}
                onPress={() => handleOpenPicker('to')}
                onClear={() => setDraft((prev) => ({ ...prev, dateTo: null }))}
              />
            </View>
          )}

          {!dateValidation.valid ? (
            <AppText
              variant="caption"
              color="dangerText"
              accessibilityLiveRegion="polite"
            >
              {dateValidation.error}
            </AppText>
          ) : null}
        </FilterSection>
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.surface,
            borderTopWidth: borderWidth.hairline,
            borderTopColor: colors.border,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.md,
            paddingBottom: Math.max(insets.bottom, spacing.md),
            gap: spacing.sm,
          },
        ]}
      >
        <AppButton
          title="Reset All"
          accessibilityLabel="Reset and clear all draft filters"
          variant="secondary"
          disabled={activeDraftCount === 0}
          onPress={handleResetAll}
          style={styles.flexOne}
        />
        <AppButton
          title={applyTitle}
          variant="primary"
          disabled={!dateValidation.valid}
          onPress={handleApply}
          style={styles.flexOne}
        />
      </View>

      {Platform.OS === 'android' && activePicker !== null ? (
        <DateTimePicker
          value={pickerInitialDate}
          mode="date"
          display="default"
          onValueChange={handlePickerValueChange}
          onDismiss={handleClosePicker}
        />
      ) : null}

      {Platform.OS === 'ios' ? (
        <Modal
          visible={activePicker !== null}
          transparent
          animationType="fade"
          onRequestClose={handleClosePicker}
        >
          <View
            style={[
              styles.modalBackdrop,
              { backgroundColor: colors.overlay },
            ]}
          >
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.borderStrong,
                  borderWidth: borderWidth.crisp,
                  borderRadius: radius.lg,
                  padding: spacing.lg,
                  gap: spacing.md,
                },
              ]}
            >
              <AppText variant="heading">
                {activePicker === 'to' ? 'Select End Date' : 'Select Start Date'}
              </AppText>
              <DateTimePicker
                value={iosTempDate}
                mode="date"
                display="inline"
                themeVariant={isDark ? 'dark' : 'light'}
                accentColor={colors.accent}
                onValueChange={handlePickerValueChange}
              />
              <View style={[styles.modalActions, { gap: spacing.sm }]}>
                <AppButton
                  title="Cancel"
                  variant="secondary"
                  onPress={handleClosePicker}
                  style={styles.flexOne}
                />
                <AppButton
                  title="Done"
                  variant="primary"
                  onPress={handleConfirmIosDate}
                  style={styles.flexOne}
                />
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      <KeywordPickerSheet
        visible={keywordPickerVisible}
        keywords={keywords}
        selectedIds={draft.keywordIds}
        onToggleKeyword={handleToggleKeyword}
        onSelectIds={handleSetKeywordIds}
        onClearAll={handleClearKeywords}
        onClose={() => setKeywordPickerVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  sectionCard: {},
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleGroup: {
    flex: 1,
    gap: 2,
  },
  subGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  dropdownButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dateFieldWrapper: {
    flex: 1,
  },
  dateFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  datePressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 42,
  },
  dateClearButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {},
  modalActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flexOne: {
    flex: 1,
  },
});
