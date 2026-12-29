import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, IconButton } from '@/components';
import type { ViewMode } from '@/domain/filters';
import { useTheme } from '@/hooks/use-theme';

export type HomeHeaderProps = {
  title: string;
  viewMode: ViewMode;
  hasActiveFilters: boolean;
  onOpenDrawer: () => void;
  onOpenFilters: () => void;
  onToggleViewMode: () => void;
};

export function HomeHeader({
  title,
  viewMode,
  hasActiveFilters,
  onOpenDrawer,
  onOpenFilters,
  onToggleViewMode,
}: HomeHeaderProps) {
  const { borderWidth, colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();

  const isGrid = viewMode === 'grid';

  return (
    <View
      style={{
        paddingTop: insets.top + spacing.xs,
        paddingHorizontal: spacing.sm,
        paddingBottom: spacing.xs,
        backgroundColor: colors.surface,
        borderBottomWidth: borderWidth.hairline,
        borderBottomColor: colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
      }}
    >
      <IconButton
        icon="menu-outline"
        accessibilityLabel="Open navigation drawer"
        onPress={onOpenDrawer}
      />

      <AppText
        variant="heading"
        numberOfLines={1}
        style={{ flex: 1, marginHorizontal: spacing.xs }}
      >
        {title}
      </AppText>

      <IconButton
        icon="options-outline"
        accessibilityLabel={
          hasActiveFilters ? 'Open filters (active filters applied)' : 'Open filters'
        }
        showBadge={hasActiveFilters}
        onPress={onOpenFilters}
      />

      <IconButton
        icon={isGrid ? 'list-outline' : 'grid-outline'}
        accessibilityLabel={isGrid ? 'Switch to list view' : 'Switch to grid view'}
        onPress={onToggleViewMode}
      />
    </View>
  );
}
