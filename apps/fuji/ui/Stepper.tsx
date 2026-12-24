import React from 'react'
import { Pressable, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'

type Props = {
  label: string
  value: number
  min: number
  max: number
  step: number
  /** Shown instead of the number, e.g. "+1.5" or "5600K". */
  format: (v: number) => string
  onChange: (v: number) => void
  disabled?: boolean
}

// A labelled − value + row for the tone settings. Values stay on the step grid
// (0.5 for highlight / shadow) and inside the camera's range.
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled = false,
}: Props): React.JSX.Element {
  const nudge = (dir: -1 | 1): void => {
    const next = Math.round((value + dir * step) / step) * step
    if (next < min || next > max) return
    haptic('toggle')
    onChange(Number(next.toFixed(2)))
  }
  const button = (dir: -1 | 1): React.JSX.Element => {
    const off = disabled || (dir < 0 ? value <= min : value >= max)
    return (
      <Pressable
        onPress={off ? undefined : () => nudge(dir)}
        hitSlop={6}
        accessibilityLabel={`${dir < 0 ? 'Decrease' : 'Increase'} ${label}`}
        className={`h-9 w-9 items-center justify-center rounded-full bg-fill active:opacity-70 dark:bg-fill-dark ${off ? 'opacity-30' : ''}`}
      >
        <Text className="text-title3 font-medium text-neutral-800 dark:text-neutral-100">
          {dir < 0 ? '−' : '+'}
        </Text>
      </Pressable>
    )
  }
  return (
    <View className={`flex-row items-center justify-between ${disabled ? 'opacity-40' : ''}`}>
      <Text className="flex-1 text-body text-neutral-900 dark:text-neutral-100">{label}</Text>
      <View className="flex-row items-center gap-3">
        {button(-1)}
        <Text className="w-14 text-center text-body font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
          {format(value)}
        </Text>
        {button(1)}
      </View>
    </View>
  )
}
