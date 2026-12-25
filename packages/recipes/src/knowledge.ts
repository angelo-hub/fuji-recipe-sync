import type { CameraProfile } from './cameras.ts'
import type { Film, Recipe } from './recipe.ts'

// What the assistant knows about film: the film simulations and where they come
// from, the sensor generations and how recipes move between them, and the
// classic film stocks people ask for by name. A small on-device model knows
// little of this and has a few thousand tokens of context, so each request gets
// only the few notes it mentions, one short line each (knowledgeFor).
//
// The stock sketches are starting points in the spirit of each film, written
// for this app; they are not anyone's published recipe. Facts on simulations
// and generations follow Fujifilm's own descriptions and release history.

export interface SimulationNote {
  /** Where it first appeared. */
  since: string
  look: string
}

export const SIMULATIONS: Record<Film, SimulationNote> = {
  Provia: {
    since: 'every X camera',
    look: 'Standard. Balanced colour and contrast, after Provia slide film; the neutral start.',
  },
  Velvia: {
    since: 'every X camera',
    look: 'Vivid. High saturation and contrast for landscapes, after Velvia slide film.',
  },
  Astia: {
    since: 'every X camera',
    look: 'Soft. Gentle contrast with saturated but flattering colour, after Astia slide film.',
  },
  'Pro Neg Hi': {
    since: 'X-Pro1, 2012',
    look: 'Portrait negative with a little more contrast; natural skin, muted colour.',
  },
  'Pro Neg Std': {
    since: 'X-Pro1, 2012',
    look: 'The softest tones and lowest saturation, after studio portrait negative (Pro 160NS).',
  },
  Monochrome: { since: 'every X camera', look: 'Plain black and white.' },
  'Mono+Ye': {
    since: 'every X camera',
    look: 'Black and white through a yellow filter: skies a little darker.',
  },
  'Mono+R': {
    since: 'every X camera',
    look: 'Black and white through a red filter: dark skies, strong contrast.',
  },
  'Mono+G': {
    since: 'every X camera',
    look: 'Black and white through a green filter: lighter foliage, smoother skin.',
  },
  Sepia: { since: 'every X camera', look: 'Brown-toned black and white, like an old print.' },
  'Classic Chrome': {
    since: 'X30 and X100T, 2014',
    look: 'Muted colour, deeper shadow contrast, cyan-leaning blues: documentary slide film. The base of most Kodachrome and Kodak recipes.',
  },
  Acros: {
    since: 'X-Pro2, 2016 (X-Trans III)',
    look: 'Fine black and white with rich midtones and film-like grain at high ISO, after Neopan Acros 100.',
  },
  'Acros+Ye': { since: 'X-Pro2, 2016', look: 'Acros through a yellow filter.' },
  'Acros+R': { since: 'X-Pro2, 2016', look: 'Acros through a red filter: dark skies, punchy.' },
  'Acros+G': { since: 'X-Pro2, 2016', look: 'Acros through a green filter: smoother skin.' },
  Eterna: {
    since: 'X-H1, 2018',
    look: 'Cinema film: low saturation, soft highlights, deep but open shadows, after Eterna motion picture stock.',
  },
  'Classic Neg': {
    since: 'X-Pro3, 2019 (X-Trans IV)',
    look: 'Snapshot colour negative after Superia: hard tonality, cyan-green shadows, warm-magenta highlights.',
  },
  'Eterna Bleach': {
    since: 'X-T4, 2020',
    look: 'Bleach bypass: very low saturation, high contrast, a silvery gritty look.',
  },
  'Nostalgic Neg': {
    since: 'GFX100S 2021; X-H2S 2022 in the X series',
    look: 'Amber highlights and rich shadows, after 1970s American "New Color" prints.',
  },
  'Reala Ace': {
    since: 'GFX100 II 2023; X100VI 2024 in the X series',
    look: 'Faithful colour with harder tonality, after Superia Reala 100.',
  },
}

export interface Generation {
  id: string
  /** Matches the generation or its cameras in a request. */
  test: RegExp
  note: string
}

