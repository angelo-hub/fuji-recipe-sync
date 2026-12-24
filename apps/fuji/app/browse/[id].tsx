import { Stack, useLocalSearchParams } from 'expo-router'
import React from 'react'
import { ActivityIndicator, ScrollView } from 'react-native'

import { FXW_SITE, useRecipePost } from '@/lib/queries'
import { useThemeColors } from '@/lib/theme'
import { Card } from '@/ui/Card'
import { EmptyState } from '@/ui/EmptyState'
import { RecipePreview } from '@/ui/RecipePreview'

// One post from the browser, read into a recipe for review before adding.
export default function BrowsedRecipe(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { tint } = useThemeColors()
  const post = useRecipePost(id)
  return (
    <>
      <Stack.Screen options={{ title: post.data?.recipe?.name ?? 'Recipe' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerClassName="p-4 pb-12">
        {post.isPending ? (
          <ActivityIndicator className="mt-12" color={tint} />
        ) : post.isError ? (
          <Card>
            <EmptyState
              icon="warning"
              title={`Could not load this recipe from ${FXW_SITE}`}
              body={post.error.message}
              action={{ title: 'Try again', onPress: () => void post.refetch() }}
            />
          </Card>
        ) : (
          <RecipePreview page={post.data} site={FXW_SITE} />
        )}
      </ScrollView>
    </>
  )
}
