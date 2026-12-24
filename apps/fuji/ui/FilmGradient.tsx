import type { Film } from '@fuji-sync/recipes'
import React, { useId } from 'react'
import { StyleSheet } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { FILM_LOOK } from '@/lib/films'

// A film simulation's look as a smooth diagonal gradient that fills its parent,
// with a soft dark scrim along the bottom so white text on it stays legible.
// The same stops paint the FilmCanister body, so a card and its cartridge match.

type Props = {
  film?: Film
  /** Gradient stops, top-left to bottom-right. Overrides `film`. */
  colors?: readonly string[]
  /** How dark the bottom scrim gets (0 for none). */
  scrim?: number
}

export function FilmGradient({ film, colors, scrim = 0.45 }: Props): React.JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const stops = colors ?? (film !== undefined ? FILM_LOOK[film] : ['#3a3a3c', '#8e8e93'])
  return (
    <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={`look${uid}`} x1="0" y1="0" x2="1" y2="1">
          {stops.map((c, i) => (
            <Stop key={i} offset={stops.length === 1 ? 0 : i / (stops.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
        <LinearGradient id={`scrim${uid}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.35" stopColor="#000" stopOpacity={0} />
          <Stop offset="1" stopColor="#000" stopOpacity={scrim} />
        </LinearGradient>
      </Defs>
      <Rect width={100} height={100} fill={`url(#look${uid})`} />
      {scrim > 0 ? <Rect width={100} height={100} fill={`url(#scrim${uid})`} /> : null}
    </Svg>
  )
}