export const GENERATIONS: readonly Generation[] = [
  {
    id: 'Bayer',
    test: /\bbayer\b|\bx-?a\d|\bxf10\b|\bx-?t1\d\d\b/i,
    note: 'Bayer bodies (X-A series, X-T100, XF10) render differently from X-Trans; their recipes are only a rough guide.',
  },
  {
    id: 'X-Trans I',
    test: /x-?trans\s*(i|1)\b|\bx-?pro1\b|\bx-?e1\b|\bx-?m1\b/i,
    note: 'X-Trans I (2012: X-Pro1, X-E1, X-M1), 16 MP: Provia to Pro Neg only, no grain or Color Chrome.',
  },
  {
    id: 'X-Trans II',
    test: /x-?trans\s*(ii|2)\b|\bx100s\b|\bx100t\b|\bx-?t1\b|\bx-?e2s?\b|\bx70\b/i,
    note: 'X-Trans II (2013-14: X100S, X-T1, X-E2, X100T), 16 MP: Classic Chrome arrived here; no Acros, grain or Color Chrome.',
  },
  {
    id: 'X-Trans III',
    test: /x-?trans\s*(iii|3)\b|\bx-?pro2\b|\bx-?t2\d?\b|\bx100f\b|\bx-?e3\b|\bx-?h1\b/i,
    note: 'X-Trans III (2016-18: X-Pro2, X-T2, X-T20, X100F, X-E3, X-H1), 24 MP: added Acros and Grain (weak or strong, no size); Eterna and Color Chrome only on the X-H1. Its recipes work on newer cameras: read grain as small, Color Chrome FX Blue and Clarity as off.',
  },
  {
    id: 'X-Trans IV',
    test: /x-?trans\s*(iv|4)\b|\bx-?t3\d?\b|\bx-?t4\b|\bx-?pro3\b|\bx100v\b|\bx-?s10\b|\bx-?e4\b/i,
    note: 'X-Trans IV (2018-21: X-T3, X-T30, X-Pro3, X100V, X-T4, X-S10, X-E4), 26 MP: Classic Neg, Color Chrome FX Blue, grain size, tones in half steps, Clarity from the X-Pro3, Eterna Bleach from the X-T4.',
  },
  {
    id: 'X-Trans V',
    test: /x-?trans\s*(v|5)\b|\bx-?h2s?\b|\bx-?t5\d?\b|\bx100vi\b|\bx-?e5\b|\bx-?s20\b|\bx-?m5\b/i,
    note: 'X-Trans V (2022-: X-H2S, X-H2, X-T5, X100VI, X-T50, X-E5; X-S20 and X-M5 pair the 26 MP sensor with X-Processor 5 and take X-Trans V recipes): Nostalgic Neg and Reala Ace. Blues render deeper on most films, so an X-Trans IV recipe may want one step less Color Chrome FX Blue, and the reverse going back.',
  },
]

export type StockKind = 'colour negative' | 'slide' | 'black and white' | 'cinema' | 'instant'

export interface FilmStock {
  name: string
  /** Matches the stock in a request ("portra", "tri-x"). */
  test: RegExp
  kind: StockKind
  era: string
  look: string
  /** A starting recipe in the spirit of the stock; `name` is the stock's short name. */
  sketch: Recipe
  /** Used when the camera lacks the sketch's film. */
  fallback?: Film
}

