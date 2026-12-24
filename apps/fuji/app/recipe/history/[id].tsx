import { diffRecipes, type RecipeVersion, type VersionAuthor } from '@fuji-sync/recipes'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React from 'react'
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { showToast } from '@/lib/toast'
import { Card } from '@/ui/Card'
import { EmptyState } from '@/ui/EmptyState'
import { IconTile } from '@/ui/IconTile'
import type { IconName } from '@/ui/Icon'
import type { SystemColor } from '@/lib/theme'

// A recipe's saved versions, newest first, each with what it changed from the
// one before. Tapping a version offers to restore it (saved as a new version,
// so nothing is lost) or to fork it into a new recipe.

const AUTHOR: Record<VersionAuthor, { label: string; icon: IconName; color: SystemColor }> = {
  original: { label: 'Original', icon: 'film', color: 'gray' },
  you: { label: 'Your edit', icon: 'pencil', color: 'blue' },
  assistant: { label: 'Assistant', icon: 'sparkles', color: 'purple' },
  restore: { label: 'Restored', icon: 'undo', color: 'orange' },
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

export default function HistoryScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const item = useLibrary((s) => s.items.find((i) => i.id === id))
  const source = useLibrary((s) =>
    item?.forkedFrom !== undefined ? s.items.find((i) => i.id === item.forkedFrom!.id) : undefined,
  )

  if (item === undefined) {
    return <EmptyState icon="film" title="Recipe not found" body="It may have been deleted." />
  }
  const versions = item.versions ?? []
  const newestFirst = versions.toReversed()
  const currentId = versions[versions.length - 1]?.id

  const restore = (v: RecipeVersion): void => {
    useLibrary.getState().restore(item.id, v.id)
    haptic('success')
    showToast('Version restored', 'success')
  }
  const fork = (v: RecipeVersion): void => {
    const newId = useLibrary.getState().fork(
      item.id,
      { ...v.recipe, name: item.recipe.name },
      {
        note: `Forked from ${item.recipe.name} (${when(v.at)})`,
      },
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
        contentContainerClassName="gap-6 p-4 pb-16"
      >
        {item.forkedFrom !== undefined ? (
          <Card padded={false}>
            <Pressable
              disabled={source === undefined}
              onPress={() =>
                source !== undefined &&
                router.push({ pathname: '/recipe/[id]', params: { id: source.id } })
              }
              className="flex-row items-center gap-3 p-4 active:opacity-70"
            >
              <IconTile name="fork" color="teal" />
              <Text className="flex-1 text-body text-neutral-900 dark:text-neutral-100">
                Forked from {item.forkedFrom.name}
                {source === undefined ? ' (since deleted)' : ''}
              </Text>
            </Pressable>
          </Card>
        ) : null}

        {versions.length === 0 ? (
          <EmptyState
            icon="history"
            title="No versions yet"
            body="Every save, from the editor or the assistant, is kept here so you can go back."
          />
        ) : (
          <Card
            title={`${versions.length} version${versions.length === 1 ? '' : 's'}`}
            padded={false}
          >
            {newestFirst.map((v, i) => {
              const before = newestFirst[i + 1]
              const changes = before !== undefined ? diffRecipes(before.recipe, v.recipe) : []
              const a = AUTHOR[v.author]
              const current = v.id === currentId
              return (
                <Pressable
                  key={v.id}
                  onPress={() => (current ? undefined : choose(v))}
                  className={`flex-row gap-3 px-4 py-3 active:opacity-70 ${
                    i < newestFirst.length - 1
                      ? 'border-b border-neutral-200 dark:border-neutral-800'
                      : ''
                  }`}
                >
                  <IconTile name={a.icon} color={a.color} size={28} />
                  <View className="flex-1 gap-1">
                    <View className="flex-row items-baseline justify-between">
                      <Text className="text-body font-semibold text-neutral-900 dark:text-neutral-100">
                        {a.label}
                        {current ? ' · current' : ''}
                      </Text>
                      <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
                        {when(v.at)}
                      </Text>
                    </View>
                    {v.note !== undefined ? (
                      <Text className="text-subhead text-neutral-600 dark:text-neutral-400">
                        {v.note}
                      </Text>
                    ) : null}
                    {changes.map((c) => (
                      <Text
                        key={c.label}
                        className="text-footnote text-neutral-500 dark:text-neutral-400"
                      >
                        {c.label}: {c.from || '—'} → {c.to || 'not used'}
                      </Text>
                    ))}
                  </View>
                </Pressable>
              )
            })}
          </Card>
        )}
      </ScrollView>
    </>
  )
}
