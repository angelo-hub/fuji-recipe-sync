import { diffRecipes, type RecipeVersion, type VersionAuthor } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React from 'react'
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useThemeColors, type SystemColor } from '@/lib/theme'
import { showToast } from '@/lib/toast'
import { EmptyState } from '@/ui/EmptyState'
import { FilmSwatch } from '@/ui/FilmSwatch'
import { Icon, type IconName } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'

// A recipe's saved versions as a timeline, newest first, each with what it
// changed from the one before. Tapping an earlier version offers to restore it
// (saved as a new version, so nothing is lost) or to fork it into a new recipe.

const AUTHOR: Record<VersionAuthor, { label: string; icon: IconName; color: SystemColor }> = {
  original: { label: 'Original', icon: 'film', color: 'gray' },
  you: { label: 'Your edit', icon: 'pencil', color: 'blue' },
  assistant: { label: 'Assistant', icon: 'sparkles', color: 'orange' },
  restore: { label: 'Restored', icon: 'undo', color: 'indigo' },
  fork: { label: 'Forked', icon: 'fork', color: 'teal' },
}

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** "Highlight  -1 → +0.5" as a small pill. */
function ChangePill({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <View className="flex-row items-center gap-1 rounded-full bg-fill px-2.5 py-1 dark:bg-fill-dark">
      <Text className="text-caption font-semibold text-neutral-600 dark:text-neutral-300">
        {label}
      </Text>
      <Text className="text-caption text-neutral-500 dark:text-neutral-400">
        {from || '—'} → {to || 'not used'}
      </Text>
    </View>
  )
}

function VersionRow({
  version,
  previous,
  current,
  first,
  last,
  onPress,
}: {
  version: RecipeVersion
  previous: RecipeVersion | undefined
  current: boolean
  first: boolean
  last: boolean
  onPress: () => void
}): React.JSX.Element {
  const a = AUTHOR[version.author]
  const changes = previous !== undefined ? diffRecipes(previous.recipe, version.recipe) : []
  return (
    <View className="flex-row gap-3">
      {/* The rail: a line through every dot, stopping at the ends. */}
      <View className="items-center" style={{ width: 32 }}>
        <View
          className={`w-0.5 flex-none ${first ? 'bg-transparent' : 'bg-neutral-300 dark:bg-neutral-700'}`}
          style={{ height: 14 }}
        />
        <IconTile name={a.icon} color={a.color} size={32} />
        <View
          className={`w-0.5 flex-1 ${last ? 'bg-transparent' : 'bg-neutral-300 dark:bg-neutral-700'}`}
        />
      </View>
      <Pressable
        onPress={current ? undefined : onPress}
        accessibilityRole={current ? undefined : 'button'}
        className={`mb-3 mt-1 flex-1 gap-2 rounded-3xl bg-card p-3.5 shadow-soft active:opacity-80 dark:bg-card-dark ${
          current ? 'border border-accent-300 dark:border-accent-700' : ''
        }`}
      >
        <View className="flex-row items-center gap-2">
          <Text className="flex-1 text-subhead font-semibold text-neutral-900 dark:text-neutral-100">
            {a.label}
          </Text>
          {current ? (
            <View className="rounded-full bg-accent-50 px-2 py-0.5 dark:bg-accent-900">
              <Text className="text-caption font-semibold text-accent-700 dark:text-accent-200">
                Current
              </Text>
            </View>
          ) : null}
          <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
            {when(version.at)}
          </Text>
        </View>
        {version.note !== undefined ? (
          <Text className="text-subhead text-neutral-600 dark:text-neutral-400">
            {version.note}
          </Text>
        ) : null}
        {changes.length > 0 ? (
          <View className="flex-row flex-wrap gap-1.5">
            {changes.map((c) => (
              <ChangePill key={c.label} {...c} />
            ))}
          </View>
        ) : previous === undefined ? (
          <View className="flex-row items-center gap-2">
            <FilmSwatch film={version.recipe.film} size={18} />
            <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
              {version.recipe.film}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  )
}

export default function HistoryScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const { system } = useThemeColors()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const source = useLibrary((s) =>
    item?.forkedFrom !== undefined ? s.items.find((i) => i.id === item.forkedFrom!.id) : undefined,
  )

  if (item === undefined) {
    return <EmptyState icon="film" title="Recipe not found" body="It may have been deleted." />
  }
  const versions = item.versions ?? []
  // Newest first, without Array#toReversed (older Hermes builds lack it).
  const newestFirst = versions.map((_, i) => versions[versions.length - 1 - i]!)
  const currentId = versions[versions.length - 1]?.id

  const restore = (v: RecipeVersion): void => {
    useLibrary.getState().restore(item.id, v.id)
    haptic('success')
    showToast('Version restored', 'success')
  }
  const fork = (v: RecipeVersion): void => {
    const newId = useLibrary
      .getState()
      .fork(
        item.id,
        { ...v.recipe, name: item.recipe.name },
        { note: `Forked from ${item.recipe.name} (${when(v.at)})`, versionId: v.id },
      )
    if (newId === null) {
      showToast('The library is full (32 recipes)', 'error')
      return
    }
    haptic('success')
    router.replace({ pathname: '/recipe/[id]', params: { id: newId } })
  }
  const choose = (v: RecipeVersion): void => {
    const title = `${AUTHOR[v.author].label}, ${when(v.at)}`
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title,
          options: ['Restore this version', 'Fork into a new recipe', 'Cancel'],
          cancelButtonIndex: 2,
        },
        (i) => (i === 0 ? restore(v) : i === 1 ? fork(v) : undefined),
      )
    } else {
      Alert.alert(title, undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Fork', onPress: () => fork(v) },
        { text: 'Restore', onPress: () => restore(v) },
      ])
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: 'History' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 p-4 pb-16"
      >
        {item.forkedFrom !== undefined ? (
          <Pressable
            disabled={source === undefined}
            onPress={() =>
              source !== undefined &&
              router.push({ pathname: '/recipe/[id]', params: { id: source.id } })
            }
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-3xl bg-card p-3 shadow-soft active:opacity-70 dark:bg-card-dark"
          >
            <IconTile name="fork" color="teal" size={32} />
            <View className="flex-1">
              <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                Forked from
              </Text>
              <Text className="text-subhead font-semibold text-neutral-900 dark:text-neutral-100">
                {item.forkedFrom.name}
                {source === undefined ? ' (since deleted)' : ''}
              </Text>
            </View>
            {source !== undefined ? <Icon name="chevron" size={14} color={system('gray')} /> : null}
          </Pressable>
        ) : null}

        {versions.length === 0 ? (
          <EmptyState
            icon="history"
            title="No versions yet"
            body="Every save, from the editor or the assistant, is kept here so you can go back."
          />
        ) : (
          <View>
            <Text className="mb-2 px-1 text-footnote text-neutral-500 dark:text-neutral-400">
              {versions.length === 1 ? '1 version' : `${versions.length} versions`} · tap an earlier
              one to restore or fork it
            </Text>
            {newestFirst.map((v, i) => (
              <VersionRow
                key={v.id}
                version={v}
                previous={newestFirst[i + 1]}
                current={v.id === currentId}
                first={i === 0}
                last={i === newestFirst.length - 1}
                onPress={() => choose(v)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </>
  )
}
