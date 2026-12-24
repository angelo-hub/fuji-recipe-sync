import { useRouter } from 'expo-router'
import React from 'react'
import { Pressable } from 'react-native'

import { Icon, useIconTint } from '@/ui/Icon'

// Header entry point for settings (remote, library import / export, about).
// Lives in the home screen's headerRight.
export function SettingsLink(): React.JSX.Element {
  const router = useRouter()
  const tint = useIconTint()
  return (
    <Pressable
      onPress={() => router.push('/settings')}
      hitSlop={12}
      accessibilityLabel="Settings"
      className="rounded-full active:opacity-60"
    >
      <Icon name="gear" size={22} color={tint} />
    </Pressable>
  )
}
