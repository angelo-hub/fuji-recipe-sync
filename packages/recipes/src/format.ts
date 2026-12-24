import {
  isMono,
  TONES,
  withDefaults,
  type DrPriority,
  type Grain,
  type IsoSetting,
  type Level,
  type Recipe,
  type ToneKey,
  type WhiteBalance,
} from './recipe.ts'

/** +1.5, -2, 0 — how the camera shows tone values. */
export function formatSigned(v: number): string {
  if (v === 0) return '0'
  const s = Number.isInteger(v) ? String(Math.abs(v)) : Math.abs(v).toFixed(1)
  return `${v > 0 ? '+' : '-'}${s}`
}

const GRAIN_LABELS: Record<Grain, string> = {
  off: 'Off',
  'weak-small': 'Weak, small',
  'strong-small': 'Strong, small',
  'weak-large': 'Weak, large',
  'strong-large': 'Strong, large',
}
export function grainLabel(g: Grain): string {
  return GRAIN_LABELS[g]
}

export function levelLabel(l: Level): string {
  return l === 'off' ? 'Off' : l === 'weak' ? 'Weak' : 'Strong'
}

const WB_LABELS: Record<string, string> = {
  auto: 'Auto',
  'auto-white': 'Auto (white priority)',
  'auto-ambience': 'Auto (ambience priority)',
  daylight: 'Daylight',
  shade: 'Shade',
  incandescent: 'Incandescent',
  fluor1: 'Fluorescent 1',
  fluor2: 'Fluorescent 2',
  fluor3: 'Fluorescent 3',
  underwater: 'Underwater',
}
export function wbLabel(wb: WhiteBalance): string {
  return typeof wb === 'number' ? `${wb}K` : (WB_LABELS[wb] ?? wb)
}

export function drLabel(dr: number): string {
  return dr === 0 ? 'Unchanged' : `DR${dr}`
}

export interface SettingLine {
  label: string
  value: string
}

/** Every setting of a recipe as label / value rows, in the order the camera's menu lists them. */
export function describe(r: Recipe): SettingLine[] {
  const f = withDefaults(r)
  const mono = isMono(f.film)
  const lines: SettingLine[] = [
    { label: 'Film simulation', value: f.film },
    { label: 'Grain', value: grainLabel(f.grain) },
  ]
  if (!mono) {
    lines.push({ label: 'Color Chrome', value: levelLabel(f.color_chrome) })
    lines.push({ label: 'Color Chrome FX Blue', value: levelLabel(f.fx_blue) })
  }
  const shift = mono ? '' : `  R${formatSigned(f.wb_shift[0])} B${formatSigned(f.wb_shift[1])}`
  lines.push({ label: 'White balance', value: `${wbLabel(f.wb)}${shift}` })
  lines.push({ label: 'Dynamic range', value: drLabel(f.dr) })
  for (const key of Object.keys(TONES) as ToneKey[]) {
    if (mono && key === 'color') continue
    lines.push({ label: TONES[key].label, value: formatSigned(f[key]) })
  }
  return lines
}

/** One short line for list rows: "Classic Chrome · Auto R+2 B-4 · DR400". */
export function summary(r: Recipe): string {
  const f = withDefaults(r)
  const parts: string[] = [f.film]
  const shift =
    isMono(f.film) || (f.wb_shift[0] === 0 && f.wb_shift[1] === 0)
      ? ''
      : ` R${formatSigned(f.wb_shift[0])} B${formatSigned(f.wb_shift[1])}`
  parts.push(`${wbLabel(f.wb)}${shift}`)
  if (f.dr !== 0) parts.push(drLabel(f.dr))
  return parts.join(' · ')
}

/** ISO 400 · Auto · Auto, up to 6400 · Auto, 320–6400 */
export function isoLabel(iso: IsoSetting): string {
  if (!iso.auto) return `ISO ${iso.min ?? iso.max ?? ''}`.trim()
  if (iso.min !== undefined && iso.max !== undefined) return `Auto, ${iso.min}–${iso.max}`
  if (iso.max !== undefined) return `Auto, up to ${iso.max}`
  if (iso.min !== undefined) return `Auto, from ${iso.min}`
  return 'Auto'
}

/** EV the way the camera shows it: 0, +1/3, -2/3, +1, +1 1/3. */
export function evLabel(ev: number): string {
  const thirds = Math.round(ev * 3)
  if (thirds === 0) return '0'
  const sign = thirds > 0 ? '+' : '-'
  const whole = Math.floor(Math.abs(thirds) / 3)
  const rest = Math.abs(thirds) % 3
  const frac = rest === 0 ? '' : `${rest}/3`
  return `${sign}${whole > 0 ? whole : ''}${whole > 0 && frac !== '' ? ' ' : ''}${frac}`
}

export function evRangeLabel([from, to]: [number, number]): string {
  return from === to ? evLabel(from) : `${evLabel(from)} to ${evLabel(to)}`
}

export function drPriorityLabel(p: DrPriority): string {
  return p === 'off' ? 'Off' : p === 'weak' ? 'Weak' : p === 'strong' ? 'Strong' : 'Auto'
}

/** The recipe's shooting notes (ISO, exposure, D-Range Priority) as rows; empty when it has none. */
export function describeShooting(r: Recipe): SettingLine[] {
  const s = r.shoot
  if (s === undefined) return []
  const lines: SettingLine[] = []
  if (s.iso !== undefined) lines.push({ label: 'ISO', value: isoLabel(s.iso) })
  if (s.ev !== undefined) lines.push({ label: 'Exposure compensation', value: evRangeLabel(s.ev) })
  if (s.dr_priority !== undefined)
    lines.push({ label: 'D-Range Priority', value: drPriorityLabel(s.dr_priority) })
  return lines
}
