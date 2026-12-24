// Generates the app icon and splash logo from one drawing: the film cartridge
// from ui/FilmCanister.tsx (same 48 x 64 geometry), with its body painted in
// the app's amber accent.
//
//   pnpm --filter fuji-app brand
//
// Writes assets/brand/*.svg (sources) and *.png (what app.config.ts points at).
// The splash (react-native-bootsplash) reads logo.svg directly at prebuild.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

import sharp from 'sharp'

const require = createRequire(import.meta.url)
const { accent } = require('../ui/theme/colors.js')

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'brand')

/** Warm near-black behind the cartridge, shared by the icon and the splash. */
export const BACKGROUND = '#15110e'
const BACKGROUND_TOP = '#2a211a'

const METAL = ['#eef0f3', '#9aa1aa', '#d4d8de', '#7d848d']
// Film base: a translucent warm brown, lighter than in the app so it reads on
// the dark icon background.
const LEADER = ['#5a3a22', '#8a5c36', '#b07a4a']

// Cartridge plus leader spans x 6..47, y 0.5..63 of the 48 x 64 drawing.
const ART = { x: 6, y: 0.5, w: 41, h: 62.5 }

function gradient(id, stops, x2 = 1, y2 = 0) {
  const s = stops
    .map((c, i) => {
      const [color, opacity] = Array.isArray(c) ? c : [c, 1]
      return `<stop offset="${i / (stops.length - 1)}" stop-color="${color}" stop-opacity="${opacity}"/>`
    })
    .join('')
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${s}</linearGradient>`
}

/** The cartridge in full colour, in its 48 x 64 coordinate space. */
function cartridge() {
  const defs = [
    gradient('body', [accent[300], accent[400], accent[600]], 0.35, 1),
    gradient('shade', [
      ['#000', 0.38],
      ['#fff', 0.28],
      ['#fff', 0],
      ['#000', 0.12],
      ['#000', 0.42],
    ]),
    gradient('metal', METAL),
    gradient('leader', LEADER),
  ].join('')
  const holes = [18.5, 23, 27.5]
    .map(
      (y) =>
        `<rect x="43.2" y="${y}" width="2" height="2.4" rx="0.5" fill="${BACKGROUND}" opacity="0.9"/>`,
    )
    .join('')
  return `<defs>${defs}</defs>
    <path d="M34 15 H44.5 Q47 15 47 17.5 V27 L41.5 35 H34 Z" fill="url(#leader)"/>${holes}
    <rect x="19" y="0.5" width="10" height="6" rx="1.6" fill="url(#metal)"/>
    <rect x="6" y="5" width="32" height="6.5" rx="2.2" fill="url(#metal)"/>
    <rect x="6" y="52.5" width="32" height="6.5" rx="2.2" fill="url(#metal)"/>
    <rect x="20.5" y="58.5" width="7" height="4.5" rx="1.2" fill="url(#metal)"/>
    <rect x="8" y="10.5" width="28" height="43" fill="url(#body)"/>
    <rect x="8" y="25" width="28" height="13" fill="#fff" opacity="0.16"/>
    <rect x="8" y="25" width="28" height="0.7" fill="#fff" opacity="0.45"/>
    <rect x="8" y="37.3" width="28" height="0.7" fill="#000" opacity="0.18"/>
    <rect x="8" y="10.5" width="28" height="43" fill="url(#shade)"/>`
}

/** One-colour silhouette (Android themed icon, iOS tinted icon): the shape, with the sprocket holes and label band cut out. */
function silhouette(color) {
  return `<defs><mask id="cut">
      <rect x="0" y="0" width="48" height="64" fill="#fff"/>
      ${[18.5, 23, 27.5].map((y) => `<rect x="43.2" y="${y}" width="2" height="2.4" rx="0.5" fill="#000"/>`).join('')}
      <rect x="8" y="25" width="28" height="1.2" fill="#000"/>
      <rect x="8" y="36.8" width="28" height="1.2" fill="#000"/>
      <rect x="6" y="10.6" width="32" height="1" fill="#000"/>
      <rect x="6" y="51.9" width="32" height="1" fill="#000"/>
    </mask></defs>
    <g mask="url(#cut)" fill="${color}">
      <path d="M34 15 H44.5 Q47 15 47 17.5 V27 L41.5 35 H34 Z"/>
      <rect x="19" y="0.5" width="10" height="6" rx="1.6"/>
      <rect x="6" y="5" width="32" height="6.5" rx="2.2"/>
      <rect x="6" y="52.5" width="32" height="6.5" rx="2.2"/>
      <rect x="20.5" y="58.5" width="7" height="4.5" rx="1.2"/>
      <rect x="8" y="10.5" width="28" height="43"/>
    </g>`
}

/**
 * A square canvas with the cartridge centred and `fill` of the canvas tall.
 * The centre leans left of the art's bounding box, towards the cartridge body,
 * so the leader does not pull the icon off balance.
 */
function square(size, fill, art, background) {
  const scale = (size * fill) / ART.h
  const cx = 24.5 // between the body's centre (22) and the art's (26.5)
  const tx = size / 2 - cx * scale
  const ty = size / 2 - (ART.y + ART.h / 2) * scale
  const bg = background
    ? `<defs>${gradient('bg', [BACKGROUND_TOP, BACKGROUND], 0, 1)}</defs><rect width="${size}" height="${size}" fill="url(#bg)"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${bg}
  <g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale.toFixed(4)})">${art}</g>
</svg>`
}

/** The cartridge alone, tight to its bounds (splash logo). */
function logo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ART.x} ${ART.y} ${ART.w} ${ART.h}" width="${ART.w * 8}" height="${ART.h * 8}">${cartridge()}</svg>`
}

const files = {
  // iOS and the default icon: full-bleed square; iOS rounds the corners.
  icon: square(1024, 0.66, cartridge(), true),
  // iOS 18 dark and tinted variants: the system draws the background.
  'icon-dark': square(1024, 0.66, cartridge(), false),
  'icon-tinted': square(1024, 0.66, silhouette('#ffffff'), false),
  // Android adaptive icon: 108 dp canvas, only the centre 66 dp is always visible.
  'adaptive-foreground': square(1024, 0.5, cartridge(), false),
  'adaptive-monochrome': square(1024, 0.5, silhouette('#ffffff'), false),
  logo: logo(),
}

mkdirSync(OUT, { recursive: true })
for (const [name, svg] of Object.entries(files)) {
  writeFileSync(join(OUT, `${name}.svg`), svg + '\n')
  if (name === 'logo') continue
  await sharp(Buffer.from(svg))
    .png()
    .toFile(join(OUT, `${name}.png`))
}
writeFileSync(join(OUT, 'background.txt'), BACKGROUND + '\n')
console.log(`wrote ${Object.keys(files).length} assets to ${OUT}`)
