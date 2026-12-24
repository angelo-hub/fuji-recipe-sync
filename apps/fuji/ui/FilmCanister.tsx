import type { Film } from '@fuji-sync/recipes'
import React, { useId } from 'react'
import Svg, { Defs, G, LinearGradient, Rect, Path, Stop, Text as SvgText } from 'react-native-svg'

import { FILM_LOOK } from '@/lib/films'

// A 35mm film cartridge, upright, with its leader out to the right. The body is
// painted with a gradient: the film simulation's look by default, or any stops
// passed in `colors`. Caps and spool are brushed metal; a cylinder shade over
// the body keeps it round at every size, from a list icon to a carousel card.

type Props = {
  film?: Film
  /** Gradient stops for the body, top to bottom (2 or more). Overrides `film`. */
  colors?: readonly string[]
  /** Height in points; the width follows (3:4). */
  size?: number
  /** Printed on the label band when the cartridge is big enough (size ≥ 72). */
  label?: string
  /** Leave the leader off, e.g. where it would collide with text. */
  noLeader?: boolean
}

const W = 48
const H = 64
const METAL = ['#eef0f3', '#9aa1aa', '#d4d8de', '#7d848d'] as const
const LEADER = '#3a2a1c'

export function FilmCanister({
  film,
  colors,
  size = 32,
  label,
  noLeader = false,
}: Props): React.JSX.Element {
  // Gradient ids are document-global in SVG, so each cartridge needs its own.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const stops = colors ?? (film !== undefined ? FILM_LOOK[film] : ['#8e8e93', '#d1d1d6'])
  const showLabel = label !== undefined && size >= 72
  return (
    <Svg width={(size * W) / H} height={size} viewBox={`0 0 ${W} ${H}`}>
      <Defs>
        <LinearGradient id={`body${uid}`} x1="0" y1="0" x2="0.35" y2="1">
          {stops.map((c, i) => (
            <Stop key={i} offset={stops.length === 1 ? 0 : i / (stops.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
        <LinearGradient id={`shade${uid}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#000" stopOpacity={0.38} />
          <Stop offset="0.2" stopColor="#fff" stopOpacity={0.28} />
          <Stop offset="0.42" stopColor="#fff" stopOpacity={0} />
          <Stop offset="0.8" stopColor="#000" stopOpacity={0.12} />
          <Stop offset="1" stopColor="#000" stopOpacity={0.42} />
        </LinearGradient>
        <LinearGradient id={`metal${uid}`} x1="0" y1="0" x2="1" y2="0">
          {METAL.map((c, i) => (
            <Stop key={c} offset={i / (METAL.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
        <LinearGradient id={`leader${uid}`} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#000" stopOpacity={0.9} />
          <Stop offset="0.4" stopColor={LEADER} />
          <Stop offset="1" stopColor="#5a4230" />
        </LinearGradient>
      </Defs>

      {noLeader ? null : (
        <G>
          <Path d="M34 15 H44.5 Q47 15 47 17.5 V27 L41.5 35 H34 Z" fill={`url(#leader${uid})`} />
          {[18.5, 23, 27.5].map((y) => (
            <Rect
              key={y}
              x={43.2}
              y={y}
              width={2}
              height={2.4}
              rx={0.5}
              fill="#fff"
              opacity={0.28}
            />
          ))}
        </G>
      )}

      {/* Spool and caps. */}
      <Rect x={19} y={0.5} width={10} height={6} rx={1.6} fill={`url(#metal${uid})`} />
      <Rect x={6} y={5} width={32} height={6.5} rx={2.2} fill={`url(#metal${uid})`} />
      <Rect x={6} y={52.5} width={32} height={6.5} rx={2.2} fill={`url(#metal${uid})`} />
      <Rect x={20.5} y={58.5} width={7} height={4.5} rx={1.2} fill={`url(#metal${uid})`} />

      {/* Body: the film's gradient, then the cylinder shade, then a label band. */}
      <Rect x={8} y={10.5} width={28} height={43} fill={`url(#body${uid})`} />
      <Rect x={8} y={25} width={28} height={13} fill="#fff" opacity={0.16} />
      <Rect x={8} y={25} width={28} height={0.7} fill="#fff" opacity={0.45} />
      <Rect x={8} y={37.3} width={28} height={0.7} fill="#000" opacity={0.18} />
      <Rect x={8} y={10.5} width={28} height={43} fill={`url(#shade${uid})`} />

      {showLabel ? (
        <SvgText
          x={22}
          y={33.4}
          fontSize={label.length > 10 ? 3.6 : 4.6}
          fontWeight="700"
          fill="#fff"
          textAnchor="middle"
          letterSpacing={0.3}
        >
          {label.toUpperCase()}
        </SvgText>
      ) : null}
    </Svg>
  )
}
