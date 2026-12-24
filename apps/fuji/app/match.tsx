import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import React, { useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptic } from '@/lib/haptics'
import { useLibrary, type LibraryItem } from '@/lib/library'
import { usePhotos } from '@/lib/photos'
import { ScanDenied, scanLibrary, type ScannedPhoto, type ScanResult } from '@/lib/scan'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { Chip } from '@/ui/Chip'
import { FilmCanister } from '@/ui/FilmCanister'
import { Icon } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'

// Match photos: scans recent library photos, reads the settings the camera
// recorded and groups the shots under the recipe whose look they match. Exact
// matches start selected; close ones (a setting or two tweaked on the camera)
// show what differs and wait for a tap. Nothing is tagged until you confirm.

const RANGES = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const

type Phase =
  | { at: 'idle' }
  | { at: 'scanning'; done: number; total: number }
  | { at: 'done'; result: ScanResult }
  | { at: 'denied' }

interface Group {
  item: LibraryItem
  photos: ScannedPhoto[]
}

function groupByRecipe(matched: ScannedPhoto[]): Group[] {
  const groups = new Map<string, Group>()
  for (const s of matched) {
    const best = s.candidates[0]!
    const g = groups.get(best.item.id) ?? { item: best.item, photos: [] }
    g.photos.push(s)
    groups.set(best.item.id, g)
  }
  return [...groups.values()].sort((a, b) => b.photos.length - a.photos.length)
}

function PhotoTile({
  s,
  selected,
  tagged,
  onPress,
}: {
  s: ScannedPhoto
  selected: boolean
  tagged: boolean
  onPress: () => void
}): React.JSX.Element {
  const best = s.candidates[0]!
  const diff = best.match.diffs[0]
  return (
    <Pressable
      onPress={onPress}
      disabled={tagged}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled: tagged }}
      accessibilityLabel={`${s.filename}${diff !== undefined ? `, ${diff.label} ${diff.got}` : ''}`}
      style={{ width: '33.333%', aspectRatio: 1, padding: 1 }}
    >
      <Image
        source={{ uri: s.photo.uri }}
        style={{ flex: 1, borderRadius: 6, opacity: tagged ? 0.45 : 1 }}
        contentFit="cover"
        recyclingKey={s.photo.assetId}
      />
      {diff !== undefined ? (
        <View className="absolute bottom-1 left-1 right-1 rounded-md bg-black/55 px-1.5 py-0.5">
          <Text className="text-caption font-semibold text-orange-300" numberOfLines={1}>
            {diff.label} {diff.got}
            {best.match.diffs.length > 1 ? ` +${best.match.diffs.length - 1}` : ''}
          </Text>
        </View>
      ) : null}
      <View className="absolute right-2 top-2">
        {tagged ? (
          <View className="rounded-full bg-black/55 px-1.5 py-0.5">
            <Text className="text-caption font-semibold text-white">Tagged</Text>
          </View>
        ) : (
          <View
            className={`h-6 w-6 items-center justify-center rounded-full border-2 border-white ${selected ? 'bg-accent-500' : 'bg-black/25'}`}
          >
            {selected ? <Icon name="check" size={14} color="#ffffff" weight="bold" /> : null}
          </View>
        )}
      </View>
    </Pressable>
  )
}

