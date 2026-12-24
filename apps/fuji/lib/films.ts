import type { Film } from '@fuji-sync/recipes'

// A two-colour look per film simulation for swatches and recipe headers: the
// first colour is its shadows / sky, the second its highlights / skin. Picked
// by eye from Fujifilm's sample images; they are cues, not colour science.

export const FILM_LOOK: Record<Film, readonly [string, string]> = {
  Provia: ['#2f6db3', '#f0c45a'],
  Velvia: ['#0b8a4a', '#e5403a'],
  Astia: ['#7fa9cf', '#f2c2b0'],
  'Pro Neg Hi': ['#4f6f84', '#e6c3a1'],
  'Pro Neg Std': ['#6f8592', '#e7d3be'],
  Monochrome: ['#262626', '#b8b8b8'],
  'Mono+Ye': ['#202020', '#c9c9c9'],
  'Mono+R': ['#121212', '#d9d9d9'],
  'Mono+G': ['#2e2e2e', '#bfbfbf'],
  Sepia: ['#5a412c', '#d8bc93'],
  'Classic Chrome': ['#46676a', '#c69c72'],
  Acros: ['#0e0e0e', '#c8c8c8'],
  'Acros+Ye': ['#141414', '#d0d0d0'],
  'Acros+R': ['#080808', '#dedede'],
  'Acros+G': ['#1a1a1a', '#c2c2c2'],
  Eterna: ['#38585a', '#b3a088'],
  'Classic Neg': ['#356a66', '#d8875a'],
  'Eterna Bleach': ['#45494c', '#a6a092'],
  'Nostalgic Neg': ['#a35e33', '#efbf77'],
  'Reala Ace': ['#2a6a98', '#e4b48a'],
}
