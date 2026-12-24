import { importRecipeText, type ImportedPage } from '@fuji-sync/recipes'
import * as Clipboard from 'expo-clipboard'
import { Stack, useLocalSearchParams } from 'expo-router'
import React, { useEffect, useEffectEvent, useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'

import { fetchRecipePage } from '@/lib/queries'
import { useThemeColors } from '@/lib/theme'
import { Button } from '@/ui/Button'
import { Card } from '@/ui/Card'
import { RecipePreview } from '@/ui/RecipePreview'

// Import one recipe from a link (any recipe blog; Fuji X Weekly links go through
// its API) or from pasted text. Also the target of fujirecipes://import?url=…
// so a link shared from a browser lands here, and of fujirecipes://import?text=…,
// the link a recipe shared from this app carries.

export default function ImportRecipe(): React.JSX.Element {
  const params = useLocalSearchParams<{ url?: string; text?: string }>()
  const { placeholder } = useThemeColors()
  const handed = params.url ?? params.text
  const [input, setInput] = useState(handed ?? '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ page: ImportedPage; site: string } | null>(null)

  const run = async (value: string): Promise<void> => {
    const text = value.trim()
    if (text === '') return
    setError(null)
    setResult(null)
    if (/^https?:\/\//i.test(text) && !text.includes('\n')) {
      setLoading(true)
      try {
        setResult(await fetchRecipePage(text))
      } catch (e) {
        setError(`Could not read that page: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        setLoading(false)
      }
      return
    }
    const parsed = importRecipeText(text)
    if (parsed.recipe === null) {
      setError('No recipe settings found. Paste lines like "Film Simulation: Classic Chrome".')
      return
    }
    setResult({
      page: { ...parsed, title: parsed.recipe.name, url: '', author: '', images: [] },
      site: 'Pasted text',
    })
  }

  // A link handed over by a deep link is read right away, once per link.
  const runLink = useEffectEvent((url: string) => void run(url))
  useEffect(() => {
    if (handed !== undefined) runLink(handed)
  }, [handed])

  const paste = async (): Promise<void> => {
    const text = await Clipboard.getStringAsync()
    setInput(text)
    void run(text)
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Import recipe' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-6 p-4 pb-12"
      >
        <Card title="Link or text" subtitle="A recipe page's address, or its settings lines">
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={'https://… or\nFilm Simulation: Classic Chrome\nGrain Effect: Weak, Small'}
            placeholderTextColor={placeholder}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            className="min-h-[96px] text-body text-neutral-900 dark:text-neutral-100"
            style={{ textAlignVertical: 'top' }}
          />
          <View className="flex-row gap-2">
            <Button
              title="Read"
              loading={loading}
              disabled={input.trim() === ''}
              onPress={() => void run(input)}
            />
            <Button title="Paste" variant="secondary" onPress={() => void paste()} />
          </View>
          {error !== null ? (
            <Text className="text-footnote text-red-600 dark:text-red-400">{error}</Text>
          ) : null}
        </Card>
        {result !== null ? <RecipePreview page={result.page} site={result.site} /> : null}
      </ScrollView>
    </>
  )
}
