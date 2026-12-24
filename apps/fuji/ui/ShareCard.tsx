import { describe, describeShooting, type Recipe } from '@fuji-sync/recipes'
import { Image } from 'expo-image'
import React, { forwardRef } from 'react'
import { Text, View } from 'react-native'

import { FilmSwatch } from '@/ui/FilmSwatch'

// The image that gets shared: the photo, then the recipe under it on a dark
// panel, laid out like a recipe card people post. Captured with view-shot, so
// it is drawn the same in light and dark mode.

type Props = {
  uri: string
  aspect: number
  recipe: Recipe
  credit?: string
}

export const ShareCard = forwardRef<View, Props>(function ShareCard(
  { uri, aspect, recipe, credit },
  ref,
) {
  const rows = [...describe(recipe).slice(1), ...describeShooting(recipe)]
  const half = Math.ceil(rows.length / 2)
  const cols = [rows.slice(0, half), rows.slice(half)]
  return (
    <View ref={ref} collapsable={false} style={{ backgroundColor: '#111111' }}>
      <Image source={{ uri }} style={{ width: '100%', aspectRatio: aspect }} contentFit="cover" />
      <View className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <FilmSwatch film={recipe.film} size={36} />
          <View className="flex-1">
            <Text className="text-title3 font-bold text-white" numberOfLines={1}>
              {recipe.name}
            </Text>
            <Text className="text-footnote text-white/60" numberOfLines={1}>
              {recipe.film}
              {credit !== undefined ? ` · ${credit}` : ''}
            </Text>
          </View>
        </View>
        <View className="flex-row gap-4">
          {cols.map((col, c) => (
            <View key={c} className="flex-1 gap-1">
              {col.map((l) => (
                <View key={l.label} className="flex-row justify-between gap-2">
                  <Text className="text-label text-white/55" numberOfLines={1}>
                    {l.label.replace('Color Chrome FX Blue', 'CC FX Blue')}
                  </Text>
                  <Text className="text-label font-semibold text-white" numberOfLines={1}>
                    {l.value}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
        <Text className="text-caption uppercase tracking-caps text-white/35">Fuji Recipes</Text>
      </View>
    </View>
  )
})
