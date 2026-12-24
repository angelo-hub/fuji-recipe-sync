import { useRouter } from 'expo-router'
import React, { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Linking, Platform, ScrollView, Text, View } from 'react-native'

import { useLink } from '@/lib/link'
import { useThemeColors } from '@/lib/theme'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { EmptyState } from '@/ui/EmptyState'
import { Icon } from '@/ui/Icon'
import { ListRow } from '@/ui/ListRow'

// Finds remotes advertising the Fuji Link service and connects to the one the
// user taps. Scanning runs while this sheet is open.

function signal(rssi: number): string {
  if (rssi >= -60) return 'Strong'
  if (rssi >= -75) return 'Good'
  return 'Weak'
}

export default function FindRemote(): React.JSX.Element {
  const router = useRouter()
  const { tint } = useThemeColors()
  const linkState = useLink((s) => s.linkState)
  const found = useLink((s) => s.found)
  const error = useLink((s) => s.error)
  const scan = useLink((s) => s.scan)
  const stopScan = useLink((s) => s.stopScan)
  const connect = useLink((s) => s.connect)
  const [connectingId, setConnectingId] = useState<string | null>(null)

  useEffect(() => {
    void scan()
    return () => stopScan()
  }, [scan, stopScan])

  // Object.values already returns a fresh array, so sorting it in place is safe.
  // Not Array#toSorted: the Hermes build this app ships doesn't have it, and
  // calling it crashed this screen with "undefined is not a function".
  const devices = useMemo(() => Object.values(found).sort((a, b) => b.rssi - a.rssi), [found])

  if (linkState === 'off' || linkState === 'unauthorized' || linkState === 'unsupported') {
    const body =
      linkState === 'off'
        ? 'Turn Bluetooth on, then come back here.'
        : linkState === 'unauthorized'
          ? Platform.OS === 'android'
            ? 'Allow "Nearby devices" for this app in Settings to find the remote.'
            : 'Allow Bluetooth for this app in Settings to find the remote.'
          : 'This device has no Bluetooth LE, so it cannot talk to the remote.'
    return (
      <ScrollView contentContainerClassName="p-4">
        <Card>
          <EmptyState
            icon="bluetooth"
            title={linkState === 'off' ? 'Bluetooth is off' : 'Bluetooth not available'}
            body={body}
            action={
              linkState === 'unsupported'
                ? undefined
                : { title: 'Open Settings', onPress: () => void Linking.openSettings() }
            }
            secondary={{ title: 'Try again', onPress: () => void scan() }}
          />
        </Card>
      </ScrollView>
    )
  }

  return (
    <ScrollView contentContainerClassName="gap-6 p-4 pb-12">
      <Card
        title="Nearby remotes"
        subtitle="The remote advertises as Fuji Remote while it is powered"
        padded={false}
        action={linkState === 'scanning' ? <ActivityIndicator color={tint} /> : undefined}
      >
        {devices.length === 0 ? (
          <View className="items-center gap-2 px-6 py-8">
            <Text className="text-center text-callout text-neutral-500 dark:text-neutral-400">
              {linkState === 'scanning'
                ? 'Searching… Make sure the remote is powered and within a few metres.'
                : 'Not searching right now.'}
            </Text>
            {linkState !== 'scanning' ? (
              <Button title="Search again" variant="secondary" onPress={() => void scan()} />
            ) : null}
          </View>
        ) : (
          devices.map((d, i) => (
            <ListRow
              key={d.id}
              leading={<Icon name="remote" size={20} color={tint} />}
              title={d.name}
              subtitle={connectingId === d.id ? 'Connecting…' : `Signal: ${signal(d.rssi)}`}
              onPress={async () => {
                setConnectingId(d.id)
                const ok = await connect(d)
                setConnectingId(null)
                if (ok) router.back()
              }}
              last={i === devices.length - 1}
            />
          ))
        )}
      </Card>
      {error !== null ? (
        <Text className="px-1 text-footnote text-red-600 dark:text-red-400">{error}</Text>
      ) : null}
    </ScrollView>
  )
}
