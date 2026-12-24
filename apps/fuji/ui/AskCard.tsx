import React from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'

import { STARTERS, STUDIO_STARTERS } from '@/lib/assistant'
import { haptic } from '@/lib/haptics'
import { useThemeColors } from '@/lib/theme'
import { AssistantAvatar } from '@/ui/Assistant'
import { Card } from '@/ui/Card'
import { Icon, type IconName } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'
import type { SystemColor } from '@/lib/theme'

// "Make it yours" on the recipe screen: a way into the assistant that looks like
// the message box it opens, quick picks that open it and send straight away,
// and the two other ways to change a recipe without losing it, fork and history.

function Tile({
  icon,
  color,
  title,
  detail,
  onPress,
}: {
  icon: IconName
  color: SystemColor
  title: string
  detail: string
  onPress: () => void
}): React.JSX.Element {
  return (
    <Pressable
      onPress={() => {
        haptic('tap')
        onPress()
      }}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}`}
      className="flex-1 flex-row items-center gap-3 rounded-2xl bg-fill p-3 active:opacity-70 dark:bg-fill-dark"
    >
      <IconTile name={icon} color={color} size={32} />
      <View className="flex-1">
        <Text className="text-subhead font-semibold text-neutral-900 dark:text-neutral-100">
          {title}
        </Text>
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
          {detail}
        </Text>
      </View>
    </Pressable>
  )
}

export function AskCard({
  onAsk,
  onFork,
  onHistory,
  versions,
  index,
}: {
  /** Opens the assistant, with a request to send when given. */
  onAsk: (prompt?: string) => void
  onFork: () => void
  onHistory: () => void
  versions: number
  index?: number
}): React.JSX.Element {
  const { system } = useThemeColors()
  return (
    <Card title="Make it yours" index={index} padded={false}>
      <View className="gap-3 p-4 pb-3">
        <View className="flex-row items-center gap-3">
          <AssistantAvatar size={36} />
          <View className="flex-1">
            <Text className="text-headline text-neutral-900 dark:text-neutral-100">
              Ask the assistant
            </Text>
            <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
              Describe a look, it suggests the settings. Runs on this phone.
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            haptic('tap')
            onAsk()
          }}
          accessibilityRole="button"
          accessibilityLabel="Ask the assistant"
          className="flex-row items-center rounded-full bg-fill py-1.5 pl-4 pr-1.5 active:opacity-70 dark:bg-fill-dark"
        >
          <Text className="flex-1 text-body text-neutral-400 dark:text-neutral-500">
            Describe a look…
          </Text>
          <View className="h-[30px] w-[30px] items-center justify-center rounded-full bg-accent-600 dark:bg-accent-500">
            <Icon name="send" size={15} color="white" weight="bold" />
          </View>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 px-4 pb-4"
      >
        {STARTERS.map((s) => (
          <Pressable
            key={s}
            onPress={() => {
              haptic('toggle')
              onAsk(s)
            }}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 rounded-full border border-accent-200 px-3 py-1.5 active:opacity-70 dark:border-accent-800"
          >
            <Icon name="sparkles" size={12} color={system('orange')} />
            <Text className="text-footnote font-medium text-accent-700 dark:text-accent-300">
              {s}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <View className="flex-row gap-3 border-t border-neutral-200 p-3 dark:border-neutral-800">
        <Tile icon="fork" color="teal" title="Fork" detail="Make a copy" onPress={onFork} />
        <Tile
          icon="history"
          color="orange"
          title="History"
          detail={
            versions === 0 ? 'No edits yet' : versions === 1 ? '1 version' : `${versions} versions`
          }
          onPress={onHistory}
        />
      </View>
    </Card>
  )
}

/**
 * The studio's way in on the home screen: write a new recipe from a description.
 * Looks like the message box it opens; the ideas open it and send straight away.
 */
export function StudioCard({
  onOpen,
  recipes,
}: {
  /** Opens the studio, with a request to send when given. */
  onOpen: (prompt?: string) => void
  recipes: number
}): React.JSX.Element {
  const { system } = useThemeColors()
  return (
    <Card padded={false}>
      <View className="gap-3 p-4 pb-3">
        <View className="flex-row items-center gap-3">
          <AssistantAvatar size={40} />
          <View className="flex-1">
            <Text className="text-headline text-neutral-900 dark:text-neutral-100">
              Write a new recipe
            </Text>
            <Text className="text-footnote text-neutral-500 dark:text-neutral-400">
              Describe a look; the assistant builds on your {recipes} recipes. On this phone.
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => {
            haptic('tap')
            onOpen()
          }}
          accessibilityRole="button"
          accessibilityLabel="Write a new recipe"
          className="flex-row items-center rounded-full bg-fill py-1.5 pl-4 pr-1.5 active:opacity-70 dark:bg-fill-dark"
        >
          <Text className="flex-1 text-body text-neutral-400 dark:text-neutral-500">
            A mood, a place, a film stock…
          </Text>
          <View className="h-[30px] w-[30px] items-center justify-center rounded-full bg-accent-600 dark:bg-accent-500">
            <Icon name="send" size={15} color="white" weight="bold" />
          </View>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 px-4 pb-4"
      >
        {STUDIO_STARTERS.map((s) => (
          <Pressable
            key={s}
            onPress={() => {
              haptic('toggle')
              onOpen(s)
            }}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 rounded-full border border-accent-200 px-3 py-1.5 active:opacity-70 dark:border-accent-800"
          >
            <Icon name="sparkles" size={12} color={system('orange')} />
            <Text className="text-footnote font-medium text-accent-700 dark:text-accent-300">
              {s}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </Card>
  )
}
