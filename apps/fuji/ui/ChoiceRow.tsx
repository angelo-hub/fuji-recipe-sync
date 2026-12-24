import React, { useRef } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { Chip } from '@/ui/Chip'

type Props<T extends string | number> = {
  label: string
  options: readonly T[]
  value: T
  onChange: (v: T) => void
  labelOf?: (v: T) => string
  disabled?: boolean
  /** Shown under the chips, e.g. why the setting is disabled. */
  note?: string
}

// A labelled strip of chips for a setting with a handful of values (grain,
// Color Chrome, dynamic range). Scrolls sideways when the values do not fit.
export function ChoiceRow<T extends string | number>({
  label,
  options,
  value,
  onChange,
  labelOf = String,
  disabled = false,
  note,
}: Props<T>): React.JSX.Element {
  // Bring the selected value into view when the row first lays out, so a long
  // strip (ISO steps, films) doesn't hide the current choice off screen.
  const scroller = useRef<ScrollView>(null)
  const shown = useRef(false)
  const reveal = (x: number): void => {
    if (shown.current) return
    shown.current = true
    if (x > 0) scroller.current?.scrollTo({ x: Math.max(0, x - 24), animated: false })
  }

  return (
    <View className={`gap-2 ${disabled ? 'opacity-40' : ''}`}>
      <Text className="text-body text-neutral-900 dark:text-neutral-100">{label}</Text>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2"
      >
        {options.map((o) => (
          <View
            key={String(o)}
            onLayout={o === value ? (e) => reveal(e.nativeEvent.layout.x) : undefined}
          >
            <Chip
              label={labelOf(o)}
              selected={o === value}
              disabled={disabled}
              onPress={() => onChange(o)}
            />
          </View>
        ))}
      </ScrollView>
      {note !== undefined ? (
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400">{note}</Text>
      ) : null}
    </View>
  )
}
