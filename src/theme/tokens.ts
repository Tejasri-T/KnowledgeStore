import { Platform, type TextStyle } from 'react-native';

const editorialSerif = Platform.select({
  ios: 'Georgia',
  android: 'serif',
  default: 'Georgia, serif',
});

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export const borderWidth = {
  hairline: 1,
  crisp: 1.5,
  focus: 2,
} as const;

export const typography = {
  title: {
    fontFamily: editorialSerif,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  heading: {
    fontFamily: editorialSerif,
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  subheading: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  },
  micro: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
} as const satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;

export const shadows = {
  light: {
    card: '0 2px 0 rgba(44, 37, 32, 0.90)',
    raised: '0 3px 0 rgba(44, 37, 32, 0.92)',
    overlay: '0 10px 26px rgba(31, 26, 22, 0.22)',
  },
  dark: {
    card: '0 2px 0 rgba(0, 0, 0, 0.60)',
    raised: '0 3px 0 rgba(0, 0, 0, 0.72)',
    overlay: '0 12px 30px rgba(0, 0, 0, 0.62)',
  },
} as const;

export const motion = {
  fast: 150,
  base: 220,
  slow: 320,
} as const;

export const touchTarget = {
  min: 44,
  fab: 56,
} as const;
