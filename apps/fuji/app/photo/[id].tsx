import { shareMessage } from '@fuji-sync/recipes'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useRef, useState } from 'react'
import { Alert, ScrollView, Share, View } from 'react-native'
import { captureRef } from 'react-native-view-shot'

import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { photoUri, usePhotos } from '@/lib/photos'
import { showToast } from '@/lib/toast'
import { Button } from '@/ui/Button'
import { EmptyState } from '@/ui/EmptyState'
import { ShareCard } from '@/ui/ShareCard'

// One tagged photo as a shareable card: the picture with its recipe under it.
// Share sends the card as an image; "Share recipe" sends the settings as text
// that the app (or a person) can read back.

export default function PhotoScreen(): React.JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const photo = usePhotos((s) => s.photos.find((p) => p.id === id))
  const item = useLibrary((s) => s.items.find((i) => i.id === photo?.recipeId))
  const card = useRef<View>(null)
  const [busy, setBusy] = useState(false)

  if (photo === undefined || item === undefined) {
    return <EmptyState icon="photos" title="Photo not found" body="It may have been removed." />
  }
  const credit = item.origin?.author

  const shareImage = async (): Promise<void> => {
    setBusy(true)
    try {
      const shot = await captureRef(card, { format: 'jpg', quality: 0.92, result: 'tmpfile' })
      // Name the file after the recipe so it lands in Files / AirDrop readably.
      const named = new File(
        Paths.cache,
        `${item.recipe.name.replace(/[^\w -]+/g, '').trim() || 'recipe'}.jpg`,
      )
      if (named.exists) named.delete()
      new File(shot).move(named)
      await Sharing.shareAsync(named.uri, {
        mimeType: 'image/jpeg',
        UTI: 'public.jpeg',
        dialogTitle: item.recipe.name,
      })
    } catch (e) {
      showToast(`Could not share: ${e instanceof Error ? e.message : String(e)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const shareText = (): void => {
    void Share.share({ message: shareMessage(item.recipe, item.origin) })
  }

  const remove = (): void => {
    Alert.alert('Remove this photo?', 'It is removed from Fuji Recipes, not from your Photos.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          usePhotos.getState().remove(photo.id)
          haptic('warn')
          router.back()
        },
      },
    ])
  }

  return (
    <>
      <Stack.Screen options={{ title: item.recipe.name }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-4 p-4 pb-12"
      >
        <View className="overflow-hidden rounded-card" style={{ borderCurve: 'continuous' }}>
          <ShareCard
            ref={card}
            uri={photoUri(photo)}
            aspect={photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1}
            recipe={item.recipe}
            credit={credit}
          />
        </View>
        <Button
          title="Share image"
          size="lg"
          fullWidth
          loading={busy}
          onPress={() => void shareImage()}
        />
        <Button title="Share recipe as text" variant="secondary" fullWidth onPress={shareText} />
        <Button title="Remove photo" variant="ghostDestructive" fullWidth onPress={remove} />
      </ScrollView>
    </>
  )
}
