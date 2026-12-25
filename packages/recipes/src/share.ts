import {
  drPriorityLabel,
  evLabel,
  formatSigned,
  grainLabel,
  levelLabel,
  wbLabel,
} from './format.ts'
import { isMono, withDefaults, type IsoSetting, type Recipe } from './recipe.ts'

// A recipe as the text people post: one "Label: value" line per setting, the
// way recipe sites write them. importRecipeText reads it back, so a shared
// recipe can be pasted (or opened as a link) into the app on another phone.

function isoLine(iso: IsoSetting): string {
  if (!iso.auto) return `ISO ${iso.min ?? iso.max}`
  if (iso.min !== undefined && iso.max !== undefined) return `Auto, ISO ${iso.min} to ${iso.max}`
  if (iso.max !== undefined) return `Auto, up to ISO ${iso.max}`
  if (iso.min !== undefined) return `Auto, from ISO ${iso.min}`
  return 'Auto'
}

/** The recipe as settings lines, starting with its name. */
export function recipeLines(r: Recipe): string[] {
  const f = withDefaults(r)
  const mono = isMono(f.film)
  const lines = [
    `Name: ${f.name}`,
    `Film Simulation: ${f.film}`,
    `Grain Effect: ${grainLabel(f.grain)}`,
  ]
  if (!mono) {
    lines.push(`Color Chrome Effect: ${levelLabel(f.color_chrome)}`)
    lines.push(`Color Chrome FX Blue: ${levelLabel(f.fx_blue)}`)
  }
  const [red, blue] = f.wb_shift
  const shift = mono ? '' : `, ${formatSigned(red)} Red & ${formatSigned(blue)} Blue`
  lines.push(`White Balance: ${wbLabel(f.wb)}${shift}`)
  if (f.dr !== 0) lines.push(`Dynamic Range: DR${f.dr}`)
  lines.push(`Highlight: ${formatSigned(f.highlight)}`)
  lines.push(`Shadow: ${formatSigned(f.shadow)}`)
  if (!mono) lines.push(`Color: ${formatSigned(f.color)}`)
  lines.push(`Sharpness: ${formatSigned(f.sharpness)}`)
  lines.push(`High ISO NR: ${formatSigned(f.nr)}`)
  lines.push(`Clarity: ${formatSigned(f.clarity)}`)
  const s = r.shoot
  if (s?.dr_priority !== undefined)
    lines.push(`D-Range Priority: ${drPriorityLabel(s.dr_priority)}`)
  if (s?.iso !== undefined) lines.push(`ISO: ${isoLine(s.iso)}`)
  if (s?.ev !== undefined) {
    const [from, to] = s.ev
    lines.push(
      `Exposure Compensation: ${from === to ? evLabel(from) : `${evLabel(from)} to ${evLabel(to)}`}`,
    )
  }
  return lines
}

export const SHARE_SCHEME = 'fujirecipes'

/** A link that opens the recipe in the app's import screen. */
export function recipeLink(r: Recipe): string {
  return `${SHARE_SCHEME}://import?text=${encodeURIComponent(recipeLines(r).join('\n'))}`
}

/** The message for a share sheet: settings first, then where it came from. */
export function shareMessage(
  r: Recipe,
  source?: { title: string; url: string; author?: string; site?: string },
): string {
  const parts = [recipeLines(r).join('\n')]
  if (source !== undefined && source.url !== '') {
    // Credit the recipe's author and site, not just the link.
    const by = [
      source.author !== undefined && source.author !== '' ? `by ${source.author}` : '',
      source.site !== undefined && source.site !== '' ? `(${source.site})` : '',
    ]
      .filter(Boolean)
      .join(' ')
    parts.push(`Recipe: ${source.title}${by !== '' ? ` ${by}` : ''}\n${source.url}`)
  }
  return parts.join('\n\n')
}
