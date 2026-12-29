import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
  EmptyState,
  ErrorState,
} from '@/components';
import { getRepositories } from '@/data/repositories';
import {
  OTHER_TYPE_ID,
  OTHERS_CATEGORY_ID,
  type Category,
  type ItemType,
} from '@/domain/models';
import { RepositoryError, validateItemInput } from '@/domain/validation';
import { useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { useLibraryStore } from '@/store/library-store';
import { KeywordInput, mergeKeywordText } from './keyword-input';
import { SelectorSheet, type SelectorOption } from './selector-sheet';

export type ItemFormScreenProps = {
  itemId?: string;
};

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

type FormErrors = Partial<
  Record<
    'name' | 'typeId' | 'categoryId' | 'customTypeName' | 'customCategoryName',
    string
  >
>;

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

type SelectorFieldProps = {
  label: string;
  required?: boolean;
  valueLabel: string | null;
  placeholder: string;
  error?: string;
  disabled?: boolean;
  onPress: () => void;
};

function SelectorField({
  label,
  required = false,
  valueLabel,
  placeholder,
  error,
  disabled = false,
  onPress,
}: SelectorFieldProps) {
  const { borderWidth, colors, radius, spacing, touchTarget } = useTheme();

  return (
    <View style={{ gap: spacing.xs }}>
      <View style={styles.labelRow}>
        <AppText variant="label" color="textSecondary">
          {label}
        </AppText>
        {required ? (
          <AppText
            variant="label"
            color="dangerText"
            accessibilityLabel="required"
          >
            *
          </AppText>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${valueLabel ?? placeholder}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.selectorButton,
          {
            minHeight: touchTarget.min,
            paddingHorizontal: spacing.md,
            borderRadius: radius.md,
            borderCurve: 'continuous',
            borderWidth: error ? borderWidth.focus : borderWidth.crisp,
            borderColor: error ? colors.danger : colors.borderStrong,
            backgroundColor: disabled
              ? colors.surfaceSubtle
              : pressed
                ? colors.surfaceSubtle
                : colors.surface,
          },
        ]}
      >
        <AppText
          variant="body"
          color={valueLabel ? 'text' : 'textMuted'}
          numberOfLines={1}
          style={{ flex: 1 }}
        >
          {valueLabel ?? placeholder}
        </AppText>
        <Ionicons
          name="chevron-down"
          size={18}
          color={colors.textSecondary}
          accessible={false}
        />
      </Pressable>

      {error ? (
        <AppText
          variant="caption"
          color="dangerText"
          selectable
          accessibilityLiveRegion="polite"
        >
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

export function ItemFormScreen({ itemId }: ItemFormScreenProps) {
  const isEditing = typeof itemId === 'string' && itemId.length > 0;
  const { borderWidth, colors, radius, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const selectedSidebarCategoryId = useLibraryStore(
    (state) => state.selectedCategoryId
  );
  const bumpDataVersion = useLibraryStore((state) => state.bumpDataVersion);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [types, setTypes] = useState<ItemType[]>([]);

  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [customTypeName, setCustomTypeName] = useState('');
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordDraft, setKeywordDraft] = useState('');

  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [typeSheetOpen, setTypeSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  const loadFormData = useCallback(async () => {
    setLoadState('loading');
    setLoadError(null);

    try {
      const repos = getRepositories();
      const [categoryRows, typeRows, existingItem] = await Promise.all([
        repos.categories.list(),
        repos.types.list(),
        isEditing && itemId ? repos.items.getById(itemId) : Promise.resolve(null),
      ]);

      setCategories(categoryRows);
      setTypes(typeRows);

      if (isEditing) {
        if (!existingItem) {
          setLoadState('not_found');
          return;
        }
        setName(existingItem.name);
        setTypeId(existingItem.typeId);
        setCategoryId(existingItem.categoryId);
        setDescription(existingItem.description ?? '');
        setUrl(existingItem.url ?? '');
        setKeywords(existingItem.keywords.map((kw) => kw.name));
        setKeywordDraft('');
        setCustomTypeName('');
        setCustomCategoryName('');
      } else if (
        selectedSidebarCategoryId &&
        categoryRows.some((cat) => cat.id === selectedSidebarCategoryId)
      ) {
        setCategoryId(selectedSidebarCategoryId);
      }

      setLoadState('ready');
    } catch (error: unknown) {
      setLoadError(
        getErrorMessage(error, 'Could not load form options from local storage.')
      );
      setLoadState('error');
    }
  }, [isEditing, itemId, selectedSidebarCategoryId]);

  useEffect(() => {
    void loadFormData();
  }, [loadFormData]);

  const categoryOptions = useMemo<SelectorOption[]>(() => {
    const topLevel: Category[] = [];
    let others: Category | null = null;
    const customUnderOthers: Category[] = [];

    for (const cat of categories) {
      if (cat.id === OTHERS_CATEGORY_ID) {
        others = cat;
      } else if (cat.parentId === OTHERS_CATEGORY_ID) {
        customUnderOthers.push(cat);
      } else {
        topLevel.push(cat);
      }
    }

    const options: SelectorOption[] = topLevel.map((cat) => ({
      id: cat.id,
      label: cat.name,
      subtitle: cat.description ?? undefined,
    }));

    if (others) {
      options.push({
        id: others.id,
        label: others.name,
        subtitle: 'Or add a new custom category below',
      });
      for (const sub of customUnderOthers) {
        options.push({
          id: sub.id,
          label: sub.name,
          subtitle: sub.description ?? undefined,
          indented: true,
        });
      }
    }

    return options;
  }, [categories]);

  const typeOptions = useMemo<SelectorOption[]>(
    () =>
      types.map((t) => ({
        id: t.id,
        label: t.name,
        subtitle:
          t.id === OTHER_TYPE_ID
            ? 'Or add a new custom type below'
            : undefined,
      })),
    [types]
  );

  const selectedCategoryLabel =
    categories.find((cat) => cat.id === categoryId)?.name ?? null;
  const selectedTypeLabel =
    types.find((t) => t.id === typeId)?.name ?? null;

  const isOtherTypeSelected = typeId === OTHER_TYPE_ID;
  const isOthersCategorySelected = categoryId === OTHERS_CATEGORY_ID;

  const clearFieldError = (field: keyof FormErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const navigateBackSafely = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(drawer)/index');
    }
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }

    setSubmitError(null);

    // Include any pending text typed in the keyword input box so nothing is lost.
    const mergedKeywords =
      keywordDraft.trim().length > 0
        ? mergeKeywordText(keywords, keywordDraft)
        : keywords;

    const validation = validateItemInput({
      name,
      typeId,
      categoryId,
      description,
      url,
      keywords: mergedKeywords,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setSubmitError('Please fix the highlighted fields and try again.');
      return;
    }

    setFieldErrors({});
    setSaving(true);

    let finalTypeId = validation.data.typeId;
    let finalCategoryId = validation.data.categoryId;
    let createdClassification = false;

    try {
      const repos = getRepositories();

      if (finalTypeId === OTHER_TYPE_ID && customTypeName.trim().length > 0) {
        try {
          const createdType = await repos.types.create({
            name: customTypeName,
          });
          finalTypeId = createdType.id;
          createdClassification = true;
          // Persist newly created selection immediately so retries won't hit duplicates.
          setTypes((prev) => [...prev, createdType]);
          setTypeId(createdType.id);
          setCustomTypeName('');
        } catch (error: unknown) {
          const message = getErrorMessage(
            error,
            'Could not create custom type.'
          );
          setFieldErrors({ customTypeName: message });
          setSubmitError(message);
          return;
        }
      }

      if (
        finalCategoryId === OTHERS_CATEGORY_ID &&
        customCategoryName.trim().length > 0
      ) {
        try {
          const createdCategory = await repos.categories.create({
            name: customCategoryName,
            parentId: OTHERS_CATEGORY_ID,
          });
          finalCategoryId = createdCategory.id;
          createdClassification = true;
          setCategories((prev) => [...prev, createdCategory]);
          setCategoryId(createdCategory.id);
          setCustomCategoryName('');
        } catch (error: unknown) {
          const message = getErrorMessage(
            error,
            'Could not create custom category.'
          );
          setFieldErrors({ customCategoryName: message });
          setSubmitError(message);
          return;
        }
      }

      const payload = {
        name,
        typeId: finalTypeId,
        categoryId: finalCategoryId,
        description,
        url,
        keywords: mergedKeywords,
      };

      if (isEditing && itemId) {
        await repos.items.update(itemId, payload);
        toast.show({ message: 'Item updated.', variant: 'success' });
      } else {
        await repos.items.create(payload);
        toast.show({ message: 'Item saved to your library.', variant: 'success' });
      }

      bumpDataVersion();
      navigateBackSafely();
    } catch (error: unknown) {
      if (createdClassification) {
        bumpDataVersion();
      }
      const message =
        error instanceof RepositoryError
          ? error.message
          : getErrorMessage(error, 'Could not save item. Your input has been kept.');
      setSubmitError(message);
      toast.show({ message, variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (loadState === 'loading') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="small" color={colors.accent} />
        <AppText
          variant="caption"
          color="textMuted"
          style={{ marginTop: spacing.sm }}
        >
          {isEditing ? 'Loading item...' : 'Loading form...'}
        </AppText>
      </View>
    );
  }

  if (loadState === 'error') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ErrorState
          title="Could not load form"
          message={loadError ?? 'Please try again.'}
          retryLabel="Try again"
          onRetry={() => void loadFormData()}
        />
      </View>
    );
  }

  if (loadState === 'not_found') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <EmptyState
          icon="alert-circle-outline"
          title="Item not found"
          description="This item may have been deleted."
          actionLabel="Go Back"
          onAction={navigateBackSafely}
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 92 : 0}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.lg,
          paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.xl,
          gap: spacing.lg,
        }}
      >
        {submitError ? (
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[
              styles.errorBanner,
              {
                backgroundColor: colors.dangerSoft,
                borderColor: colors.danger,
                borderWidth: borderWidth.crisp,
                borderRadius: radius.md,
                borderCurve: 'continuous',
                padding: spacing.md,
                gap: spacing.sm,
              },
            ]}
          >
            <Ionicons
              name="warning-outline"
              size={18}
              color={colors.dangerText}
              accessible={false}
            />
            <AppText
              variant="caption"
              color="dangerText"
              style={{ flex: 1 }}
              selectable
            >
              {submitError}
            </AppText>
          </View>
        ) : null}

        <AppInput
          label="Name"
          required
          placeholder="What do you want to remember?"
          value={name}
          editable={!saving}
          error={fieldErrors.name}
          returnKeyType="next"
          onChangeText={(value) => {
            setName(value);
            clearFieldError('name');
          }}
        />

        <View style={{ gap: spacing.sm }}>
          <SelectorField
            label="Type"
            required
            valueLabel={selectedTypeLabel}
            placeholder="Select a type"
            error={fieldErrors.typeId}
            disabled={saving}
            onPress={() => setTypeSheetOpen(true)}
          />

          {isOtherTypeSelected ? (
            <AppInput
              label="New custom type (optional)"
              placeholder="e.g. Podcast, Book, Recipe"
              helperText="Leave blank to keep this item under Other."
              value={customTypeName}
              editable={!saving}
              error={fieldErrors.customTypeName}
              onChangeText={(value) => {
                setCustomTypeName(value);
                clearFieldError('customTypeName');
              }}
            />
          ) : null}
        </View>

        <View style={{ gap: spacing.sm }}>
          <SelectorField
            label="Category"
            required
            valueLabel={selectedCategoryLabel}
            placeholder="Select a category"
            error={fieldErrors.categoryId}
            disabled={saving}
            onPress={() => setCategorySheetOpen(true)}
          />

          {isOthersCategorySelected ? (
            <AppInput
              label="New custom category (optional)"
              placeholder="e.g. Cooking, Travel, Finance"
              helperText="Leave blank to save directly under Others, or enter a name to nest it under Others."
              value={customCategoryName}
              editable={!saving}
              error={fieldErrors.customCategoryName}
              onChangeText={(value) => {
                setCustomCategoryName(value);
                clearFieldError('customCategoryName');
              }}
            />
          ) : null}
        </View>

        <AppInput
          label="Description"
          placeholder="Add notes, key takeaways, or why you saved this..."
          value={description}
          editable={!saving}
          multiline
          onChangeText={setDescription}
        />

        <AppInput
          label="URL / Link"
          placeholder="https://example.com or any link"
          helperText="Optional — paste any URL or deep link."
          value={url}
          editable={!saving}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setUrl}
        />

        <KeywordInput
          keywords={keywords}
          draftText={keywordDraft}
          disabled={saving}
          onChangeDraftText={setKeywordDraft}
          onChangeKeywords={setKeywords}
        />

        <View style={[styles.actionsRow, { gap: spacing.sm, paddingTop: spacing.xs }]}>
          <AppButton
            title="Cancel"
            variant="secondary"
            disabled={saving}
            onPress={navigateBackSafely}
            style={{ flex: 1 }}
          />
          <AppButton
            title={isEditing ? 'Save Changes' : 'Save Item'}
            loading={saving}
            onPress={() => void handleSave()}
            style={{ flex: 1 }}
          />
        </View>
      </ScrollView>

      <SelectorSheet
        visible={typeSheetOpen}
        title="Select Type"
        options={typeOptions}
        selectedId={typeId || null}
        onSelect={(id) => {
          setTypeId(id);
          clearFieldError('typeId');
          if (id !== OTHER_TYPE_ID) {
            setCustomTypeName('');
            clearFieldError('customTypeName');
          }
        }}
        onClose={() => setTypeSheetOpen(false)}
      />

      <SelectorSheet
        visible={categorySheetOpen}
        title="Select Category"
        options={categoryOptions}
        selectedId={categoryId || null}
        onSelect={(id) => {
          setCategoryId(id);
          clearFieldError('categoryId');
          if (id !== OTHERS_CATEGORY_ID) {
            setCustomCategoryName('');
            clearFieldError('customCategoryName');
          }
        }}
        onClose={() => setCategorySheetOpen(false)}
      />
    </KeyboardAvoidingView>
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
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  selectorButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
