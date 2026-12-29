export type ColorPalette = {
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceSubtle: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;
  accent: string;
  accentPressed: string;
  accentSoft: string;
  accentText: string;
  onAccent: string;
  danger: string;
  dangerPressed: string;
  dangerSoft: string;
  dangerText: string;
  onDanger: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  overlay: string;
  toastBackground: string;
  toastText: string;
  toastAction: string;
  toastSuccess: string;
  toastDanger: string;
};

/**
 * Minimalist Rustic Autumn — blends warm parchment & boho stone/clay neutrals,
 * muted sage-pine primary accents, brick-terracotta destructive cues,
 * warm honey-ochre warnings, and crisp espresso-ink outlines.
 */
export const lightColors: ColorPalette = {
  background: '#F3EDE3',
  surface: '#FCF9F4',
  surfaceElevated: '#FCF9F4',
  surfaceSubtle: '#E9E0D3',
  border: '#CFC4B5',
  borderStrong: '#2C2520',
  text: '#1F1A16',
  textSecondary: '#574D44',
  textMuted: '#6B5F54',
  textInverse: '#FCF9F4',
  accent: '#446860',
  accentPressed: '#34524B',
  accentSoft: '#D5E2DE',
  accentText: '#26433D',
  onAccent: '#FCF9F4',
  danger: '#A94438',
  dangerPressed: '#8C352B',
  dangerSoft: '#F5E2DE',
  dangerText: '#7F2F25',
  onDanger: '#FCF9F4',
  success: '#3A6648',
  successSoft: '#DFECE2',
  warning: '#9A6A1E',
  warningSoft: '#F5ECD7',
  overlay: 'rgba(31, 26, 22, 0.48)',
  toastBackground: '#241E1A',
  toastText: '#F5EFE6',
  toastAction: '#B8D5CE',
  toastSuccess: '#8CB89A',
  toastDanger: '#D98276',
};

export const darkColors: ColorPalette = {
  background: '#171412',
  surface: '#211D1A',
  surfaceElevated: '#292420',
  surfaceSubtle: '#2E2823',
  border: '#3A322B',
  borderStrong: '#63564B',
  text: '#F2EAE0',
  textSecondary: '#C8BDB0',
  textMuted: '#A39688',
  textInverse: '#171412',
  accent: '#8FB3AB',
  accentPressed: '#769C94',
  accentSoft: '#22332F',
  accentText: '#C4DCD6',
  onAccent: '#171412',
  danger: '#D98276',
  dangerPressed: '#C46C60',
  dangerSoft: '#3A211E',
  dangerText: '#F2B6AE',
  onDanger: '#171412',
  success: '#8CB89A',
  successSoft: '#1D3024',
  warning: '#DBB062',
  warningSoft: '#362915',
  overlay: 'rgba(12, 10, 8, 0.72)',
  toastBackground: '#2E2823',
  toastText: '#F5EFE6',
  toastAction: '#A8C9C2',
  toastSuccess: '#8CB89A',
  toastDanger: '#D98276',
};

export const palettes = {
  light: lightColors,
  dark: darkColors,
} as const;

export type SemanticColorKey = keyof ColorPalette;
