import { Text, type TextProps } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import type { SemanticColorKey, TypographyVariant } from '@/theme';

const defaultColorByVariant: Record<TypographyVariant, SemanticColorKey> = {
  title: 'text',
  heading: 'text',
  subheading: 'text',
  body: 'text',
  bodyMedium: 'text',
  label: 'text',
  caption: 'textSecondary',
  micro: 'textMuted',
};

export type AppTextProps = TextProps & {
  variant?: TypographyVariant;
  color?: SemanticColorKey;
  align?: 'left' | 'center' | 'right';
};

export function AppText({
  variant = 'body',
  color,
  align,
  style,
  ...props
}: AppTextProps) {
  const { colors, typography } = useTheme();
  const resolvedColor = colors[color ?? defaultColorByVariant[variant]];

  return (
    <Text
      style={[
        typography[variant],
        { color: resolvedColor },
        align ? { textAlign: align } : undefined,
        style,
      ]}
      {...props}
    />
  );
}
