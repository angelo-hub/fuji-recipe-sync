import type { SettingLine } from '@fuji-sync/recipes'
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import type { SystemColor } from '@/lib/theme'
import type { IconName } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'

// Recipe settings as Settings-app rows: a coloured tile per kind of setting,
// the label, and the value on the right. Used by the recipe page and the
// import preview so a recipe reads the same everywhere.

const LOOK: Record<string, [IconName, SystemColor]> = {
  'Film simulation': ['filmFill', 'orange'],
  Grain: ['grain', 'gray'],
  'Color Chrome': ['chrome', 'purple'],
  'Color Chrome FX Blue': ['chrome', 'blue'],
  'White balance': ['wb', 'yellow'],
  'Dynamic range': ['dr', 'indigo'],
  Highlight: ['tone', 'teal'],
  Shadow: ['tone', 'teal'],
  Color: ['chrome', 'pink'],
  Sharpness: ['tone', 'teal'],
  'Noise reduction': ['tone', 'teal'],
  Clarity: ['tone', 'teal'],
  ISO: ['iso', 'green'],
  'Exposure compensation': ['ev', 'green'],
  'D-Range Priority': ['dr', 'indigo'],
}

export function SettingRows({ lines }: { lines: SettingLine[] }): React.JSX.Element {
  return (
    <>
      {lines.map((line, i) => {
        const [icon, color] = LOOK[line.label] ?? (['tone', 'gray'] as const)
        return (
          <View key={line.label} className="min-h-[46px] flex-row items-center gap-3 px-4 py-2">
            <IconTile name={icon} color={color} size={28} />
            <Text className="flex-1 text-body text-neutral-900 dark:text-neutral-100">
              {line.label}
            </Text>
            <Text className="flex-shrink text-right text-body text-neutral-500 dark:text-neutral-400">
              {line.value}
            </Text>
            {i < lines.length - 1 ? (
              <View
                className="absolute bottom-0 right-0 bg-sep dark:bg-sep-dark"
                style={{ left: 56, height: StyleSheet.hairlineWidth }}
              />
            ) : null}
          </View>
        )
      })}
    </>
  )
}
