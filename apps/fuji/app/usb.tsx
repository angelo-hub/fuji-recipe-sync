import {
  type CameraProbe,
  FUJI_MODE_RAW_CONV_BACKUP,
  type ProbeValue,
  probeCamera,
} from '@fuji-sync/recipes'
import React, { useEffect, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { type CameraState, getCameraUsb } from 'react-native-fuji-link'

import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { ListRow } from '@/ui/ListRow'

// Labs: talk to the camera straight over a USB-C cable, without the ESP32
// remote. Read-only. It reads the USB mode, the selected custom slot and its
// name, which is enough to show the phone can drive PTP on this platform.

const STATE_TEXT: Record<CameraState, string> = {
  unsupported: 'This phone cannot act as a USB host',
  unauthorized: 'Access to the camera was declined',
  none: 'No camera connected',
  opening: 'Opening the camera…',
  ready: 'Connected',
}

function show<T>(v: ProbeValue<T>, format: (value: T) => string = String): string {
  return v.ok ? format(v.value) : v.error
}

function modeText(mode: number): string {
  return mode === FUJI_MODE_RAW_CONV_BACKUP
    ? 'USB RAW CONV./BACKUP RESTORE'
    : `Mode ${mode}: slots unavailable`
}

export default function DirectUsb(): React.JSX.Element {
  const usb = getCameraUsb()
  const [state, setState] = useState<CameraState>(usb.state)
  const [model, setModel] = useState(usb.model)
  const [probe, setProbe] = useState<CameraProbe | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    usb.setListener((s) => {
      setState(s)
      setModel(usb.model)
      if (s !== 'ready') setProbe(null)
    })
  }, [usb])

  async function connectAndRead(): Promise<void> {
    setBusy(true)
    setError(null)
    setProbe(null)
    try {
      setModel(await usb.open(10_000))
      setProbe(
        await probeCamera((op, params, dataOut, timeoutMs) =>
          usb.transact(op, params, dataOut, timeoutMs),
        ),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4 pb-12"
    >
      <Card title="Camera over USB-C" subtitle="Labs · reads only, writes nothing" padded={false}>
        <ListRow
          title="Status"
          detail={STATE_TEXT[state]}
          chevron={false}
          last={state !== 'ready'}
        />
        {state === 'ready' ? <ListRow title="Model" detail={model} chevron={false} last /> : null}
      </Card>

      {probe !== null ? (
        <Card title="Read from the camera" padded={false}>
          <ListRow title="USB mode" detail={show(probe.mode, modeText)} chevron={false} />
          <ListRow
            title="Selected slot"
            detail={show(probe.slot, (s) => `C${s}`)}
            chevron={false}
          />
          <ListRow
            title="Slot name"
            detail={show(probe.slotName, (n) => n || '(empty)')}
            chevron={false}
            last
          />
        </Card>
      ) : null}

      <View className="gap-3">
        <Button
          title={state === 'ready' ? 'Read again' : 'Connect and read'}
          loading={busy}
          onPress={() => void connectAndRead()}
        />
        {state === 'ready' ? (
          <Button title="Disconnect" variant="secondary" onPress={() => usb.close()} />
        ) : null}
      </View>

      {error !== null ? (
        <Text className="px-1 text-footnote text-red-600 dark:text-red-400">{error}</Text>
      ) : null}

      <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
        Connect the camera with a USB-C cable and set Connection Setting to USB RAW CONV./BACKUP
        RESTORE. The remote is not needed.
      </Text>
    </ScrollView>
  )
}
