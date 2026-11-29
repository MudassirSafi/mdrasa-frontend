import { colors } from './colors';
import { spacing, radius, typography, shadows } from './spacing';

export const theme = {
  colors,
  spacing,
  radius,
  typography,
  shadows,
};

export type Theme = typeof theme;
export { colors, spacing, radius, typography, shadows };
