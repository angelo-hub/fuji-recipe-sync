import {
  CAMERA_NAME_MAX,
  DR_PRIORITIES,
  DR_VALUES,
  EV_RANGE,
  GRAINS,
  ISO_STEPS,
  KELVIN_RANGE,
  LEVELS,
  TONES,
  WB_MODES,
  WB_SHIFT_RANGE,
  blankRecipe,
  cameraName,
  drLabel,
  drPriorityLabel,
  evLabel,
  formatSigned,
  hasShooting,
  grainLabel,
  isMono,
  levelLabel,
  snapEv,
  withDefaults,
  wbLabel,
  type DrPriority,
  type Recipe,
  type Shooting,
  type SlotSettings,
  type ToneKey,
  type WbMode,
} from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useState } from 'react'
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native'

import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { ChoiceRow } from '@/ui/ChoiceRow'
import { Stepper } from '@/ui/Stepper'

// Create or edit a recipe. Every control stays inside the camera's ranges, so a
// saved recipe always writes. Colour-only settings grey out for monochrome films
// (the camera ignores them there).

type WbChoice = WbMode | 'kelvin'
const WB_CHOICES: readonly WbChoice[] = [...WB_MODES, 'kelvin']
const DR_CHOICES = [0, ...DR_VALUES] as const

type IsoMode = 'unset' | 'auto' | 'fixed'
const ISO_MODES: readonly IsoMode[] = ['unset', 'auto', 'fixed']
const ISO_MODE_LABELS: Record<IsoMode, string> = { unset: 'Not set', auto: 'Auto', fixed: 'Fixed' }
type PriorityChoice = DrPriority | 'unset'
const PRIORITY_CHOICES: readonly PriorityChoice[] = ['unset', ...DR_PRIORITIES]

