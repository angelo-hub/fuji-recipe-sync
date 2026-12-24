import {
  recipeIssues,
  summary,
  type CameraProfile,
  type Fit,
  type Recipe,
} from '@fuji-sync/recipes'
import React from 'react'
import { Text, View } from 'react-native'

import { FilmSwatch } from '@/ui/FilmSwatch'
import { Icon, type IconName } from '@/ui/Icon'

// The top of a recipe page: the film's two-tone look as a banner with the
// recipe's name over it, and a badge saying whether it suits your camera.

/** What the badge says: settings the camera lacks first, then the site's camera label. */
export function fitBadge(
  recipe: Recipe,
  camera: CameraProfile,
  fit: Fit | undefined,
): { icon: IconName; text: string } {
  if (recipeIssues(recipe, camera).some((i) => i.level === 'error'))
    return { icon: 'warning', text: `Not for your ${camera.name}` }
  if (fit === 'newer') return { icon: 'info', text: 'Written for a newer camera' }
  if (fit === 'older') return { icon: 'info', text: 'Written for an older camera' }
  return { icon: 'seal', text: `Fits your ${camera.name}` }
}

type Props = {
  recipe: Recipe
  /** Shown small above the name, e.g. "Fuji X Weekly · Ritchie Roesch". */
  eyebrow?: string
  badge?: { icon: IconName; text: string }
}

export function RecipeHero({ recipe, eyebrow, badge }: Props): React.JSX.Element {
  return (
    <FilmSwatch film={recipe.film} size={196} radius={28} wide>
      <View className="flex-1 justify-between p-4">
        <View className="flex-row">
          {badge !== undefined ? (
            <View className="flex-row items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1">
              <Icon name={badge.icon} size={13} color="#ffffff" weight="semibold" />
              <Text className="text-label font-semibold text-white">{badge.text}</Text>
            </View>
          ) : null}
        </View>
        <View className="gap-0.5 rounded-2xl bg-black/30 px-3.5 py-3">
          <Text className="text-label font-semibold uppercase tracking-caps text-white/80">
            {eyebrow ?? recipe.film}
          </Text>
          <Text className="text-title1 font-bold text-white" numberOfLines={2}>
            {recipe.name}
          </Text>
          <Text className="text-footnote text-white/85" numberOfLines={1}>
            {eyebrow === undefined
              ? summary(recipe).split(' · ').slice(1).join(' · ')
              : summary(recipe)}
          </Text>
        </View>
      </View>
    </FilmSwatch>
  )
}