export const STOCKS: readonly FilmStock[] = [
  {
    name: 'Kodachrome 64',
    test: /\bkodachrome\b/i,
    kind: 'slide',
    era: '1974-2009',
    look: 'warm, saturated reds and yellows, deep contrasty shadows, the National Geographic look',
    sketch: {
      name: 'Kodachrome 64',
      film: 'Classic Chrome',
      grain: 'weak-small',
      color_chrome: 'strong',
      fx_blue: 'weak',
      wb: 'daylight',
      wb_shift: [2, -5],
      dr: 200,
      highlight: 0,
      shadow: 1,
      color: 2,
    },
  },
  {
    name: 'Ektachrome E100',
    test: /\bektachrome\b|\be100\b/i,
    kind: 'slide',
    era: '1946-, E100 since 2018',
    look: 'clean, cool-neutral colour, fine grain, crisp blues',
    sketch: {
      name: 'Ektachrome',
      film: 'Provia',
      color_chrome: 'weak',
      fx_blue: 'strong',
      wb: 'daylight',
      wb_shift: [-1, 1],
      highlight: 0.5,
      shadow: 0.5,
      color: 1,
    },
  },
  {
    name: 'Kodak Portra 400',
    test: /\bportra(\s*400)?\b(?!\s*(160|800))/i,
    kind: 'colour negative',
    era: '1998-',
    look: 'warm natural skin, soft highlights, gentle saturation, fine grain; forgiving of overexposure',
    sketch: {
      name: 'Portra 400',
      film: 'Classic Chrome',
      grain: 'weak-small',
      color_chrome: 'strong',
      fx_blue: 'weak',
      wb: 'daylight',
      wb_shift: [3, -4],
      dr: 400,
      highlight: -1,
      shadow: -0.5,
      color: 1,
      shoot: { ev: [0.33, 0.67] },
    },
  },
  {
    name: 'Kodak Portra 160',
    test: /\bportra\s*160\b/i,
    kind: 'colour negative',
    era: '1998-',
    look: 'softer and cooler than Portra 400, low saturation, very fine grain',
    sketch: {
      name: 'Portra 160',
      film: 'Pro Neg Std',
      grain: 'weak-small',
      color_chrome: 'weak',
      wb: 'daylight',
      wb_shift: [2, -3],
      dr: 200,
      highlight: -1,
      shadow: -1,
    },
  },
  {
    name: 'Kodak Portra 800',
    test: /\bportra\s*800\b/i,
    kind: 'colour negative',
    era: '1998-',
    look: 'warmer and more saturated than Portra 400, visible grain, good in low light',
    sketch: {
      name: 'Portra 800',
      film: 'Classic Chrome',
      grain: 'strong-small',
      color_chrome: 'strong',
      fx_blue: 'weak',
      wb: 'daylight',
      wb_shift: [4, -5],
      dr: 400,
      highlight: -0.5,
      color: 2,
    },
  },
  {
    name: 'Kodak Ektar 100',
    test: /\bektar\b/i,
    kind: 'colour negative',
    era: '2008-',
    look: 'the most saturated negative: vivid reds and blues, fine grain, punchy',
    sketch: {
      name: 'Ektar 100',
      film: 'Velvia',
      color_chrome: 'strong',
      fx_blue: 'strong',
      wb: 'daylight',
      wb_shift: [1, -2],
      shadow: 0.5,
    },
  },
  {
    name: 'Kodak Gold 200',
    test: /\bkodak\s*gold\b|\bgold\s*200\b/i,
    kind: 'colour negative',
    era: '1988-',
    look: 'golden yellows and warm skin, slightly soft, the family snapshot of the 80s and 90s',
    sketch: {
      name: 'Gold 200',
      film: 'Classic Chrome',
      grain: 'weak-small',
      color_chrome: 'strong',
      fx_blue: 'weak',
      wb: 'daylight',
      wb_shift: [4, -6],
      dr: 200,
      shadow: -0.5,
      color: 2,
    },
  },
  {
    name: 'Kodak Ultramax 400',
    test: /\bultra\s*max\b/i,
    kind: 'colour negative',
    era: '1990s-',
    look: 'warm, punchy consumer colour with more grain than Gold',
    sketch: {
      name: 'Ultramax 400',
      film: 'Classic Neg',
      grain: 'strong-small',
      color_chrome: 'strong',
      wb: 'daylight',
      wb_shift: [3, -4],
      highlight: 0.5,
      shadow: 0.5,
      color: 2,
    },
  },
  {
    name: 'Kodak ColorPlus 200',
    test: /\bcolou?r\s*plus\b/i,
    kind: 'colour negative',
    era: '1990s-',
    look: 'budget warm colour, slightly muted greens, visible grain',
    sketch: {
      name: 'ColorPlus 200',
      film: 'Classic Chrome',
      grain: 'strong-small',
      color_chrome: 'weak',
      wb: 'daylight',
      wb_shift: [3, -3],
      color: 1,
    },
  },
  {
    name: 'Kodak Tri-X 400',
    test: /\btri-?x\b/i,
    kind: 'black and white',
    era: '1954-',
    look: 'gritty, contrasty black and white with strong grain; street and photojournalism',
    sketch: {
      name: 'Tri-X 400',
      film: 'Acros+Ye',
      grain: 'strong-large',
      highlight: 1,
      shadow: 1.5,
      sharpness: 1,
    },
  },
  {
    name: 'Kodak T-Max',
    test: /\bt-?max\b/i,
    kind: 'black and white',
    era: '1986-',
    look: 'fine grain, smooth tones, a clean modern black and white',
    sketch: {
      name: 'T-Max',
      film: 'Acros',
      grain: 'weak-small',
      highlight: 0.5,
      shadow: 0.5,
    },
  },
  {
    name: 'Ilford HP5 Plus',
    test: /\bhp5\b/i,
    kind: 'black and white',
    era: '1935- as HP, HP5 Plus since 1989',
    look: 'classic black and white, moderate contrast, visible grain, pushes well',
    sketch: { name: 'HP5 Plus', film: 'Acros', grain: 'strong-small', shadow: 1 },
  },
  {
    name: 'Fujicolor Superia 400',
    test: /\bsuperia\b(?!\s*reala)/i,
    kind: 'colour negative',
    era: '1998-2020s',
    look: 'cool green shadows, magenta-warm highlights, punchy snapshot colour; Classic Neg is modelled on it',
    sketch: {
      name: 'Superia 400',
      film: 'Classic Neg',
      grain: 'weak-small',
      color_chrome: 'weak',
      wb: 'daylight',
      wb_shift: [0, -1],
      highlight: 0.5,
      shadow: 0.5,
    },
  },
  {
    name: 'Fujicolor Pro 400H',
    test: /\b(pro\s*)?400h\b/i,
    kind: 'colour negative',
    era: '2004-2021',
    look: 'pastel, airy colour with cyan-green tints, best overexposed; wedding film',
    sketch: {
      name: 'Pro 400H',
      film: 'Pro Neg Std',
      grain: 'weak-small',
      wb: 'daylight',
      wb_shift: [-1, 1],
      dr: 400,
      highlight: -1,
      shadow: -1,
      color: 1,
      shoot: { ev: [0.67, 1] },
    },
  },
  {
    name: 'Fujicolor C200',
    test: /\bc200\b|\bfujicolou?r\s*200\b/i,
    kind: 'colour negative',
    era: '1990s-',
    look: 'cool, slightly green everyday colour, gentle contrast',
    sketch: {
      name: 'C200',
      film: 'Classic Neg',
      grain: 'weak-small',
      wb: 'daylight',
      wb_shift: [-1, 1],
    },
  },
  {
    name: 'Fujichrome Velvia 50',
    test: /\bvelvia\s*50\b|\bfujichrome\s*velvia\b/i,
    kind: 'slide',
    era: '1990-',
    look: 'extreme saturation and deep contrast, made for landscapes',
    sketch: {
      name: 'Velvia 50',
      film: 'Velvia',
      color_chrome: 'strong',
      fx_blue: 'strong',
      wb: 'daylight',
      highlight: 0.5,
      shadow: 1,
      color: 2,
      sharpness: 1,
    },
  },
  {
    name: 'Fujifilm Neopan Acros 100',
    test: /\bneopan\b/i,
    kind: 'black and white',
    era: '1990s-2018, Acros II since 2019',
    look: 'very fine grain, smooth long tones',
    sketch: { name: 'Neopan Acros', film: 'Acros', grain: 'weak-small', shadow: 0.5 },
  },
  {
    name: 'CineStill 800T',
    test: /\bcine\s*still\s*800\s*t?\b|\b800t\b|\bvision\s*3?\s*500t\b|\b500t\b/i,
    kind: 'cinema',
    era: 'Vision3 500T since 2007, CineStill since 2012',
    look: 'tungsten-balanced: cool blue-teal at night and in daylight, warm under street lights; red halation glow (not possible in camera)',
    sketch: {
      name: 'CineStill 800',
      film: 'Classic Neg',
      grain: 'strong-small',
      color_chrome: 'strong',
      fx_blue: 'weak',
      wb: 'auto',
      wb_shift: [-2, 3],
      dr: 400,
      highlight: -1,
      shadow: 1,
      color: 1,
    },
  },
  {
    name: 'CineStill 50D',
    test: /\bcine\s*still\s*50\s*d?\b|\b50d\b|\b250d\b|\bvision\s*3\b(?!\s*500\s*t)/i,
    kind: 'cinema',
    era: 'Vision3 since 2007, CineStill 50D since 2013',
    look: 'daylight motion picture film: clean, slightly cool, wide latitude, soft highlights',
    sketch: {
      name: 'CineStill 50',
      film: 'Eterna',
      grain: 'weak-small',
      color_chrome: 'weak',
      wb: 'daylight',
      wb_shift: [-1, 1],
      dr: 400,
      highlight: -0.5,
      shadow: 0.5,
      color: 2,
    },
  },
  {
    name: 'Agfa Vista 200',
    test: /\bagfa\b/i,
    kind: 'colour negative',
    era: '2000s-2018',
    look: 'saturated reds, punchy contrast, slightly cool shadows',
    sketch: {
      name: 'Agfa Vista',
      film: 'Classic Neg',
      grain: 'weak-small',
      color_chrome: 'strong',
      wb: 'daylight',
      wb_shift: [1, -1],
      shadow: 0.5,
      color: 2,
    },
  },
  {
    name: 'Polaroid',
    test: /\bpolaroid\b|\binstant\s*film\b|\binstax\b/i,
    kind: 'instant',
    era: '1948-',
    look: 'faded, low contrast, lifted blacks, cool green or warm cast, soft detail',
    sketch: {
      name: 'Instant',
      film: 'Classic Chrome',
      grain: 'strong-large',
      wb: 'daylight',
      wb_shift: [-2, 1],
      highlight: -1,
      shadow: -2,
      color: -1,
      sharpness: -2,
    },
  },
  {
    name: '1970s New Color prints',
    test: /\b(19)?70s\b|\bseventies\b|\bnew\s*colou?r\b|\beggleston\b|\bstephen\s*shore\b|\bkodacolou?r\b/i,
    kind: 'colour negative',
    era: '1970s',
    look: 'amber highlights, rich warm shadows, faded print colour; Nostalgic Neg is modelled on it',
    sketch: {
      name: 'New Color',
      film: 'Nostalgic Neg',
      grain: 'weak-small',
      color_chrome: 'weak',
      wb: 'daylight',
      wb_shift: [2, -3],
      dr: 200,
      highlight: -0.5,
      color: 1,
    },
    fallback: 'Classic Neg',
  },
]

