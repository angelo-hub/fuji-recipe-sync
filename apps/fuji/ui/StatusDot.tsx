import React from 'react'
import { View } from 'react-native'

import { colors } from '@/lib/theme'

export type Tone = 'ok' | 'warn' | 'bad' | 'idle'

// A small coloured dot in front of a status line (remote, camera, sync).
export function StatusDot({ tone }: { tone: Tone }): React.JSX.Element {
  const color = tone === 'idle' ? colors.iconMuted.light : colors[tone]
  return <View style={{ backgroundColor: color }} className="h-2.5 w-2.5 rounded-full" />
}
