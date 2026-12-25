import {
  cameraFromTitle,
  cameraName,
  describe,
  describeShooting,
  fitOf,
  recipeIssues,
  type ImportedPage,
} from '@fuji-sync/recipes'
import { useRouter } from 'expo-router'
import React from 'react'
import { Image, Linking, Pressable, ScrollView, Text, View } from 'react-native'

import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { IconTile } from '@/ui/IconTile'
import { fitBadge, RecipeHero } from '@/ui/RecipeHero'
import { SettingRows } from '@/ui/SettingRows'

// A recipe read from a web page, before it joins the library: example photos,
// credit and a link back, the settings as the camera will get them, and notes
// on anything the importer adjusted or could not carry over.

type Props = {
  page: ImportedPage
  site: string
}

export function RecipePreview({ page, site }: Props): React.JSX.Element {
  const router = useRouter()
  // Pasted text has no page: no link back, and it is never "already added".
  const hasPage = page.url !== ''
  const existing = useLibrary((s) =>
    hasPage ? s.items.find((i) => i.origin?.url === page.url) : undefined,
  )
  const recipe = page.recipe
  const camera = useCamera((s) => s.camera)
  const fit = hasPage ? fitOf(cameraFromTitle(page.title), camera) : undefined
  const issues = recipe !== null ? recipeIssues(recipe, camera) : []
  const credit = [site, page.author].filter((x) => x !== '').join(' · ')
  // The example photos are the recipe author's work, shown from their page.
  const photoCredit =
    page.author !== '' ? `Photos by ${page.author} on ${site}` : `Photos from ${site}`

  const add = (): void => {
    if (recipe === null) return
    const origin = hasPage
      ? {
          url: page.url,
          title: page.title,
          site,
          ...(page.author !== '' ? { author: page.author } : {}),
        }
      : undefined
    const id = useLibrary.getState().add(recipe, origin)
    if (id === null) {
      showToast('The library is full (32 recipes)', 'error')
      return
    }
    haptic('success')
    showToast(`Added "${recipe.name}"`, 'success')
    router.push({ pathname: '/recipe/[id]', params: { id } })
  }

  return (
    <View className="gap-6">
      {page.images.length > 0 ? (
        <View className="gap-2">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2"
          >
            {page.images.map((uri) => (
              <Pressable
                key={uri}
                disabled={!hasPage}
                onPress={() => void Linking.openURL(page.url)}
                accessibilityRole={hasPage ? 'link' : 'image'}
                accessibilityLabel={`Example photo. ${photoCredit}`}
                className="active:opacity-90"
              >
                <Image
                  source={{ uri }}
                  className="h-44 w-64 rounded-2xl bg-neutral-200 dark:bg-fill-dark"
                  resizeMode="cover"
                />
              </Pressable>
            ))}
          </ScrollView>
          <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
            {photoCredit}
          </Text>
        </View>
      ) : null}

      {recipe !== null ? (
        <>
          <RecipeHero recipe={recipe} eyebrow={credit} badge={fitBadge(recipe, camera, fit)} />
          {issues.length > 0 ? (
            <Card>
              {issues.map((i) => (
                <View key={i.text} className="flex-row items-start gap-3">
                  <IconTile
                    name="warning"
                    color={i.level === 'error' ? 'red' : 'orange'}
                    size={26}
                  />
                  <Text className="flex-1 text-callout text-neutral-800 dark:text-neutral-200">
                    {i.text}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}
          <Card
            title="Settings"
            subtitle={`Shows as "${cameraName(recipe.name)}" on the camera`}
            padded={false}
          >
            <SettingRows lines={describe(recipe)} />
          </Card>
          {describeShooting(recipe).length > 0 ? (
            <Card
              title="Shooting"
              subtitle="Set these on the camera; a slot can't hold them"
              padded={false}
            >
              <SettingRows lines={describeShooting(recipe)} />
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <View className="gap-1 px-1">
            <Text className="text-title2 font-bold text-neutral-900 dark:text-neutral-100">
              {page.title}
            </Text>
            <Text className="text-footnote text-neutral-500 dark:text-neutral-400">{credit}</Text>
          </View>
          <Card>
            <View className="flex-row items-start gap-3">
              <IconTile name="warning" color="orange" size={26} />
              <Text className="flex-1 text-callout text-neutral-700 dark:text-neutral-200">
                {page.notes.find((n) => n.startsWith('Unknown film')) !== undefined
                  ? `This recipe uses a film simulation the app doesn't know yet (${page.notes.find((n) => n.startsWith('Unknown film'))?.replace(/^Unknown film simulation /, '')}), probably from a newer camera.`
                  : 'No recipe settings found on this page. Recipe pages list lines like "Film Simulation: Classic Chrome".'}
              </Text>
            </View>
          </Card>
        </>
      )}

      {page.notes.length > 0 ? (
        <Card title="Notes" collapsible collapseKey="import-notes">
          {page.notes.map((n) => (
            <Text
              key={n}
              className="text-footnote leading-5 text-neutral-600 dark:text-neutral-300"
            >
              • {n}
            </Text>
          ))}
        </Card>
      ) : null}

      <View className="gap-3">
        {existing !== undefined ? (
          <Button
            title="In your library · Open"
            variant="secondary"
            size="lg"
            fullWidth
            onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: existing.id } })}
          />
        ) : (
          <Button
            title="Add to library"
            size="lg"
            fullWidth
            disabled={recipe === null}
            onPress={add}
          />
        )}
        {hasPage ? (
          <Button
            title={`Open on ${site}`}
            variant="ghost"
            fullWidth
            onPress={() => void Linking.openURL(page.url)}
          />
        ) : null}
      </View>
    </View>
  )
}