export default function MatchPhotos(): React.JSX.Element {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const items = useLibrary((s) => s.items)
  const tagged = usePhotos((s) => s.photos)
  const [days, setDays] = useState<number>(7)
  const [phase, setPhase] = useState<Phase>({ at: 'idle' })
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const taggedAssets = useMemo(
    () => new Set(tagged.flatMap((p) => (p.asset ? [p.asset.id] : []))),
    [tagged],
  )
  const groups = phase.at === 'done' ? groupByRecipe(phase.result.matched) : []

  const scan = async (): Promise<void> => {
    setPhase({ at: 'scanning', done: 0, total: 0 })
    try {
      const result = await scanLibrary(items, {
        days,
        onProgress: (done, total) => setPhase({ at: 'scanning', done, total }),
      })
      // Exact matches not yet tagged start selected.
      setSelected(
        new Set(
          result.matched
            .filter(
              (s) => s.candidates[0]!.match.kind === 'exact' && !taggedAssets.has(s.photo.assetId),
            )
            .map((s) => s.photo.assetId),
        ),
      )
      setPhase({ at: 'done', result })
      haptic('success')
    } catch (e) {
      if (e instanceof ScanDenied) setPhase({ at: 'denied' })
      else {
        setPhase({ at: 'idle' })
        showToast(`Scan failed: ${e instanceof Error ? e.message : String(e)}`, 'error')
      }
    }
  }

  const toggle = (id: string): void => {
    haptic('select')
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const tag = (): void => {
    if (phase.at !== 'done') return
    const tags = phase.result.matched
      .filter((s) => selected.has(s.photo.assetId))
      .map((s) => ({ recipeId: s.candidates[0]!.item.id, photo: s.photo }))
    const n = usePhotos.getState().tagLibrary(tags)
    haptic('success')
    showToast(n === 1 ? '1 photo tagged' : `${n} photos tagged`, 'success')
    router.back()
  }

  return (
    <View className="flex-1 bg-canvas dark:bg-canvas-dark">
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4"
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
      >
        <Card padded>
          <View className="flex-row items-start gap-3">
            <IconTile name="sparkles" color="indigo" size={38} />
            <Text className="flex-1 text-callout text-neutral-700 dark:text-neutral-300">
              Your camera records the film simulation, grain, white balance and tone in every photo.
              Photos whose look matches a recipe in your library are grouped under it. ISO and
              exposure don't count, since they change shot to shot.
            </Text>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {RANGES.map((r) => (
              <Chip
                key={r.days}
                label={r.label}
                selected={days === r.days}
                onPress={() => setDays(r.days)}
              />
            ))}
          </View>
          <Button
            title={
              phase.at === 'scanning'
                ? phase.total > 0
                  ? `Reading ${phase.done} of ${phase.total}…`
                  : 'Looking for photos…'
                : phase.at === 'done'
                  ? 'Scan again'
                  : 'Scan photos'
            }
            loading={phase.at === 'scanning'}
            fullWidth
            onPress={() => void scan()}
          />
        </Card>

        {phase.at === 'denied' ? (
          <Card padded={false}>
            <ListRow
              leading={<IconTile name="photos" color="red" />}
              title="Photo access is off"
              subtitle="Allow access to your photos in Settings to match them with recipes"
              detail="Settings"
              onPress={() => void Linking.openSettings()}
              last
            />
          </Card>
        ) : null}

        {phase.at === 'done' ? (
          <>
            <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
              {phase.result.matched.length} photos match recipes · {phase.result.unmatched} Fuji
              photos fit none · {phase.result.other} from other cameras or without settings
              {phase.result.access === 'limited'
                ? '. Only the photos you shared with the app were checked.'
                : ''}
            </Text>
            {groups.map((g) => {
              const exact = g.photos.filter((s) => s.candidates[0]!.match.kind === 'exact').length
              return (
                <Card key={g.item.id} padded={false}>
                  <View className="flex-row items-center gap-3 px-4 py-3">
                    <FilmCanister film={g.item.recipe.film} size={40} />
                    <View className="flex-1">
                      <Text className="text-headline font-semibold text-neutral-900 dark:text-neutral-100">
                        {g.item.recipe.name}
                      </Text>
                      <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                        {exact} exact
                        {g.photos.length > exact ? ` · ${g.photos.length - exact} close` : ''}
                      </Text>
                    </View>
                  </View>
                  <View className="flex-row flex-wrap px-1 pb-1">
                    {g.photos.map((s) => (
                      <PhotoTile
                        key={s.photo.assetId}
                        s={s}
                        selected={selected.has(s.photo.assetId)}
                        tagged={taggedAssets.has(s.photo.assetId)}
                        onPress={() => toggle(s.photo.assetId)}
                      />
                    ))}
                  </View>
                </Card>
              )
            })}
          </>
        ) : null}
      </ScrollView>

      {phase.at === 'done' && phase.result.matched.length > 0 ? (
        <View
          className="absolute bottom-0 left-0 right-0 border-t border-sep bg-canvas px-4 pt-3 dark:border-sep-dark dark:bg-canvas-dark"
          style={{ paddingBottom: insets.bottom + 8 }}
        >
          <Button
            title={selected.size === 1 ? 'Tag 1 photo' : `Tag ${selected.size} photos`}
            disabled={selected.size === 0}
            fullWidth
            onPress={tag}
          />
        </View>
      ) : null}
    </View>
  )
}
