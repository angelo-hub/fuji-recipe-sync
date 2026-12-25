import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'
import { Icon } from '@/ui/Icon'

type Props = {
  title: string
  subtitle?: string
  /** Small text on the right, before the chevron. */
  detail?: string
  leading?: React.ReactNode
  onPress?: () => void
  last?: boolean
  chevron?: boolean
  /** A control on the right, such as a Switch. */
  trailing?: React.ReactNode
}

// One tappable row inside an unpadded Card: optional leading tile or swatch,
// title, subtitle and detail, chevron when it navigates.
export function ListRow({
  title,
  subtitle,
  detail,
  leading,
  onPress,
  last = false,
  chevron = onPress !== undefined,
  trailing,
}: Props): React.JSX.Element {
  return (
    <Pressable
      onPress={
        onPress === undefined
          ? undefined
          : () => {
              haptic('select')
              onPress()
            }
      }
      className="min-h-[52px] flex-row items-center gap-3 px-4 py-2.5 active:bg-fill dark:active:bg-fill-dark"
    >
      {leading}
      <View className="flex-1">
        <Text className="text-body text-neutral-900 dark:text-neutral-100" numberOfLines={1}>
          {title}
        </Text>
        {subtitle !== undefined ? (
          <Text
            className="mt-0.5 text-footnote text-neutral-500 dark:text-neutral-400"
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {detail !== undefined ? (
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400">{detail}</Text>
      ) : null}
      {trailing}
      {chevron ? <Icon name="chevron" size={13} /> : null}
      {last ? null : (
        // iOS insets the hairline to the text, past the leading icon.
        <View
          className="absolute bottom-0 right-0 bg-sep dark:bg-sep-dark"
          style={{ left: leading === undefined ? 16 : 58, height: StyleSheet.hairlineWidth }}
        />
      )}
    </Pressable>
  )
}
