import React from 'react'
import { View } from 'react-native'

import { useThemeColors, type SystemColor } from '@/lib/theme'
import { Icon, type IconName } from '@/ui/Icon'

type Props = {
  name: IconName
  color: SystemColor
  /** Tile edge in points: 30 for list rows (Settings-app size), 44+ for action tiles. */
  size?: number
}

// A white glyph on a rounded square of an iOS system colour, the way the
// Settings app marks its rows. The corner radius follows the tile size.
export function IconTile({ name, color, size = 30 }: Props): React.JSX.Element {
  const { system } = useThemeColors()
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        borderCurve: 'continuous',
        backgroundColor: system(color),
      }}
      className="items-center justify-center"
    >
      <Icon name={name} size={size * 0.56} color="#ffffff" weight="semibold" />
    </View>
  )
}