export default function RecipeEditor(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { placeholder, tint } = useThemeColors()
  const existing = useLibrary((s) => s.items.find((i) => i.id === id))
  const isNew = id === 'new' || existing === undefined
  const [draft, setDraft] = useState<SlotSettings>(() =>
    withDefaults(existing?.recipe ?? blankRecipe()),
  )
  const [shoot, setShoot] = useState<Shooting>(() => existing?.recipe.shoot ?? {})
  const [dirty, setDirty] = useState(false)

  const set = <K extends keyof SlotSettings>(key: K, value: SlotSettings[K]): void => {
    setDraft((d) => ({ ...d, [key]: value }))
    setDirty(true)
  }
  const setShot = <K extends keyof Shooting>(key: K, value: Shooting[K] | undefined): void => {
    setShoot((s) => {
      const next = { ...s }
      if (value === undefined) delete next[key]
      else next[key] = value
      return next
    })
    setDirty(true)
  }
  const isoMode: IsoMode = shoot.iso === undefined ? 'unset' : shoot.iso.auto ? 'auto' : 'fixed'
  const ev = shoot.ev
  const camera = useCamera((s) => s.camera)
  // The camera's films, plus the recipe's own if the camera lacks it (so it shows as selected).
  const films = camera.films.includes(draft.film) ? camera.films : [draft.film, ...camera.films]
  const mono = isMono(draft.film)
  const kelvin = typeof draft.wb === 'number'
  const name = draft.name.trim()

  const save = (): void => {
    if (name === '') {
      showToast('Give the recipe a name', 'error')
      return
    }
    const recipe: Recipe = { ...draft, name, ...(hasShooting(shoot) ? { shoot } : {}) }
    const lib = useLibrary.getState()
    if (isNew) {
      if (lib.add(recipe) === null) {
        showToast('The library is full (32 recipes)', 'error')
        return
      }
    } else {
      lib.update(existing.id, recipe)
    }
    haptic('success')
    router.back()
  }

  const remove = (): void => {
    if (existing === undefined) return
    Alert.alert(
      `Delete "${existing.recipe.name}"?`,
      'It is removed from the remote on the next sync.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            useLibrary.getState().remove(existing.id)
            haptic('warn')
            router.dismissTo('/')
          },
        },
      ],
    )
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: isNew ? 'New recipe' : 'Edit recipe',
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
              <Text className="text-body" style={{ color: tint }}>
                Cancel
              </Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              onPress={save}
              hitSlop={12}
              disabled={!dirty && !isNew}
              accessibilityRole="button"
            >
              <Text
                className={`text-body font-semibold ${!dirty && !isNew ? 'opacity-40' : ''}`}
                style={{ color: tint }}
              >
                Save
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-6 p-4 pb-16"
      >
        <Card title="Name">
          <TextInput
            value={draft.name}
            onChangeText={(t) => set('name', t)}
            placeholder="Recipe name"
            placeholderTextColor={placeholder}
            autoCapitalize="words"
            className="text-body text-neutral-900 dark:text-neutral-100"
          />
          <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
            The camera shows the first {CAMERA_NAME_MAX} characters: "{cameraName(draft.name)}"
          </Text>
        </Card>

        <Card title="Film">
          <ChoiceRow
            label="Film simulation"
            options={films}
            value={draft.film}
            onChange={(f) => set('film', f)}
            note={
              camera.films.includes(draft.film)
                ? undefined
                : `${camera.name} doesn't have ${draft.film}; pick another to write this recipe.`
            }
          />
          <ChoiceRow
            label="Grain"
            options={GRAINS}
            value={draft.grain}
            onChange={(g) => set('grain', g)}
            labelOf={grainLabel}
          />
          <ChoiceRow
            label="Color Chrome"
            options={LEVELS}
            value={draft.color_chrome}
            onChange={(l) => set('color_chrome', l)}
            labelOf={levelLabel}
            disabled={mono}
          />
          <ChoiceRow
            label="Color Chrome FX Blue"
            options={LEVELS}
            value={draft.fx_blue}
            onChange={(l) => set('fx_blue', l)}
            labelOf={levelLabel}
            disabled={mono}
            note={mono ? 'Not used by monochrome films.' : undefined}
          />
        </Card>

        <Card title="White balance">
          <ChoiceRow<WbChoice>
            label="Mode"
            options={WB_CHOICES}
            value={kelvin ? 'kelvin' : (draft.wb as WbMode)}
            onChange={(c) => set('wb', c === 'kelvin' ? 5500 : c)}
            labelOf={(c) => (c === 'kelvin' ? 'Kelvin' : wbLabel(c))}
          />
          {kelvin ? (
            <Stepper
              label="Temperature"
              value={draft.wb as number}
              min={KELVIN_RANGE.min}
              max={KELVIN_RANGE.max}
              step={100}
              format={(v) => `${v}K`}
              onChange={(v) => set('wb', v)}
            />
          ) : null}
          <Stepper
            label="Shift red"
            value={draft.wb_shift[0]}
            min={WB_SHIFT_RANGE.min}
            max={WB_SHIFT_RANGE.max}
            step={1}
            format={formatSigned}
            onChange={(v) => set('wb_shift', [v, draft.wb_shift[1]])}
            disabled={mono}
          />
          <Stepper
            label="Shift blue"
            value={draft.wb_shift[1]}
            min={WB_SHIFT_RANGE.min}
            max={WB_SHIFT_RANGE.max}
            step={1}
            format={formatSigned}
            onChange={(v) => set('wb_shift', [draft.wb_shift[0], v])}
            disabled={mono}
          />
        </Card>

        <Card title="Tone">
          <ChoiceRow
            label="Dynamic range"
            options={DR_CHOICES}
            value={draft.dr}
            onChange={(v) => set('dr', v)}
            labelOf={drLabel}
            note={draft.dr === 0 ? 'Leaves the camera’s current DR setting.' : undefined}
          />
          {(Object.keys(TONES) as ToneKey[]).map((key) => (
            <Stepper
              key={key}
              label={TONES[key].label}
              value={draft[key]}
              min={TONES[key].min}
              max={TONES[key].max}
              step={TONES[key].step}
              format={formatSigned}
              onChange={(v) => set(key, v)}
              disabled={(mono && key === 'color') || (key === 'clarity' && !camera.clarity)}
            />
          ))}
        </Card>

        <Card title="Shooting" subtitle="Not stored in a slot; set these on the camera">
          <ChoiceRow
            label="ISO"
            options={ISO_MODES}
            value={isoMode}
            labelOf={(m) => ISO_MODE_LABELS[m]}
            onChange={(m) =>
              setShot(
                'iso',
                m === 'unset'
                  ? undefined
                  : m === 'auto'
                    ? { auto: true, max: shoot.iso?.max ?? 6400 }
                    : { auto: false, min: shoot.iso?.min ?? 400, max: shoot.iso?.min ?? 400 },
              )
            }
          />
          {shoot.iso?.auto === true ? (
            <>
              <ChoiceRow<number>
                label="Lowest ISO"
                options={[0, ...ISO_STEPS]}
                value={shoot.iso.min ?? 0}
                labelOf={(v) => (v === 0 ? 'Base' : String(v))}
                onChange={(v) =>
                  setShot('iso', {
                    auto: true,
                    ...(v === 0 ? {} : { min: v }),
                    ...(shoot.iso?.max !== undefined ? { max: Math.max(v, shoot.iso.max) } : {}),
                  })
                }
              />
              <ChoiceRow<number>
                label="Highest ISO"
                options={ISO_STEPS}
                value={shoot.iso.max ?? 6400}
                onChange={(v) =>
                  setShot('iso', {
                    auto: true,
                    ...(shoot.iso?.min !== undefined ? { min: Math.min(v, shoot.iso.min) } : {}),
                    max: v,
                  })
                }
              />
            </>
          ) : null}
          {shoot.iso?.auto === false ? (
            <ChoiceRow<number>
              label="ISO value"
              options={ISO_STEPS}
              value={shoot.iso.min ?? 400}
              onChange={(v) => setShot('iso', { auto: false, min: v, max: v })}
            />
          ) : null}
          <Stepper
            label="Exposure from"
            value={Math.round((ev?.[0] ?? 0) * 3)}
            min={EV_RANGE.min * 3}
            max={EV_RANGE.max * 3}
            step={1}
            format={(t) => evLabel(t / 3)}
            onChange={(t) => {
              const from = snapEv(t / 3)
              setShot('ev', [from, Math.max(from, ev?.[1] ?? from)])
            }}
          />
          <Stepper
            label="Exposure to"
            value={Math.round((ev?.[1] ?? 0) * 3)}
            min={EV_RANGE.min * 3}
            max={EV_RANGE.max * 3}
            step={1}
            format={(t) => evLabel(t / 3)}
            onChange={(t) => {
              const to = snapEv(t / 3)
              setShot('ev', [Math.min(to, ev?.[0] ?? to), to])
            }}
          />
          {ev !== undefined ? (
            <Button
              title="Clear exposure"
              variant="secondary"
              onPress={() => setShot('ev', undefined)}
            />
          ) : null}
          <ChoiceRow<PriorityChoice>
            label="D-Range Priority"
            options={PRIORITY_CHOICES}
            value={shoot.dr_priority ?? 'unset'}
            labelOf={(p) => (p === 'unset' ? 'Not set' : drPriorityLabel(p))}
            onChange={(p) => setShot('dr_priority', p === 'unset' ? undefined : p)}
            note={
              shoot.dr_priority !== undefined && shoot.dr_priority !== 'off'
                ? 'With D-Range Priority on, the camera ignores the DR and tone settings above.'
                : undefined
            }
          />
        </Card>

        <View className="gap-3">
          <Button title={isNew ? 'Add to library' : 'Save'} size="lg" fullWidth onPress={save} />
          {!isNew ? (
            <Button title="Delete recipe" variant="destructive" fullWidth onPress={remove} />
          ) : null}
        </View>
      </ScrollView>
    </>
  )
}