/** The stock's sketch with a film the camera has. */
export function stockSketch(stock: FilmStock, camera: CameraProfile): Recipe {
  if (camera.films.includes(stock.sketch.film) || stock.fallback === undefined) return stock.sketch
  return { ...stock.sketch, film: stock.fallback }
}

/** Stocks a request names, in the order they appear in the text. */
export function stocksIn(text: string): FilmStock[] {
  const found = STOCKS.map((s) => ({ s, at: text.search(s.test) })).filter((x) => x.at >= 0)
  found.sort((a, b) => a.at - b.at)
  return found.map((x) => x.s)
}

// A whole name: "Acros recipe" is Acros, not Acros+R. Longer spellings are aliases.
const simTest = (film: Film): RegExp =>
  new RegExp(`\\b${film.replace(/\+/g, '\\s*\\+?\\s*').replace(/ /g, '\\s*')}\\b`, 'i')

/** Other ways people name a simulation. */
const SIM_ALIASES: [RegExp, Film][] = [
  [/\bbleach\s*bypass\b/i, 'Eterna Bleach'],
  [/\bnostalgic\b/i, 'Nostalgic Neg'],
  [/\bclassic\s*negative\b/i, 'Classic Neg'],
  [/\bpro\s*neg(ative)?\.?\s*high\b/i, 'Pro Neg Hi'],
  [/\bpro\s*neg(ative)?\.?\s*standard\b/i, 'Pro Neg Std'],
  [/\breala\b/i, 'Reala Ace'],
]

