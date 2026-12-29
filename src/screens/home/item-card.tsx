import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Chip } from '@/components';
import type { ViewMode } from '@/domain/filters';
import type { ItemWithDetails } from '@/domain/models';
import { useTheme } from '@/hooks/use-theme';

export type ItemCardProps = {
  item: ItemWithDetails;
  mode: ViewMode;
  width?: number;
  onPress: (item: ItemWithDetails) => void;
};

function ItemCardComponent({ item, mode, width, onPress }: ItemCardProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const isGrid = mode === 'grid';
  const description = item.description?.trim() ?? '';
  const hasDescription = description.length > 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.typeName}`}
      accessibilityHint="Opens item details"
      onPress={() => onPress(item)}
      style={({ pressed }) => [
        styles.card,
        {
          width: isGrid ? width : '100%',
          minHeight: isGrid ? 124 : undefined,
          backgroundColor: pressed ? colors.surfaceSubtle : colors.surface,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          borderWidth: borderWidth.crisp,
          borderColor: colors.borderStrong,
          padding: isGrid ? spacing.md : spacing.md,
          gap: spacing.xs,
          boxShadow: shadows.card,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
      ]}
    >
      {isGrid ? (
        <>
          <View style={styles.badgeRow}>
            <Chip label={item.typeName} size="sm" variant="accent" />
          </View>
          <AppText variant="subheading" numberOfLines={2}>
            {item.name}
          </AppText>
          {hasDescription ? (
            <AppText
              variant="caption"
              color="textSecondary"
              numberOfLines={3}
              style={styles.description}
            >
              {description}
            </AppText>
          ) : null}
        </>
      ) : (
        <>
          <View style={styles.listHeader}>
            <AppText
              variant="subheading"
              numberOfLines={1}
              style={styles.listTitle}
            >
              {item.name}
            </AppText>
            <Chip label={item.typeName} size="sm" variant="accent" />
          </View>
          {hasDescription ? (
            <AppText
              variant="caption"
              color="textSecondary"
              numberOfLines={2}
              style={styles.description}
            >
              {description}
            </AppText>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

export const ItemCard = memo(ItemCardComponent);

const styles = StyleSheet.create({
  card: {
    justifyContent: 'flex-start',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  listTitle: {
    flex: 1,
  },
  description: {
    flexShrink: 1,
  },
});
