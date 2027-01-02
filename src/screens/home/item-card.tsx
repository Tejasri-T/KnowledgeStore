import { Ionicons } from '@expo/vector-icons';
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
  onRemove?: (item: ItemWithDetails) => void;
  removeAccessibilityLabel?: string;
};

function ItemCardComponent({
  item,
  mode,
  width,
  onPress,
  onRemove,
  removeAccessibilityLabel,
}: ItemCardProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const isGrid = mode === 'grid';
  const description = item.description?.trim() ?? '';
  const hasDescription = description.length > 0;
  const removeLabel =
    removeAccessibilityLabel ?? `Remove ${item.name} from collection`;

  return (
    <View
      style={[
        styles.cardShell,
        {
          width: isGrid ? width : '100%',
          minHeight: isGrid ? 124 : undefined,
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
        accessibilityLabel={`${item.name}, ${item.typeName}`}
        accessibilityHint="Opens item details"
        onPress={() => onPress(item)}
        style={({ pressed }) => [
          styles.card,
          {
            flex: 1,
            backgroundColor: pressed ? colors.surfaceSubtle : 'transparent',
            borderRadius: radius.md,
            borderCurve: 'continuous',
            padding: spacing.md,
            gap: spacing.xs,
            paddingRight: !isGrid && onRemove ? spacing.xs : spacing.md,
            transform: [{ scale: pressed ? 0.985 : 1 }],
          },
        ]}
      >
        {isGrid ? (
          <>
            <View style={styles.badgeRow}>
              <Chip label={item.typeName} size="sm" variant="accent" />
              {onRemove ? <View style={styles.gridRemoveSpacer} /> : null}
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

      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={removeLabel}
          hitSlop={10}
          onPress={() => onRemove(item)}
          style={({ pressed }) => [
            isGrid ? styles.gridRemoveButton : styles.listRemoveButton,
            {
              backgroundColor: pressed ? colors.dangerSoft : 'transparent',
              borderRadius: radius.full,
              opacity: pressed ? 0.8 : 0.72,
            },
          ]}
        >
          <Ionicons
            name="close-circle-outline"
            size={isGrid ? 19 : 20}
            color={colors.textMuted}
            accessible={false}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

export const ItemCard = memo(ItemCardComponent);

const styles = StyleSheet.create({
  cardShell: {
    flexDirection: 'row',
    alignItems: 'stretch',
    overflow: 'hidden',
  },
  card: {
    justifyContent: 'flex-start',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  gridRemoveSpacer: {
    width: 22,
    height: 18,
  },
  gridRemoveButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRemoveButton: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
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
