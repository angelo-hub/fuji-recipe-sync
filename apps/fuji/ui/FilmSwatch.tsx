import type { Film } from '@fuji-sync/recipes'
import React from 'react'
import { View } from 'react-native'

import { FILM_LOOK } from '@/lib/films'

type Props = {
  film: Film
  size?: number
  /** Corner radius; defaults to the icon-tile ratio. */
  radius?: number
  children?: React.ReactNode
  className?: string
  /** Stretch to the parent's width (headers) instead of a square. */
  wide?: boolean
}

// A film simulation's two-tone look, split on the diagonal. Small as a row
// icon, wide as a recipe header (children are drawn on top).
export function FilmSwatch({
  film,
  size = 30,
  radius,
  children,
  className,
  wide = false,
}: Props): React.JSX.Element {
  const [a, b] = FILM_LOOK[film]
  const r = radius ?? size * 0.26
  // A square rotated 45° and centred on the bottom-right corner; its edge is the
  // diagonal split. Wide banners cut through their right half.
  const diag = wide ? size * 2.2 : size * 1.5
  return (
    <View
      className={`overflow-hidden ${className ?? ''}`}
      style={{
        width: wide ? undefined : size,
        height: size,
        borderRadius: r,
        borderCurve: 'continuous',
        backgroundColor: a,
      }}
    >
      <View
        style={{
          position: 'absolute',
          width: diag,
          height: diag,
          backgroundColor: b,
          right: -diag / 2,
          bottom: -diag / 2,
          transform: [{ rotate: '45deg' }],
          opacity: 0.95,
        }}
      />
      {children}
    </View>
  )
}
