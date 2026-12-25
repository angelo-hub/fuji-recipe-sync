import { cameraName, FUJI_MODE_RAW_CONV_BACKUP, SLOTS, summary } from '@fuji-sync/recipes'
import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { ScrollView, Share, Text, View } from 'react-native'
import type { CameraState } from 'react-native-fuji-link'

import { useUsb } from '@/lib/usb'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { FilmCanister } from '@/ui/FilmCanister'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'

// The camera on this phone's USB-C port: connect, see what it reports, open a
// slot, and the transaction log for when something goes wrong. Reading and
// writing slots happens on the home screen and the slot screen, the same as
// through the remote.

const STATE_TEXT: Record<CameraState, string> = {
  unsupported: 'This phone cannot act as a USB host',
  unauthorized: 'Camera access was declined. Allow it in Settings › Fuji Recipes.',
  none: 'Not connected',
  opening: 'Opening the camera…',
  ready: 'Connected',
}

const STEPS = [
  'Turn the camera on and connect it to this phone with a USB-C cable.',
  'On the camera: Connection Setting › PC Connection Mode › USB RAW CONV./BACKUP RESTORE.',
  'Also in Connection Setting, turn the USB power supply off. With it on, the camera only charges from the phone.',
  'Tap Connect and allow camera control when iOS asks.',
]

export default function UsbCamera(): React.JSX.Element {
  const router = useRouter()
  const state = useUsb((s) => s.state)
  const model = useUsb((s) => s.model)
  const mode = useUsb((s) => s.mode)
  const connecting = useUsb((s) => s.connecting)
  const error = useUsb((s) => s.error)
  const slots = useUsb((s) => s.slots)
  const slotsLoading = useUsb((s) => s.slotsLoading)
  const log = useUsb((s) => s.log)
  const { connect, disconnect, refreshSlots, clearLog } = useUsb.getState()
  const [showLog, setShowLog] = useState(false)

  const ready = state === 'ready'
  const slotAccess = ready && mode === FUJI_MODE_RAW_CONV_BACKUP

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4 pb-12"
    >
      <Card padded={false}>
        <ListRow
          leading={<IconTile name="usb" color={ready ? 'green' : 'orange'} />}
          title={ready ? model || 'Camera' : STATE_TEXT[state]}
          subtitle={
            ready
              ? slotAccess
                ? 'USB RAW CONV./BACKUP RESTORE · slots available'
                : `USB mode ${mode ?? '?'}: switch to USB RAW CONV./BACKUP RESTORE`
              : connecting
                ? 'Looking for the camera…'
                : 'Plug the camera into this phone'
          }
          chevron={false}
          last
        />
      </Card>

      <View className="gap-3">
        {ready ? (
          <Button title="Disconnect" variant="secondary" onPress={disconnect} />
        ) : (
          <Button
            title="Connect"
            loading={connecting}
            disabled={state === 'unsupported'}
            onPress={() => void connect()}
          />
        )}
      </View>

      {error !== null ? (
        <Text className="-mt-3 px-1 text-footnote text-red-600 dark:text-red-400">{error}</Text>
      ) : null}

      {slotAccess ? (
        <Card title="Custom slots" padded={false}>
          <ListRow
            title={slotsLoading ? 'Reading C1–C3…' : 'Read the slots again'}
            onPress={slotsLoading ? undefined : () => void refreshSlots()}
            chevron={false}
          />
          {SLOTS.map((slot, i) => {
            const content = slots?.find((c) => c.slot === slot)
            return (
              <ListRow
                key={slot}
                leading={
                  content?.recipe != null ? (
                    <FilmCanister film={content.recipe.film} size={36} />
                  ) : undefined
                }
                title={`C${slot} · ${content?.recipe != null ? cameraName(content.recipe.name) : content ? 'Empty' : '…'}`}
                subtitle={
                  content?.error ?? (content?.recipe != null ? summary(content.recipe) : undefined)
                }
                onPress={() => router.push({ pathname: '/slot/[slot]', params: { slot } })}
                last={i === SLOTS.length - 1}
              />
            )
          })}
        </Card>
      ) : null}

      {!ready ? (
        <Card title="How to connect">
          {STEPS.map((step, i) => (
            <View key={step} className="flex-row gap-3">
              <Text className="w-5 text-callout font-semibold text-neutral-500 dark:text-neutral-400">
                {i + 1}.
              </Text>
              <Text className="flex-1 text-callout text-neutral-900 dark:text-neutral-100">
                {step}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card
        title="Diagnostics"
        subtitle="Every request the phone sent and what the camera answered"
      >
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
          {log.length === 0 ? 'Nothing yet.' : `${log.length} lines`}
        </Text>
        {showLog && log.length > 0 ? (
          <Text
            selectable
            className="font-mono text-caption text-neutral-700 dark:text-neutral-300"
          >
            {log.slice(-80).join('\n')}
          </Text>
        ) : null}
        <View className="flex-row flex-wrap gap-3">
          <Button
            title={showLog ? 'Hide log' : 'Show log'}
            variant="secondary"
            disabled={log.length === 0}
            onPress={() => setShowLog((v) => !v)}
          />
          <Button
            title="Share"
            variant="secondary"
            disabled={log.length === 0}
            onPress={() => void Share.share({ message: log.join('\n') })}
          />
          <Button
            title="Clear"
            variant="secondary"
            disabled={log.length === 0}
            onPress={clearLog}
          />
        </View>
      </Card>
    </ScrollView>
  )
}