/** Film simulations a request names, longest name first so "Classic Neg" wins over "Neg". */
export function simulationsIn(text: string): Film[] {
  const films = (Object.keys(SIMULATIONS) as Film[]).sort((a, b) => b.length - a.length)
  const out: Film[] = []
  for (const [re, f] of SIM_ALIASES) if (re.test(text)) out.push(f)
  let rest = text
  for (const f of films) {
    const re = simTest(f)
    if (re.test(rest)) {
      if (!out.includes(f)) out.push(f)
      rest = rest.replace(re, ' ')
    }
  }
  return out
}

const ISO = '(?:25|50|64|80|100|125|160|200|250|320|400|500|640|800|1600|3200)'
/** "Natura 1600", "Lomo 800", "Fomapan 400": a name and a film speed. */
const NAMED_SPEED = new RegExp(
  `\\b((?:[a-z][\\w-]*\\s+){0,2}[a-z][\\w-]*)\\s+(${ISO}[a-z]{0,2})\\b`,
  'gi',
)
/** "Aerochrome", "Technicolor": film names that end like one. */
const FILM_SUFFIX = /\b([a-z]+(?:chrome|color|colour))\b/gi
/** "Lomography film", "Svema stock". */
const FILM_WORD = /\b((?:[a-z][\w-]*\s+)?[a-z][\w-]*)\s+(?:film|stock|emulsion)\b/gi
/** Words that are not a film's name, dropped from the front of a match. */
const NOT_A_NAME = new Set(
  (
    'a an the my this that some any it its like look looks feel style vibe make give more less ' +
    'with for of to and but or at on in shot shoot shooting push pushed pull pulled iso asa speed ' +
    'set use try old classic vintage expired real analog analogue color colour black white mono ' +
    'slide negative positive cinema motion movie instant b&w bw kodak fuji fujifilm ilford agfa ' +
    'film stock under over about around than compare vs versus between ' +
    // Settings that come with a number: "white balance 3200", "exposure +1".
    'balance wb kelvin temperature temp exposure ev shutter aperture sharpness highlight ' +
    'highlights shadow shadows tone tones clarity grain noise nr dr dynamic range'
  ).split(' '),
)

