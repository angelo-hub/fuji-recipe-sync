import React from 'react'
import { Pressable, Text } from 'react-native'

import { haptic } from '@/lib/haptics'

type Props = {
  label: string
  selected?: boolean
  disabled?: boolean
  onPress?: () => void
  className?: string
}

// Small pill for filters, mode selectors and categories. Selected state fills
// with the amber tint; unselected is a quiet fill. Sized for a horizontal strip.
export function Chip({
  label,
  selected = false,
  disabled = false,
  onPress,
  className,
}: Props): React.JSX.Element {
  return (
    <Pressable
      onPress={
        disabled
          ? undefined
          : () => {
              haptic('toggle')
              onPress?.()
            }
      }
      className={[
        'rounded-full px-3 py-1.5',
        selected
          ? 'bg-accent-600 dark:bg-accent-500'
          : 'bg-fill active:opacity-70 dark:bg-fill-dark',
        disabled ? 'opacity-40' : '',
        className ?? '',
      ]
        .join(' ')
        .trim()}
    >
      <Text
        className={
          selected
            ? 'text-footnote font-semibold text-white'
            : 'text-footnote font-medium text-neutral-700 dark:text-neutral-200'
        }
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  )
}
