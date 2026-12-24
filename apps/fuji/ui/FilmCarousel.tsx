import React from 'react'
import { useWindowDimensions, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useThemeColors } from '@/lib/theme'

// Our own paging carousel, built on a gesture-handler pan and Reanimated. The
// track's offset is a shared value: the pan drags it, a fling springs it to the
// next page (one page per swipe, like the Photos app), and the parallax (pages
// shrink and dim as they leave the centre) and the stretching pagination dot
// all read it on the UI thread. The pan only claims the touch once the finger
// has clearly moved sideways, so the page's vertical scroll and taps on a card
// keep working. Neighbours peek in at both edges.

type Props<T> = {
  data: T[]
  renderItem: (item: T, index: number) => React.ReactElement
  keyExtractor: (item: T) => string
  height: number
  /** The parent's horizontal padding, cancelled so the carousel runs edge to edge. */
  bleed?: number
  /** How much of each neighbour shows at the edges. */
  peek?: number
  gap?: number
  /** Called with the page that settles in the middle. */
  onSnap?: (index: number) => void
}

export function FilmCarousel<T>({
  data,
  renderItem,
  keyExtractor,
  height,
  bleed = 16,
  peek = 20,
  gap = 10,
  onSnap,
}: Props<T>): React.JSX.Element {
  const { width } = useWindowDimensions()
  // One page fills the screen minus the peeking neighbours and the gaps to them.
  const page = width - 2 * (peek + gap)
  const step = page + gap
  const last = Math.max(0, data.length - 1)
  // Offset of the track in points: page i is centred at i * step.
  const x = useSharedValue(0)
  const start = useSharedValue(0)

  const settle = (index: number): void => onSnap?.(index)
  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onBegin: () => {
      cancelAnimation(x)
      start.value = x.value
    },
    onUpdate: (e) => {
      const next = start.value - e.translationX
      const max = last * step
      // Past either end the track follows the finger at a third of the distance.
      x.value = next < 0 ? next / 3 : next > max ? max + (next - max) / 3 : next
    },
    onDeactivate: (e) => {
      const from = Math.round(start.value / step)
      // Where the fling would carry it, then at most one page from where it began.
      const aimed = Math.round((x.value - e.velocityX * 0.12) / step)
      const to = Math.min(last, Math.max(0, Math.min(from + 1, Math.max(from - 1, aimed))))
      x.value = withSpring(to * step, { damping: 22, stiffness: 190, velocity: -e.velocityX })
      if (to !== from) scheduleOnRN(settle, to)
    },
  })

  const track = useAnimatedStyle(() => ({ transform: [{ translateX: -x.value }] }))

  return (
    <View style={{ marginHorizontal: -bleed, overflow: 'hidden' }}>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[{ flexDirection: 'row', gap, paddingHorizontal: peek + gap, height }, track]}
        >
          {data.map((item, i) => (
            <Page key={keyExtractor(item)} index={i} x={x} step={step} width={page} height={height}>
              {renderItem(item, i)}
            </Page>
          ))}
        </Animated.View>
      </GestureDetector>
      {data.length > 1 ? <Dots count={data.length} x={x} step={step} /> : null}
    </View>
  )
}

function Page({
  index,
  x,
  step,
  width,
  height,
  children,
}: {
  index: number
  x: SharedValue<number>
  step: number
  width: number
  height: number
  children: React.ReactNode
}): React.JSX.Element {
  const style = useAnimatedStyle(() => {
    // 0 when this page is centred, ±1 one page away.
    const d = x.value / step - index
    return {
      transform: [{ scale: interpolate(d, [-1, 0, 1], [0.9, 1, 0.9], Extrapolation.CLAMP) }],
      opacity: interpolate(Math.abs(d), [0, 1], [1, 0.6], Extrapolation.CLAMP),
    }
  })
  return <Animated.View style={[{ width, height }, style]}>{children}</Animated.View>
}

function Dots({
  count,
  x,
  step,
}: {
  count: number
  x: SharedValue<number>
  step: number
}): React.JSX.Element {
  const { dark } = useThemeColors()
  return (
    <View className="mt-2 flex-row items-center justify-center gap-1.5">
      {Array.from({ length: count }, (_, i) => (
        <Dot key={i} index={i} x={x} step={step} dark={dark} />
      ))}
    </View>
  )
}

function Dot({
  index,
  x,
  step,
  dark,
}: {
  index: number
  x: SharedValue<number>
  step: number
  dark: boolean
}): React.JSX.Element {
  const style = useAnimatedStyle(() => {
    const near = interpolate(Math.abs(x.value / step - index), [0, 1], [1, 0], Extrapolation.CLAMP)
    return { width: 6 + 12 * near, opacity: 0.35 + 0.65 * near }
  })
  return (
    <Animated.View
      style={[{ height: 6, borderRadius: 3, backgroundColor: dark ? '#f2f2f7' : '#1c1c1e' }, style]}
    />
  )
}
