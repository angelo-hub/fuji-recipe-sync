import {
  type CameraProbe,
  cameraName,
  FUJI_MODE_RAW_CONV_BACKUP,
  hex16,
  type ProbeValue,
  probeCamera,
  type PtpTransact,
  readSlots,
  type Recipe,
  sameSettings,
  SLOTS,
  type Slot,
  type SlotContent,
  summary,
  uniqueName,
  restoreSlot,
  type SlotBackup,
  writeSlot,
} from '@fuji-sync/recipes'
import { useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, ScrollView, Share, Text, View } from 'react-native'
import { type CameraState, getCameraUsb } from 'react-native-fuji-link'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { FilmSwatch } from '@/ui/FilmSwatch'
import { ListRow } from '@/ui/ListRow'

// Labs: talk to the camera straight over a USB-C cable, without the ESP32
// remote. Reads the USB mode, then C1–C3 as recipes. Reading a slot means
// selecting it (a property write), so the slot selected before is put back.
// Writes follow the firmware's write_slot(): back up, name, properties in
// order, then read every value back.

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
  const [slots, setSlots] = useState<SlotContent[]>([])
  // What each slot held before this connection's last write to it, for undo.
  // Cleared with the connection, so one camera's backup never reaches another.
  const [backups, setBackups] = useState<Partial<Record<Slot, SlotBackup>>>({})
  const [writing, setWriting] = useState<{ slot: Slot; name: string; step: string } | null>(null)
  const items = useLibrary((s) => s.items)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Every step on screen, because the phone's only port holds the camera and
  // there may be no cable left for a debugger.
  const [log, setLog] = useState<string[]>([])
  // Bumped by Disconnect and unmount, so a read that finishes late is dropped.
  const session = useRef(0)
  // Slots whose last write failed: their backup is the slot as it was before
  // the first attempt, and a retry must not replace it with the half-written one.
  const failed = useRef(new Set<Slot>())
  const lastState = useRef<CameraState>(usb.state)

  const note = useCallback((line: string): void => {
    setLog((l) => [...l.slice(-199), `${stamp()} ${line}`])
  }, [])

  useEffect(() => {
    usb.setListener((s) => {
      const was = lastState.current
      lastState.current = s
      setState(s)
      setModel(usb.model)
      note(`state ${s}`)
      // A ready camera that went away (unplugged, switched off) ends the
      // session like Disconnect does, so late results from it are dropped.
      if (was === 'ready' && s !== 'ready') {
        session.current += 1
        setWriting(null)
        setBusy(false)
      }
      if (s !== 'ready') {
        setProbe(null)
        setSlots([])
        setBackups({})
        failed.current.clear()
      }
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
    setBackups({})
    failed.current.clear()
  }

  const transact = logged(
    (op, params, dataOut, timeoutMs) => usb.transact(op, params, dataOut, timeoutMs),
    note,
  )

  async function connectAndRead(): Promise<void> {
    const mine = ++session.current
    const current = (): boolean => session.current === mine
    setBusy(true)
    setError(null)
    setProbe(null)
    setSlots([])
    try {
      note('open')
      const opened = await usb.open(10_000)
      if (!current()) return
      note(`opened ${opened}`)
      setModel(opened)
      const result = await probeCamera(transact)
      if (!current()) return
      setProbe(result)
      if (!result.slotAccess) return
      await readSlots(transact, SLOTS, (c) => {
        if (current()) setSlots((all) => [...all, c])
      })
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

  const saveToLibrary = (recipe: Recipe): void => {
    const library = useLibrary.getState()
    const name = uniqueName(
      recipe.name,
      library.items.map((i) => i.recipe.name),
    )
    const id = library.add({ ...recipe, name })
    if (id === null) {
      showToast('Your library is full. Remove a recipe to save this one.', 'error')
      return
    }
    haptic('success')
    showToast(`Saved "${cameraName(name)}" to your library`, 'success')
    router.push({ pathname: '/recipe/[id]', params: { id } })
  }

  // Writes a recipe, or puts a backup back (undo). A completion that lands
  // after Disconnect belongs to the old connection and is dropped.
  const write = async (slot: Slot, what: Recipe | SlotBackup): Promise<void> => {
    const undo = 'raw' in what
    const name = undo ? what.raw.name || `C${slot}` : cameraName(what.name)
    const mine = session.current
    const current = (): boolean => session.current === mine
    setWriting({ slot, name, step: '' })
    note(`${undo ? 'undo' : 'write'} C${slot} <- ${name}`)
    let backedUp = false
    const onStep = (step: string): void => {
      if (current()) setWriting({ slot, name, step })
    }
    try {
      const result = undo
        ? await restoreSlot(transact, slot, what, onStep)
        : await writeSlot(transact, slot, what, onStep, (backup) => {
            // Kept before anything is written, so a failed write can be undone.
            backedUp = true
            if (current() && backup.recipe !== null && !failed.current.has(slot))
              setBackups((b) => ({ ...b, [slot]: backup }))
          })
      if (!current()) return
      failed.current.delete(slot)
      if (undo) setBackups(({ [slot]: _done, ...rest }) => rest)
      setSlots((all) => all.map((c) => (c.slot === slot ? { slot, recipe: result.written } : c)))
      // The probe card shows the selected slot's name.
      setProbe((p) =>
        p !== null && p.slot.ok && p.slot.value === slot
          ? { ...p, slotName: { ok: true, value: result.written?.name ?? '' } }
          : p,
      )
      haptic('success')
      showToast(undo ? `C${slot} is back to "${name}"` : `"${name}" is on C${slot}`, 'success')
    } catch (e) {
      if (!current()) return
      // Once the slot was backed up the write may have changed it: the backup
      // from before the first attempt stays for Undo and retries.
      if (backedUp || undo) failed.current.add(slot)
      const message = e instanceof Error ? e.message : String(e)
      note(`write failed: ${message}`)
      // Part of the write may have landed: don't show the old recipe as the slot's contents.
      setSlots((all) =>
        all.map((c) =>
          c.slot === slot
            ? { slot, recipe: null, error: 'Unknown after a failed write. Read the slots again.' }
            : c,
        ),
      )
      haptic('error')
      showToast(`Writing C${slot} failed: ${message}`, 'error')
    } finally {
      if (current()) setWriting(null)
    }
  }

  const confirmWrite = (content: SlotContent, recipe: Recipe): void => {
    const now = content.recipe
    Alert.alert(
      `Write "${cameraName(recipe.name)}" to C${content.slot}?`,
      now !== null
        ? `This replaces "${cameraName(now.name)}" on the camera. You can undo it from this screen.`
        : 'The slot is empty.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Write', onPress: () => void write(content.slot, recipe) },
      ],
    )
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4 pb-12"
    >
      <Card
        title="Camera over USB-C"
        subtitle="Labs · reads and writes the custom slots"
        padded={false}
      >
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

      {slots.map((c) => (
        <SlotCard
          key={c.slot}
          content={c}
          inLibrary={
            c.recipe !== null &&
            items.some((i) => sameSettings({ ...i.recipe, name: c.recipe!.name }, c.recipe!))
          }
          onSave={saveToLibrary}
          library={items.map((i) => ({ id: i.id, recipe: i.recipe }))}
          canWrite={state === 'ready' && writing === null && !busy}
          writing={writing?.slot === c.slot ? writing : null}
          onWrite={(recipe) => confirmWrite(c, recipe)}
          undoTo={backups[c.slot]}
          onUndo={(backup) => void write(c.slot, backup)}
        />
      ))}

      <View className="gap-3">
        <Button
          title={state === 'ready' ? 'Read again' : 'Connect and read'}
          loading={busy}
          // A read selects slots: it must not run in the middle of a write.
          disabled={writing !== null}
          onPress={() => void connectAndRead()}
        />
        {state === 'ready' || busy ? (
          <Button
            title={state === 'ready' ? 'Disconnect' : 'Cancel'}
            variant="secondary"
            // Disconnecting mid-write would leave the slot half written.
            disabled={writing !== null}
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
        Connect the camera with a USB-C cable. In the camera's Connection Setting, set PC Connection
        Mode to USB RAW CONV./BACKUP RESTORE and turn USB power supply off, or the camera only
        charges from the phone. The remote is not needed.
      </Text>
    </ScrollView>
  )
}

const STEP_TEXT: Record<string, string> = {
  backup: 'Reading the slot for undo',
  name: 'Writing the name',
  verify: 'Checking every value',
}

function SlotCard({
  content,
  inLibrary,
  onSave,
  library,
  canWrite,
  writing,
  onWrite,
  undoTo,
  onUndo,
}: {
  content: SlotContent
  inLibrary: boolean
  onSave: (recipe: Recipe) => void
  library: { id: string; recipe: Recipe }[]
  canWrite: boolean
  writing: { name: string; step: string } | null
  onWrite: (recipe: Recipe) => void
  /** Set after a write from this screen: what to put back. */
  undoTo: SlotBackup | undefined
  onUndo: (backup: SlotBackup) => void
}): React.JSX.Element {
  const { slot, recipe, error } = content
  const { tint } = useThemeColors()
  const [picking, setPicking] = useState(false)
  return (
    <Card title={`C${slot}`} subtitle={recipe ? recipe.name : error ? 'Could not read' : 'Empty'}>
      {recipe ? (
        <>
          <View className="flex-row items-center gap-3">
            <FilmSwatch film={recipe.film} size={36} />
            <View className="flex-1">
              <Text className="text-body font-semibold text-neutral-900 dark:text-neutral-100">
                {recipe.film}
              </Text>
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                {summary(recipe)}
              </Text>
            </View>
          </View>
          {inLibrary ? (
            <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
              These settings are already in your library.
            </Text>
          ) : (
            <Button title="Save to library" variant="secondary" onPress={() => onSave(recipe)} />
          )}
        </>
      ) : (
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
          {error ?? 'No recipe in this slot.'}
        </Text>
      )}

      {writing !== null ? (
        <View className="flex-row items-center gap-3">
          <ActivityIndicator color={tint} />
          <Text className="flex-1 text-footnote text-neutral-500 dark:text-neutral-400">
            {`"${writing.name}": ${STEP_TEXT[writing.step] ?? (writing.step ? `Writing ${writing.step}` : 'Starting')}`}
          </Text>
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-3">
          <Button
            title={picking ? 'Close' : 'Write a recipe'}
            variant="secondary"
            disabled={!canWrite}
            onPress={() => setPicking((p) => !p)}
          />
          {undoTo ? (
            <Button
              title={`Undo: put back "${cameraName(undoTo.recipe?.name ?? undoTo.raw.name)}"`}
              variant="secondary"
              disabled={!canWrite}
              onPress={() => onUndo(undoTo)}
            />
          ) : null}
        </View>
      )}

      {picking && writing === null ? (
        <View className="-mx-4">
          {library.length === 0 ? (
            <Text className="px-4 text-footnote text-neutral-500 dark:text-neutral-400">
              Your library is empty.
            </Text>
          ) : (
            library.map((item, i) => {
              const same = recipe !== null && sameSettings(recipe, item.recipe)
              return (
                <ListRow
                  key={item.id}
                  title={item.recipe.name}
                  subtitle={summary(item.recipe)}
                  detail={same ? 'On camera' : undefined}
                  onPress={
                    canWrite
                      ? () => {
                          setPicking(false)
                          onWrite(item.recipe)
                        }
                      : undefined
                  }
                  chevron={false}
                  last={i === library.length - 1}
                />
              )
            })
          )}
        </View>
      ) : null}
    </Card>
  )
}
