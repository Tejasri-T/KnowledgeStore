import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppInput, AppText, Chip, IconButton } from '@/components';
import { normalizeName } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';

export type KeywordInputProps = {
  keywords: string[];
  draftText: string;
  onChangeDraftText: (value: string) => void;
  onChangeKeywords: (next: string[]) => void;
  disabled?: boolean;
};

/**
 * Splits comma-separated text into unique trimmed keywords appended to `existing`
 * (case-insensitive deduplication preserving first casing and order).
 */
export function mergeKeywordText(
  existing: readonly string[],
  rawText: string
): string[] {
  const parts = rawText.split(',');
  const seen = new Set(existing.map((item) => normalizeName(item)));
  const next = [...existing];

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const normalized = normalizeName(trimmed);
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    next.push(trimmed);
  }

  return next;
}

export function KeywordInput({
  keywords,
  draftText,
  onChangeDraftText,
  onChangeKeywords,
  disabled = false,
}: KeywordInputProps) {
  const { colors, spacing } = useTheme();

  const commitText = useCallback(
    (rawText: string) => {
      const next = mergeKeywordText(keywords, rawText);
      if (next.length !== keywords.length) {
        onChangeKeywords(next);
      }
      onChangeDraftText('');
    },
    [keywords, onChangeKeywords, onChangeDraftText]
  );

  const handleChangeText = (value: string) => {
    if (value.includes(',')) {
      const endsWithComma = value.endsWith(',');
      const segments = value.split(',');
      const trailing = endsWithComma ? '' : (segments.pop() ?? '');
      const committed = segments.join(',');
      if (committed.trim().length > 0) {
        const next = mergeKeywordText(keywords, committed);
        if (next.length !== keywords.length) {
          onChangeKeywords(next);
        }
      }
      onChangeDraftText(trailing);
      return;
    }

    onChangeDraftText(value);
  };

  const handleRemoveKeyword = (target: string) => {
    const normalizedTarget = normalizeName(target);
    onChangeKeywords(
      keywords.filter((item) => normalizeName(item) !== normalizedTarget)
    );
  };

  const canAddDraft = draftText.trim().length > 0;

  return (
    <View style={{ gap: spacing.sm }}>
      <AppInput
        label="Keywords"
        placeholder="e.g. python, sqlite, reference"
        helperText="Press Enter or type a comma to add a keyword."
        value={draftText}
        editable={!disabled}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        submitBehavior="submit"
        onChangeText={handleChangeText}
        onSubmitEditing={() => {
          if (canAddDraft) {
            commitText(draftText);
          }
        }}
        rightSlot={
          canAddDraft && !disabled ? (
            <IconButton
              icon="add-circle"
              size="sm"
              accessibilityLabel="Add keyword"
              color={colors.accent}
              onPress={() => commitText(draftText)}
            />
          ) : null
        }
      />

      {keywords.length > 0 ? (
        <View style={[styles.chipsRow, { gap: spacing.xs }]}>
          {keywords.map((keyword) => (
            <Chip
              key={normalizeName(keyword)}
              label={keyword}
              variant="accent"
              size="md"
              disabled={disabled}
              onRemove={() => handleRemoveKeyword(keyword)}
              removeAccessibilityLabel={`Remove keyword ${keyword}`}
            />
          ))}
        </View>
      ) : (
        <AppText variant="caption" color="textMuted">
          No keywords added yet.
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
});
