import { fitOf, SOURCES, type Fit, type RecipePost } from '@fuji-sync/recipes'
import { Stack, useRouter } from 'expo-router'
import React, { useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from 'react-native'

import { useCamera } from '@/lib/camera'
import { useLibrary } from '@/lib/library'
import { FXW_SITE, useRecipePosts } from '@/lib/queries'
import { useThemeColors, type SystemColor } from '@/lib/theme'
import { Button } from '@/ui/Button'
import { Chip } from '@/ui/Chip'
import { EmptyState } from '@/ui/EmptyState'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'

// Browse recipe posts from Fuji X Weekly, newest first, with search and a few
// quick filters. Tapping a post reads its settings; nothing is added until the
// user says so on the next screen.

const FILTERS = [
  'All',
  'X-Trans V',
  'X-Trans IV',
  'Classic Chrome',
  'Classic Neg',
  'Reala Ace',
  'Acros',
] as const

// Tile colour and trailing note by how a post's camera suits yours.
const FIT_LOOK: Record<Fit, { color: SystemColor; note?: string }> = {
  fits: { color: 'green' },
  older: { color: 'teal', note: 'Older camera' },
  newer: { color: 'orange', note: 'Newer camera' },
  unknown: { color: 'gray' },
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short' })
}

export default function Browse(): React.JSX.Element {
  const router = useRouter()
  const { tint } = useThemeColors()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  const query = [filter === 'All' ? '' : filter, search].join(' ').trim()
  const posts = useRecipePosts(query)
  const camera = useCamera((s) => s.camera)
  const imported = useLibrary((s) => s.items)
  const importedUrls = useMemo(() => new Set(imported.map((i) => i.origin?.url)), [imported])

  const items: RecipePost[] = useMemo(() => {
    const seen = new Set<string>()
    return (posts.data?.pages ?? [])
      .flatMap((p) => p.posts)
      .filter((p) => !seen.has(p.id) && seen.add(p.id))
  }, [posts.data])

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Browse recipes',
          headerSearchBarOptions: {
            placeholder: 'Search, e.g. Portra or Kodachrome',
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setSearch(''),
            hideWhenScrolling: false,
          },
        }}
      />
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="pb-12"
        refreshControl={
          <RefreshControl
            refreshing={posts.isRefetching}
            onRefresh={() => void posts.refetch()}
            tintColor={tint}
          />
        }
        ListHeaderComponent={
          <View className="gap-3 px-4 pb-3 pt-2">
            <FlatList
              horizontal
              data={FILTERS}
              keyExtractor={(f) => f}
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2"
              renderItem={({ item }) => (
                <Chip label={item} selected={filter === item} onPress={() => setFilter(item)} />
              )}
            />
            <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
              From {SOURCES.map((s) => s.name).join(', ')}. Green recipes suit your {camera.name}.
              Recipes belong to their authors; each one you add keeps a link to its page.
            </Text>
          </View>
        }
        renderItem={({ item, index }) => (
          <View
            className="mx-4 overflow-hidden bg-card dark:bg-card-dark"
            style={{
              borderTopLeftRadius: index === 0 ? 24 : 0,
              borderTopRightRadius: index === 0 ? 24 : 0,
              borderBottomLeftRadius: index === items.length - 1 ? 24 : 0,
              borderBottomRightRadius: index === items.length - 1 ? 24 : 0,
            }}
          >
            <ListRow
              title={item.name}
              subtitle={[item.camera, formatDate(item.date)].filter(Boolean).join(' · ')}
              leading={
                importedUrls.has(item.url) ? (
                  <IconTile name="seal" color="blue" />
                ) : (
                  <IconTile name="filmFill" color={FIT_LOOK[fitOf(item.camera, camera)].color} />
                )
              }
              detail={
                importedUrls.has(item.url) ? 'Added' : FIT_LOOK[fitOf(item.camera, camera)].note
              }
              onPress={() => router.push({ pathname: '/browse/[id]', params: { id: item.id } })}
              last={index === items.length - 1}
            />
          </View>
        )}
        ListEmptyComponent={
          posts.isPending ? (
            <ActivityIndicator className="mt-12" color={tint} />
          ) : (
            <View className="mx-4 rounded-3xl bg-card dark:bg-card-dark">
              <EmptyState
                icon={posts.isError ? 'warning' : 'film'}
                title={posts.isError ? `Could not reach ${FXW_SITE}` : 'No recipes found'}
                body={
                  posts.isError ? (posts.error as Error).message : 'Try another search or filter.'
                }
                action={
                  posts.isError
                    ? { title: 'Try again', onPress: () => void posts.refetch() }
                    : undefined
                }
              />
            </View>
          )
        }
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (posts.hasNextPage && !posts.isFetchingNextPage) void posts.fetchNextPage()
        }}
        ListFooterComponent={
          posts.isFetchingNextPage ? (
            <ActivityIndicator className="mt-4" color={tint} />
          ) : posts.hasNextPage && items.length > 0 ? (
            <View className="items-center pt-4">
              <Button
                title="Load more"
                variant="ghost"
                onPress={() => void posts.fetchNextPage()}
              />
            </View>
          ) : null
        }
      />
    </>
  )
}
