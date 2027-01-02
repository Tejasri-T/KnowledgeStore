import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Chip, IconButton } from '@/components';
import type { CollectionWithCount } from '@/data/repositories';
import { useTheme } from '@/hooks/use-theme';

export type CollectionCardProps = {
  collection: CollectionWithCount;
  onPress: (collection: CollectionWithCount) => void;
  onEdit: (collection: CollectionWithCount) => void;
  onDelete: (collection: CollectionWithCount) => void;
};

function formatItemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

function CollectionCardComponent({
  collection,
  onPress,
  onEdit,
  onDelete,
}: CollectionCardProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const description = collection.description?.trim() ?? '';
  const hasDescription = description.length > 0;
  const countLabel = formatItemCount(collection.itemCount);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          boxShadow: shadows.card,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${collection.name}, ${countLabel}`}
        accessibilityHint="Opens collection details"
        onPress={() => onPress(collection)}
        style={({ pressed }) => [
          styles.mainArea,
          {
            paddingLeft: spacing.lg,
            paddingRight: spacing.xs,
            paddingVertical: spacing.md,
            gap: spacing.xs,
            backgroundColor: pressed ? colors.surfaceSubtle : 'transparent',
          },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: colors.accentSoft,
              borderRadius: radius.sm,
              borderCurve: 'continuous',
              borderWidth: borderWidth.hairline,
              borderColor: colors.border,
              marginRight: spacing.sm,
            },
          ]}
        >
          <Ionicons
            name="layers-outline"
            size={18}
            color={colors.accentText}
            accessible={false}
          />
        </View>

        <View style={styles.textBlock}>
          <View style={styles.titleRow}>
            <AppText
              variant="subheading"
              numberOfLines={1}
              style={styles.title}
            >
              {collection.name}
            </AppText>
            <Chip label={countLabel} size="sm" variant="accent" />
          </View>
          {hasDescription ? (
            <AppText
              variant="caption"
              color="textSecondary"
              numberOfLines={2}
            >
              {description}
            </AppText>
          ) : null}
        </View>
      </Pressable>

      <View
        style={[
          styles.actions,
          {
            paddingRight: spacing.xs,
          },
        ]}
      >
        <IconButton
          icon="create-outline"
          size="sm"
          accessibilityLabel={`Rename collection ${collection.name}`}
          color={colors.textSecondary}
          onPress={() => onEdit(collection)}
        />
        <IconButton
          icon="trash-outline"
          size="sm"
          accessibilityLabel={`Delete collection ${collection.name}`}
          color={colors.dangerText}
          onPress={() => onDelete(collection)}
        />
      </View>
    </View>
  );
}

export const CollectionCard = memo(CollectionCardComponent);

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  mainArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
