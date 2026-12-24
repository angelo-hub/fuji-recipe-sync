import {
  cameraName,
  describe,
  sameSettings,
  summary,
  uniqueName,
  type Recipe,
  type Slot,
} from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useState } from 'react'
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useLink } from '@/lib/link'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { Icon } from '@/ui/Icon'
import { ListRow } from '@/ui/ListRow'

// One custom slot: what the camera holds now, and the library to pick a recipe
// from. Writing goes phone → remote (Bluetooth) → camera (USB); the remote
// reads every value back and keeps the old slot contents for Undo. A slot
// whose settings aren't in the library can be saved to it.

const STEP_LABELS: Record<string, string> = {
  check: 'Checking the camera',
  backup: 'Saving the current slot for undo',
  select: 'Selecting the slot',
  name: 'Writing the name',
  verify: 'Reading back',
}

export default function SlotScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ slot: string }>()
  const slot = Number(params.slot) as Slot
  const { tint } = useThemeColors()
  const content = useLink((s) => s.slots?.find((c) => c.slot === slot))
  const ready = useLink((s) => s.linkState === 'connected' && s.camera?.state === 'ready')
  const items = useLibrary((s) => s.items)
  const [writing, setWriting] = useState<string | null>(null)
  const [step, setStep] = useState('')

  const router = useRouter()
  const current = content?.recipe ?? null
  // By settings alone: a copy saved under another name ("Travel 2") still counts.
  const inLibrary =
    current !== null &&
    items.some((i) => sameSettings({ ...i.recipe, name: current.name }, current))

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

  const write = async (recipe: Recipe): Promise<void> => {
    setWriting(recipe.name)
    setStep('')
    try {
      const back = await useLink.getState().writeSlot(slot, recipe, (s) => setStep(s))
      const ok = back !== null && sameSettings(back, recipe)
      haptic(ok ? 'success' : 'warn')
      showToast(
        ok
          ? `"${cameraName(recipe.name)}" is on C${slot}`
          : `Written to C${slot}, but the read-back differs`,
        ok ? 'success' : 'error',
      )
    } catch (e) {
      haptic('error')
      showToast(`Writing C${slot} failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
    } finally {
      setWriting(null)
    }
  }

  const confirm = (recipe: Recipe): void => {
    Alert.alert(
      `Write "${cameraName(recipe.name)}" to C${slot}?`,
      `This replaces ${current !== null ? `"${cameraName(current.name)}"` : 'the slot'} on the camera. You can undo it afterwards.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Write', onPress: () => void write(recipe) },
      ],
    )
  }

  const undo = async (): Promise<void> => {
    setWriting('undo')
    try {
      const back = await useLink.getState().undoSlot(slot)
      haptic('success')
      showToast(
        back !== null ? `C${slot} is back to "${cameraName(back.name)}"` : `C${slot} restored`,
        'success',
      )
    } catch (e) {
      haptic('error')
      showToast(`Undo failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
    } finally {
      setWriting(null)
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: `C${slot}` }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 pb-12"
      >
        {writing !== null ? (
          <Card>
            <View className="flex-row items-center gap-3">
              <ActivityIndicator color={tint} />
              <View className="flex-1">
                <Text className="text-body font-semibold text-neutral-900 dark:text-neutral-100">
                  {writing === 'undo' ? `Restoring C${slot}…` : `Writing "${cameraName(writing)}"…`}
                </Text>
                <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                  {STEP_LABELS[step] ?? (step !== '' ? `Writing ${step}` : 'Sending to the remote')}
                </Text>
              </View>
            </View>
          </Card>
        ) : null}

        <Card title="On the camera now" padded={current !== null}>
          {current !== null ? (
            <>
              <Text className="text-title3 font-semibold text-neutral-900 dark:text-neutral-100">
                {cameraName(current.name)}
              </Text>
              {describe(current).map((line) => (
                <View key={line.label} className="flex-row justify-between">
                  <Text className="text-callout text-neutral-500 dark:text-neutral-400">
                    {line.label}
                  </Text>
                  <Text className="text-callout text-neutral-900 dark:text-neutral-100">
                    {line.value}
                  </Text>
                </View>
              ))}
              {inLibrary ? (
                <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                  These settings are already in your library.
                </Text>
              ) : (
                <Button
                  title="Save to library"
                  variant="secondary"
                  fullWidth
                  disabled={writing !== null}
                  onPress={() => saveToLibrary(current)}
                />
              )}
            </>
          ) : (
            <Text className="px-4 py-4 text-callout text-neutral-500 dark:text-neutral-400">
              {content?.error ??
                (ready
                  ? 'This slot is empty.'
                  : 'Connect the remote and the camera to read this slot.')}
            </Text>
          )}
        </Card>

        <Card
          title="Write a recipe"
          subtitle={ready ? undefined : 'Needs the remote and the camera connected'}
          padded={false}
        >
          {items.map((item, i) => {
            const same = current !== null && sameSettings(current, item.recipe)
            return (
              <ListRow
                key={item.id}
                title={item.recipe.name}
                subtitle={summary(item.recipe)}
                leading={same ? <Icon name="check" size={18} color={tint} /> : undefined}
                detail={same ? 'On camera' : undefined}
                onPress={ready && writing === null ? () => confirm(item.recipe) : undefined}
                chevron={false}
                last={i === items.length - 1}
              />
            )
          })}
        </Card>

        <Button
          title={`Undo the last write to C${slot}`}
          variant="secondary"
          fullWidth
          disabled={!ready || writing !== null}
          onPress={() => void undo()}
        />
      </ScrollView>
    </>
  )
}
