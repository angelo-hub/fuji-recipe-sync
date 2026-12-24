import { summary, type Recipe } from '@fuji-sync/recipes'
import React from 'react'
import { Pressable, Text, View } from 'react-native'

import { haptic } from '@/lib/haptics'
import { FilmCanister } from '@/ui/FilmCanister'
import { FilmGradient } from '@/ui/FilmGradient'
import { Icon, type IconName } from '@/ui/Icon'

// A recipe as a card: the film's gradient, its cartridge tilted on the right,
// and the name and key settings on the left. Used by the home carousel.

type Props = {
  recipe: Recipe
  /** A small pill on top, e.g. "Not on X100V" or "C1". */
  badge?: { icon?: IconName; text: string }
  onPress?: () => void
}

export function FilmCard({ recipe, badge, onPress }: Props): React.JSX.Element {
  // The film already shows as the eyebrow; the summary carries the rest.
  const rest = summary(recipe).split(' · ').slice(1).join(' · ')
  return (
    <Pressable
      onPress={() => {
        haptic('select')
        onPress?.()
      }}
      accessibilityRole="button"
      accessibilityLabel={`${recipe.name}, ${summary(recipe)}`}
      className="flex-1 overflow-hidden rounded-[28px] shadow-soft active:opacity-90"
      style={{ borderCurve: 'continuous' }}
    >
      <FilmGradient film={recipe.film} />
      <View className="absolute -right-3 bottom-3 top-3 justify-center" pointerEvents="none">
        <View style={{ transform: [{ rotate: '-10deg' }] }}>
          <FilmCanister film={recipe.film} size={150} label={recipe.film} />
        </View>
      </View>
      <View className="flex-1 justify-between p-4 pr-32">
        <View className="flex-row">
          {badge !== undefined ? (
            <View className="flex-row items-center gap-1 rounded-full bg-black/35 px-2.5 py-1">
              {badge.icon !== undefined ? (
                <Icon name={badge.icon} size={12} color="#ffffff" />
              ) : null}
              <Text className="text-label font-semibold text-white">{badge.text}</Text>
            </View>
          ) : null}
        </View>
        <View className="gap-0.5">
          <Text className="text-label font-semibold uppercase tracking-caps text-white/80">
            {recipe.film}
          </Text>
          <Text className="text-title2 font-bold text-white" numberOfLines={2}>
            {recipe.name}
          </Text>
          <Text className="text-footnote text-white/85" numberOfLines={2}>
            {rest}
          </Text>
        </View>
      </View>
    </Pressable>
  )
}