/** The name in a phrase, without the words in front that aren't part of it. */
const trimName = (phrase: string): string => {
  const words = phrase.toLowerCase().split(/\s+/)
  while (words.length > 0 && NOT_A_NAME.has(words[0]!)) words.shift()
  return words.join(' ')
}

const known = (topic: string): boolean =>
  stocksIn(topic).length > 0 || simulationsIn(topic).length > 0

/** Film names a request may hold, in the order of the searches below. */
function* filmCandidates(text: string): Generator<string> {
  for (const m of text.matchAll(NAMED_SPEED)) {
    const words = m[1]!.toLowerCase().split(/\s+/)
    // "set ISO 400", "shoot at 800": a speed setting, not a film.
    if (NOT_A_NAME.has(words[words.length - 1]!)) continue
    const name = trimName(m[1]!)
    if (name !== '') yield `${name} ${m[2]!.toLowerCase()}`
  }
  for (const m of text.matchAll(FILM_SUFFIX)) yield m[1]!.toLowerCase()
  for (const m of text.matchAll(FILM_WORD)) {
    const name = trimName(m[1]!)
    if (name !== '') yield `${name} film`
  }
}

/**
 * The first film a request names that the knowledge base doesn't cover, worth
 * a lookup ("natura 1600", "aerochrome"); undefined when there is none.
 */
export function unknownFilmIn(text: string): string | undefined {
  for (const topic of filmCandidates(text)) if (!known(topic)) return topic
  return undefined
}

/** Notes sent with one request. Each line costs ~40 tokens of a small context. */
export const KNOWLEDGE_LINES = 5

const PORTING =
  /\b(x-?trans|sensor|generation|older|newer|port|convert|compatib\w*|bayer|x-?[a-z]{0,3}\d+\w*)\b/i

export interface Knowledge {
  lines: string[]
  stocks: FilmStock[]
}

/**
 * The notes that bear on a request: stocks and simulations it names, the
 * generations it mentions, and the current film when given. Short, one line each.
 */
export function knowledgeFor(
  request: string,
  camera: CameraProfile,
  opts: { film?: Film; max?: number; sketches?: boolean } = {},
): Knowledge {
  const max = opts.max ?? KNOWLEDGE_LINES
  const lines: string[] = []
  const stocks = stocksIn(request).slice(0, 2)
  for (const s of stocks) {
    const sketch = stockSketch(s, camera)
    const { name: _n, shoot, ...settings } = sketch
    const start = { ...settings, ...(shoot?.ev !== undefined ? { ev: shoot.ev[0] } : {}) }
    lines.push(
      `${s.name} (${s.kind}, ${s.era}): ${s.look}.` +
        (opts.sketches === false ? '' : ` Starting point: ${JSON.stringify(start)}`),
    )
  }
  const films = simulationsIn(request)
  if (opts.film !== undefined && !films.includes(opts.film)) films.push(opts.film)
  for (const s of stocks) {
    const f = stockSketch(s, camera).film
    if (!films.includes(f)) films.push(f)
  }
  for (const f of films) {
    const n = SIMULATIONS[f]
    const missing = camera.films.includes(f) ? '' : ` Not on the ${camera.name}.`
    lines.push(`${f} film simulation (since ${n.since}): ${n.look}${missing}`)
  }
  if (PORTING.test(request)) {
    const mine = GENERATIONS.find((g) => g.test.test(camera.name))
    const named = GENERATIONS.filter((g) => g.test.test(request) && g !== mine)
    for (const g of named) lines.push(g.note)
    if (mine !== undefined) lines.push(`The user's ${camera.name}: ${mine.note}`)
  }
  return { lines: lines.slice(0, max), stocks }
}
