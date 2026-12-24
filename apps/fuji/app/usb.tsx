import {
  type CameraProbe,
  FUJI_MODE_RAW_CONV_BACKUP,
  hex16,
  type ProbeValue,
  probeCamera,
  type PtpTransact,
} from '@fuji-sync/recipes'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, Share, Text, View } from 'react-native'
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

function bytes(data: ArrayBuffer): string {
  const all = new Uint8Array(data)
  const head = Array.from(all.subarray(0, 24), (b) => b.toString(16).padStart(2, '0')).join(' ')
  return all.length > 24 ? `${head} … (${all.length} bytes)` : head || '(none)'
}

function stamp(): string {
  return new Date().toISOString().slice(11, 23)
}

/** Wraps transact so each request and answer lands in the on-screen log. */
function logged(transact: PtpTransact, note: (line: string) => void): PtpTransact {
  return async (op, params, dataOut, timeoutMs) => {
    note(`-> ${hex16(op)} [${params.map(hex16).join(', ')}]`)
    try {
      const r = await transact(op, params, dataOut, timeoutMs)
      note(`<- ${hex16(r.code)} data ${bytes(r.data)}`)
      return r
    } catch (e) {
      note(`<- failed: ${e instanceof Error ? e.message : String(e)}`)
      throw e
    }
  }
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
  // Every step on screen, because the phone's only port holds the camera and
  // there may be no cable left for a debugger.
  const [log, setLog] = useState<string[]>([])
  // Bumped by Disconnect and unmount, so a read that finishes late is dropped.
  const session = useRef(0)

  const note = useCallback((line: string): void => {
    setLog((l) => [...l.slice(-199), `${stamp()} ${line}`])
  }, [])

  useEffect(() => {
    usb.setListener((s) => {
      setState(s)
      setModel(usb.model)
      note(`state ${s}`)
      if (s !== 'ready') setProbe(null)
    })
    return () => {
      session.current += 1
      usb.setListener(() => {})
      usb.close()
    }
  }, [usb, note])

  function disconnect(): void {
    session.current += 1
    note('disconnect')
    usb.close()
    setBusy(false)
  }

  async function connectAndRead(): Promise<void> {
    const mine = ++session.current
    const current = (): boolean => session.current === mine
    setBusy(true)
    setError(null)
    setProbe(null)
    const transact = logged(
      (op, params, dataOut, timeoutMs) => usb.transact(op, params, dataOut, timeoutMs),
      note,
    )
    try {
      note('open')
      const opened = await usb.open(10_000)
      if (!current()) return
      note(`opened ${opened}`)
      setModel(opened)
      const result = await probeCamera(transact)
      if (current()) setProbe(result)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      if (current()) {
        note(`error: ${message}`)
        setError(message)
      }
    } finally {
      if (current()) setBusy(false)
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
        {state === 'ready' || busy ? (
          <Button
            title={state === 'ready' ? 'Disconnect' : 'Cancel'}
            variant="secondary"
            onPress={disconnect}
          />
        ) : null}
      </View>

      {error !== null ? (
        <Text className="px-1 text-footnote text-red-600 dark:text-red-400">{error}</Text>
      ) : null}

      {log.length > 0 ? (
        <Card title="Log" subtitle="What the phone sent and the camera answered">
          <Text
            selectable
            className="font-mono text-caption text-neutral-700 dark:text-neutral-300"
          >
            {log.join('\n')}
          </Text>
          <View className="flex-row gap-3">
            <Button
              title="Share log"
              variant="secondary"
              onPress={() => void Share.share({ message: log.join('\n') })}
            />
            <Button title="Clear" variant="secondary" onPress={() => setLog([])} />
          </View>
        </Card>
      ) : null}

      <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
        Connect the camera with a USB-C cable and set Connection Setting to USB RAW CONV./BACKUP
        RESTORE. The remote is not needed.
      </Text>
    </ScrollView>
  )
}
