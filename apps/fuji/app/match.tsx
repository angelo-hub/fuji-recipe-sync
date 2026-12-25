import { summary, type Look } from '@fuji-sync/recipes'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import React, { useMemo } from 'react'
import { Linking, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptic } from '@/lib/haptics'
import type { LibraryItem } from '@/lib/library'
import { looksOf, useMatchScan } from '@/lib/matchScan'
import { usePhotos } from '@/lib/photos'
import type { ScannedPhoto } from '@/lib/scan'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { Chip } from '@/ui/Chip'
import { FilmCanister } from '@/ui/FilmCanister'
import { Icon } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'
import { ProgressBar } from '@/ui/ProgressBar'

// Match photos: scans recent library photos, reads the settings the camera
// recorded and groups the shots under the recipe whose look they match. Exact
// matches start selected; close ones (a setting or two tweaked on the camera)
// show what differs and wait for a tap. Nothing is tagged until you confirm.
// Looks that fit no recipe are listed below, each with Save to library.

const RANGES = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const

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
  const diffs = best.match.diffs.map((d) => `${d.label} ${d.got}`)
  return (
    <Pressable
      onPress={onPress}
      disabled={tagged}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected, disabled: tagged }}
      accessibilityLabel={[s.filename, ...diffs].join(', ')}
      style={{ width: '33.333%', aspectRatio: 1, padding: 1.5 }}
    >
      <Image
        source={{ uri: s.photo.uri }}
        style={{ flex: 1, borderRadius: 8, opacity: tagged ? 0.4 : 1 }}
        contentFit="cover"
        recyclingKey={s.photo.assetId}
      />
      {selected ? (
        <View
          pointerEvents="none"
          className="absolute inset-[1.5px] rounded-lg border-[3px] border-accent-500"
        />
      ) : null}
      {diffs.length > 0 ? (
        // One line: the first difference, and how many more. All of them are in the label.
        <View className="absolute bottom-2 left-2 max-w-[75%] flex-row items-center rounded-full bg-black/60 px-2 py-0.5">
          <Text className="shrink text-caption font-semibold text-orange-300" numberOfLines={1}>
            {diffs[0]}
          </Text>
          {diffs.length > 1 ? (
            <Text className="ml-1 text-caption font-semibold text-white/80">
              +{diffs.length - 1}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View className="absolute right-2 top-2" pointerEvents="none">
        {tagged ? (
          <View className="rounded-full bg-black/60 px-2 py-0.5">
            <Text className="text-caption font-semibold text-white">Tagged</Text>
          </View>
        ) : selected ? (
          <View className="h-6 w-6 items-center justify-center rounded-full bg-accent-500">
            <Icon name="check" size={16} color="#ffffff" weight="bold" />
          </View>
        ) : (
          <View className="h-6 w-6 rounded-full border-[1.5px] border-white/90 bg-black/20" />
        )}
      </View>
    </Pressable>
  )
}

const LOOK_THUMBS = 6

function LookCard({
  look,
  onSave,
}: {
  look: Look<ScannedPhoto>
  onSave: () => void
}): React.JSX.Element {
  const shown = look.items.slice(0, LOOK_THUMBS)
  const more = look.items.length - shown.length
  return (
    <Card padded={false}>
      <View className="flex-row items-center gap-3 px-4 py-3">
        <FilmCanister film={look.recipe.film} size={40} />
        <View className="flex-1">
          <Text className="text-headline font-semibold text-neutral-900 dark:text-neutral-100">
            {look.recipe.film}
          </Text>
          <Text className="text-footnote text-neutral-500 dark:text-neutral-400" numberOfLines={2}>
            {look.items.length} {look.items.length === 1 ? 'photo' : 'photos'} ·{' '}
            {look.wbCustom !== undefined
              ? summary(look.recipe)
                  .split(' · ')
                  .map((part, i) => (i === 1 ? `Custom WB ${look.wbCustom}` : part))
                  .join(' · ')
              : summary(look.recipe)}
          </Text>
        </View>
      </View>
      <View className="flex-row flex-wrap px-1">
        {shown.map((s, i) => (
          <View
            key={s.photo.assetId}
            style={{ width: '33.333%', aspectRatio: 1, padding: 1 }}
            accessibilityLabel={s.filename}
          >
            <Image
              source={{ uri: s.photo.uri }}
              style={{ flex: 1, borderRadius: 6 }}
              contentFit="cover"
              recyclingKey={s.photo.assetId}
            />
            {more > 0 && i === shown.length - 1 ? (
              <View className="absolute inset-[1px] items-center justify-center rounded-md bg-black/50">
                <Text className="text-headline font-semibold text-white">+{more}</Text>
              </View>
            ) : null}
          </View>
        ))}
      </View>
      <View className="gap-2 p-3">
        {look.wbCustom !== undefined ? (
          <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
            These were shot with Custom WB {look.wbCustom}. Photos don't record its colour
            temperature, so the recipe keeps Auto: set the Kelvin in the recipe if you know it.
          </Text>
        ) : null}
        <Button title="Save to library" variant="secondary" fullWidth onPress={onSave} />
      </View>
    </Card>
  )
}

export default function MatchPhotos(): React.JSX.Element {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { tint } = useThemeColors()
  const tagged = usePhotos((s) => s.photos)
  const { phase, days, allPhotos, scanned, total, matched, unmatched, result, selected } =
    useMatchScan()
  const { setDays, setAllPhotos, start, cancel, toggle, setSelected, tag, saveLook } =
    useMatchScan.getState()
  const looks = useMemo(() => looksOf(unmatched), [unmatched])

  const taggedAssets = useMemo(
    () => new Set(tagged.flatMap((p) => (p.asset ? [p.asset.id] : []))),
    [tagged],
  )
  const groups = groupByRecipe(matched)
  const scanning = phase === 'scanning'

  const confirm = (): void => {
    const { tagged: n, changed } = tag()
    const done = n === 1 ? '1 photo tagged' : `${n} photos tagged`
    if (changed > 0) {
      // Stay: the changed photos are shown as they match now, for another look.
      haptic('warn')
      showToast(
        `${done}. ${changed === 1 ? '1 photo' : `${changed} photos`} no longer match the way they did, because a recipe changed. Check them again.`,
        'error',
      )
      return
    }
    haptic('success')
    showToast(done, 'success')
    router.back()
  }

  const save = (look: Look<ScannedPhoto>): void => {
    const name = saveLook(look)
    if (name === null) {
      showToast('Your library is full. Remove a recipe to save this one.', 'error')
      return
    }
    haptic('success')
    showToast(`Saved “${name}”. Its photos are ticked to tag.`, 'success')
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
          {scanning ? (
            <View className="gap-2">
              <View className="gap-0.5">
                <Text
                  className="text-subhead font-semibold text-neutral-900 dark:text-neutral-100"
                  style={{ fontVariant: ['tabular-nums'] }}
                  numberOfLines={1}
                >
                  {total > 0
                    ? `Reading ${scanned} of ${total}${allPhotos ? '' : ' Fujifilm photos'}`
                    : 'Looking for photos…'}
                </Text>
                <Text
                  className="text-footnote text-neutral-500 dark:text-neutral-400"
                  style={{ fontVariant: ['tabular-nums'] }}
                  numberOfLines={1}
                >
                  {matched.length} {matched.length === 1 ? 'match' : 'matches'} · {looks.length} new{' '}
                  {looks.length === 1 ? 'look' : 'looks'}
                </Text>
              </View>
              <ProgressBar value={total > 0 ? scanned / total : null} />
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                You can leave this screen; the scan keeps going.
              </Text>
              <Button title="Cancel" variant="secondary" fullWidth onPress={cancel} />
            </View>
          ) : (
            <>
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
              <View className="flex-row flex-wrap gap-2">
                <Chip
                  label="Fujifilm files"
                  selected={!allPhotos}
                  onPress={() => setAllPhotos(false)}
                />
                <Chip label="All photos" selected={allPhotos} onPress={() => setAllPhotos(true)} />
              </View>
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                {allPhotos
                  ? 'Reads every photo in the range. Slower; use it if you renamed files on the camera.'
                  : 'Reads only DSCF and _DSF files, the names Fujifilm cameras give photos.'}
              </Text>
              <Button
                title={phase === 'done' ? 'Scan again' : 'Scan photos'}
                variant={phase === 'done' ? 'secondary' : 'primary'}
                fullWidth
                onPress={() => void start()}
              />
            </>
          )}
        </Card>

        {phase === 'denied' ? (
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

        {result !== null ? (
          <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
            {result.cancelled ? `Stopped after ${result.scanned} of ${result.total}. ` : ''}
            {matched.length} match recipes · {unmatched.length} fit none
            {result.other > 0 ? ` · ${result.other} without Fujifilm settings` : ''}
            {result.skipped > 0 ? ` · ${result.skipped} from other cameras skipped` : ''}
            {result.access === 'limited'
              ? '. Only the photos you shared with the app were checked.'
              : ''}
          </Text>
        ) : null}

        {groups.map((g) => {
          const exact = g.photos.filter((s) => s.candidates[0]!.match.kind === 'exact').length
          const open = g.photos.map((s) => s.photo.assetId).filter((id) => !taggedAssets.has(id))
          const picked = open.filter((id) => selected.has(id)).length
          const all = open.length > 0 && picked === open.length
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
                    {picked > 0 ? ` · ${picked} selected` : ''}
                  </Text>
                </View>
                {open.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      haptic('select')
                      setSelected(open, !all)
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    className="rounded-full bg-fill px-3 py-1.5 active:opacity-70 dark:bg-fill-dark"
                  >
                    <Text className="text-subhead font-semibold" style={{ color: tint }}>
                      {all ? 'Clear' : 'Select all'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <View className="flex-row flex-wrap px-1 pb-1">
                {g.photos.map((s) => (
                  <PhotoTile
                    key={s.photo.assetId}
                    s={s}
                    selected={selected.has(s.photo.assetId)}
                    tagged={taggedAssets.has(s.photo.assetId)}
                    onPress={() => {
                      haptic('select')
                      toggle(s.photo.assetId)
                    }}
                  />
                ))}
              </View>
            </Card>
          )
        })}

        {looks.length > 0 ? (
          <View className="gap-3">
            <View className="px-1">
              <Text className="text-title3 font-semibold text-neutral-900 dark:text-neutral-100">
                Not in your library
              </Text>
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                Looks your camera recorded that fit no recipe. Save one to add it as a recipe and
                tag its photos.
              </Text>
            </View>
            {looks.map((look) => (
              <LookCard key={look.key} look={look} onSave={() => save(look)} />
            ))}
          </View>
        ) : null}
      </ScrollView>

      {phase === 'done' && matched.length > 0 ? (
        <View
          className="absolute bottom-0 left-0 right-0 border-t border-sep bg-canvas px-4 pt-3 dark:border-sep-dark dark:bg-canvas-dark"
          style={{ paddingBottom: insets.bottom + 8 }}
        >
          <View className="flex-row items-center gap-3">
            <View className="flex-1">
              <Text className="text-subhead font-semibold text-neutral-900 dark:text-neutral-100">
                {selected.size === 0
                  ? 'Nothing selected'
                  : `${selected.size} ${selected.size === 1 ? 'photo' : 'photos'} selected`}
              </Text>
              {selected.size > 0 ? (
                <Pressable
                  onPress={() => setSelected([...selected], false)}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text className="text-footnote font-semibold" style={{ color: tint }}>
                    Clear selection
                  </Text>
                </Pressable>
              ) : (
                <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                  Tap photos to choose them
                </Text>
              )}
            </View>
            <Button
              title={selected.size > 0 ? `Tag ${selected.size}` : 'Tag'}
              disabled={selected.size === 0}
              onPress={confirm}
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}
