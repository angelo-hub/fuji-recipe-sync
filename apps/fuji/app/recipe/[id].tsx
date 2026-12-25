import {
  describe,
  describeShooting,
  fitOf,
  needsAdapting,
  recipeIssues,
  shareMessage,
} from '@fuji-sync/recipes'
import { Image } from 'expo-image'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React from 'react'
import { Linking, Pressable, ScrollView, Share, Text, View } from 'react-native'

import { adaptPrompt } from '@/lib/assistant'
import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { sourceOf, useLibrary } from '@/lib/library'
import { photoUri, usePhotos } from '@/lib/photos'
import { useThemeColors } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { EmptyState } from '@/ui/EmptyState'
import { FilmCarousel } from '@/ui/FilmCarousel'
import { Icon } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'
import { AskCard } from '@/ui/AskCard'
import { ListRow } from '@/ui/ListRow'
import { fitBadge, RecipeHero } from '@/ui/RecipeHero'
import { SettingRows } from '@/ui/SettingRows'

// A recipe in the library: its look, settings, how to shoot it, the photos
// tagged with it, and where it came from. Edit opens the editor as a sheet.

function HeaderButton({
  icon,
  label,
  onPress,
}: {
  icon: 'share' | 'pencil'
  label: string
  onPress: () => void
}): React.JSX.Element {
  // iOS wraps header items in a glass pill and tints them with the label
  // colour; equal square targets keep the two glyphs evenly spaced inside it.
  const { ink } = useThemeColors()
  return (
    <Pressable
      onPress={() => {
        haptic('select')
        onPress()
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-9 w-9 items-center justify-center active:opacity-50"
    >
      <Icon name={icon} size={21} color={ink} weight="regular" />
    </Pressable>
  )
}

export default function RecipePage(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const camera = useCamera((s) => s.camera)
  const allPhotos = usePhotos((s) => s.photos)
  const photos = allPhotos.filter((p) => p.recipeId === id)

  if (item === undefined) {
    return <EmptyState icon="film" title="Recipe not found" body="It may have been deleted." />
  }
  const { recipe, origin } = item
  const issues = recipeIssues(recipe, camera)
  const shooting = describeShooting(recipe)
  const fit = origin !== undefined ? fitOf(origin.title, camera) : undefined
  const adaptable = needsAdapting(recipe, camera, sourceOf(item, camera))

  const share = (): void => void Share.share({ message: shareMessage(recipe, origin) })
  const edit = (): void => router.push({ pathname: '/recipe/edit/[id]', params: { id: item.id } })
  const assist = (prompt?: string): void =>
    router.push({
      pathname: '/recipe/assist/[id]',
      params: prompt === undefined ? { id: item.id } : { id: item.id, prompt },
    })
  const history = (): void =>
    router.push({ pathname: '/recipe/history/[id]', params: { id: item.id } })
  const fork = (): void => {
    const newId = useLibrary.getState().fork(item.id)
    if (newId === null) {
      showToast('The library is full (32 recipes)', 'error')
      return
    }
    haptic('success')
    router.push({ pathname: '/recipe/[id]', params: { id: newId } })
  }
  const versionCount = item.versions?.length ?? 0
  const addPhotos = async (): Promise<void> => {
    try {
      const n = await usePhotos.getState().pick(item.id)
      if (n > 0) {
        haptic('success')
        showToast(n === 1 ? 'Photo tagged' : `${n} photos tagged`, 'success')
      }
    } catch (e) {
      showToast(`Could not add photos: ${e instanceof Error ? e.message : String(e)}`, 'error')
    }
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View className="flex-row items-center gap-1">
              <HeaderButton icon="share" label="Share recipe" onPress={share} />
              <HeaderButton icon="pencil" label="Edit recipe" onPress={edit} />
            </View>
          ),
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 p-4 pb-16"
      >
        <RecipeHero
          recipe={recipe}
          eyebrow={
            item.forkedFrom !== undefined
              ? `Fork of ${item.forkedFrom.name}`
              : origin !== undefined
                ? [origin.site, origin.author].filter(Boolean).join(' · ')
                : undefined
          }
          badge={fitBadge(recipe, camera, fit)}
        />

        {issues.length > 0 || adaptable ? (
          <Card>
            {issues.length === 0 ? (
              <Text className="text-callout text-neutral-800 dark:text-neutral-200">
                Written for {fit === 'newer' ? 'a newer' : 'another'} camera generation. The
                assistant can tune it for your {camera.name}.
              </Text>
            ) : null}
            {issues.map((i) => (
              <View key={i.text} className="flex-row items-start gap-3">
                <IconTile name="warning" color={i.level === 'error' ? 'red' : 'orange'} size={26} />
                <Text className="flex-1 text-callout text-neutral-800 dark:text-neutral-200">
                  {i.text}
                </Text>
              </View>
            ))}
            {adaptable ? (
              <Button
                title={`Adapt for my ${camera.name}`}
                variant="secondary"
                onPress={() => assist(adaptPrompt(camera))}
              />
            ) : null}
          </Card>
        ) : null}

        <AskCard
          index={1}
          onAsk={assist}
          onFork={fork}
          onHistory={history}
          versions={versionCount}
        />

        <View>
          <View className="mb-2 flex-row items-end justify-between px-1">
            <Text className="text-caption font-semibold uppercase tracking-caps text-neutral-500 dark:text-neutral-400">
              Photos{photos.length > 0 ? ` · ${photos.length}` : ''}
            </Text>
            <Pressable onPress={() => void addPhotos()} hitSlop={8} accessibilityRole="button">
              <Text className="text-subhead font-semibold text-accent-600 dark:text-accent-400">
                Add
              </Text>
            </Pressable>
          </View>
          {photos.length === 0 ? (
            <Card padded={false}>
              <ListRow
                title="Tag photos with this recipe"
                subtitle="Pick shots from your library to keep and share with it"
                leading={<IconTile name="photoAdd" color="blue" />}
                onPress={() => void addPhotos()}
                last
              />
            </Card>
          ) : (
            <FilmCarousel
              data={photos}
              height={300}
              keyExtractor={(p) => p.id}
              renderItem={(p) => (
                <Pressable
                  onPress={() => router.push({ pathname: '/photo/[id]', params: { id: p.id } })}
                  accessibilityRole="imagebutton"
                  accessibilityLabel="Open photo"
                  className="flex-1 overflow-hidden rounded-[28px] bg-fill active:opacity-90 dark:bg-fill-dark"
                  style={{ borderCurve: 'continuous' }}
                >
                  <Image
                    source={{ uri: photoUri(p) }}
                    style={{ flex: 1 }}
                    contentFit="cover"
                    transition={150}
                  />
                </Pressable>
              )}
            />
          )}
        </View>

        <Card title="Settings" index={3} padded={false}>
          <SettingRows lines={describe(recipe)} />
        </Card>

        {shooting.length > 0 ? (
          <Card
            title="Shooting"
            subtitle="Set these on the camera; a slot can't hold them"
            index={4}
            padded={false}
          >
            <SettingRows lines={shooting} />
          </Card>
        ) : null}

        {origin !== undefined ? (
          <Card title="Source" index={5} padded={false}>
            <ListRow
              title={origin.title}
              subtitle={[origin.author, origin.site].filter(Boolean).join(' · ')}
              leading={<IconTile name="safari" color="blue" />}
              onPress={() => void Linking.openURL(origin.url)}
              last
            />
          </Card>
        ) : null}
      </ScrollView>
    </>
  )
}
