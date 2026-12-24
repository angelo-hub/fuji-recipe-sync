import React, { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated'

import { useThemeColors } from '@/lib/theme'

type Props = {
  /** 0..1, or null while the total isn't known yet (a sliding indeterminate bar). */
  value: number | null
  height?: number
}

// A thin rounded progress track in the accent colour. Value changes ease rather
// than jump, so a scan that reads photos in bursts still moves smoothly.
export function ProgressBar({ value, height = 6 }: Props): React.JSX.Element {
  const { tint, dark } = useThemeColors()
  const progress = useSharedValue(0)
  const slide = useSharedValue(0)

  useEffect(() => {
    if (value === null) {
      slide.value = withRepeat(
        withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }),
        -1,
      )
    } else {
      slide.value = 0
      progress.value = withTiming(Math.max(0, Math.min(1, value)), { duration: 220 })
    }
  }, [value, progress, slide])

  const fill = useAnimatedStyle(() =>
    value === null
      ? { width: '35%', left: `${slide.value * 65}%` }
      : { width: `${progress.value * 100}%`, left: 0 },
  )

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={
        value === null ? undefined : { min: 0, max: 100, now: Math.round(value * 100) }
      }
      style={{
        height,
        borderRadius: height / 2,
        overflow: 'hidden',
        backgroundColor: dark ? '#38383a' : '#e5e5ea',
      }}
    >
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: 0,
            bottom: 0,
            borderRadius: height / 2,
            backgroundColor: tint,
          },
          fill,
        ]}
      />
    </View>
  )
}
