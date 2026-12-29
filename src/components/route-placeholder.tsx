import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from './app-text';
import type { IoniconName } from './icon-button';
import { useTheme } from '@/hooks/use-theme';

export type RoutePlaceholderProps = {
  icon: IoniconName;
  title: string;
  stageLabel: string;
  description: string;
  meta?: string;
  children?: ReactNode;
};

/**
 * Lightweight placeholder screen body used during Stage 5 while full screen
 * implementations are built in Stages 6–9.
 */
export function RoutePlaceholder({
  icon,
  title,
  stageLabel,
  description,
  meta,
  children,
}: RoutePlaceholderProps) {
  const { borderWidth, colors, radius, shadows, spacing } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
        paddingBottom: insets.bottom + spacing.xl,
      }}
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderRadius: radius.md,
            borderCurve: 'continuous',
            borderWidth: borderWidth.crisp,
            borderColor: colors.borderStrong,
            padding: spacing.xl,
            gap: spacing.md,
            boxShadow: shadows.card,
          },
        ]}
      >
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor: colors.accentSoft,
              borderColor: colors.borderStrong,
              borderWidth: borderWidth.crisp,
              borderRadius: radius.full,
            },
          ]}
        >
          <Ionicons
            name={icon}
            size={24}
            color={colors.accentText}
            accessible={false}
          />
        </View>

        <View style={{ gap: spacing.xs, alignItems: 'center' }}>
          <AppText variant="micro" color="accentText" style={styles.stageTag}>
            {stageLabel}
          </AppText>
          <AppText variant="heading" align="center">
            {title}
          </AppText>
          <AppText variant="body" color="textSecondary" align="center">
            {description}
          </AppText>
          {meta ? (
            <AppText
              variant="caption"
              color="textMuted"
              align="center"
              style={{ marginTop: spacing.xs }}
            >
              {meta}
            </AppText>
          ) : null}
        </View>

        {children ? (
          <View style={{ width: '100%', gap: spacing.sm, marginTop: spacing.xs }}>
            {children}
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
  },
  iconCircle: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageTag: {
    textTransform: 'uppercase',
  },
});
