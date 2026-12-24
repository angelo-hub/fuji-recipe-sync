// The app's colour tokens, in CommonJS so tailwind.config.js and the TypeScript
// side (lib/theme.ts) read the same values. Tailwind's neutral scale carries the
// surfaces; these are the few colours that need a name of their own.

/** One accent for links, selected states, progress and the header tint: a warm film-stock amber. */
const accent = {
  50: '#fff8eb',
  100: '#feeac7',
  200: '#fdd28a',
  300: '#fcb54d',
  400: '#fb9b24',
  500: '#f5790b',
  600: '#d95606',
  700: '#b43909',
  800: '#922c0e',
  900: '#78250f',
}

module.exports = {
  accent,
  /** TextInput placeholder, both schemes (neutral-400). */
  placeholder: '#9ca3af',
  /** Navigation header background and the grouped canvas behind cards. */
  header: { light: '#ffffff', dark: '#1c1c1e' },
  canvas: { light: '#f2f2f7', dark: '#000000' },
  /** Grouped cells (iOS secondarySystemGroupedBackground). */
  card: { light: '#ffffff', dark: '#1c1c1e' },
  /** Controls inside a card: chips, stepper buttons, quiet buttons (tertiary fill). */
  fill: { light: '#f0f0f5', dark: '#2c2c2e' },
  /** Hairlines between rows. */
  sep: { light: '#e5e5ea', dark: '#38383a' },
  /** Primary text, for the few native props that cannot take a class. */
  ink: { light: '#0a0a0a', dark: '#fafafa' },
  /** Default icon tint: neutral-500 / neutral-400. */
  iconMuted: { light: '#737373', dark: '#a3a3a3' },
  /** Spinner on a filled (dark) button vs. on a surface. */
  onFill: '#ffffff',
  /** Status dots. */
  ok: '#10b981',
  warn: '#f59e0b',
  bad: '#ef4444',
  /**
   * iOS system colours for icon tiles, light and dark variants. Tiles use them
   * like the Settings app: a coloured rounded square with a white glyph.
   */
  system: {
    orange: { light: '#ff9500', dark: '#ff9f0a' },
    blue: { light: '#007aff', dark: '#0a84ff' },
    green: { light: '#34c759', dark: '#30d158' },
    indigo: { light: '#5856d6', dark: '#5e5ce6' },
    pink: { light: '#ff2d55', dark: '#ff375f' },
    teal: { light: '#30b0c7', dark: '#40c8e0' },
    red: { light: '#ff3b30', dark: '#ff453a' },
    yellow: { light: '#ffcc00', dark: '#ffd60a' },
    purple: { light: '#af52de', dark: '#bf5af2' },
    brown: { light: '#a2845e', dark: '#ac8e68' },
    gray: { light: '#8e8e93', dark: '#98989d' },
  },
  /** Letter-spacing for the small-caps section labels. */
  capsTracking: '0.14em',
}
