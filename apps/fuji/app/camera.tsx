import { CAMERAS, type Family } from '@fuji-sync/recipes'
import { useRouter } from 'expo-router'
import React from 'react'
import { ScrollView, Text } from 'react-native'

import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useThemeColors } from '@/lib/theme'
import { Card } from '@/ui/Card'
import { Icon } from '@/ui/Icon'
import { ListRow } from '@/ui/ListRow'

// Pick the camera recipes are checked against: which films it has, whether it
// has Clarity, which recipe generation suits it. Grouped like recipe sites
// group recipes.

const FAMILIES: Family[] = ['X-Trans V', 'X-Trans IV']

export default function CameraPicker(): React.JSX.Element {
  const router = useRouter()
  const { tint } = useThemeColors()
  const current = useCamera((s) => s.camera)
  const detected = useCamera((s) => s.detected)
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4 pb-12"
    >
      {detected ? (
        <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
          Set from the camera on your remote.
        </Text>
      ) : null}
      {FAMILIES.map((family, f) => {
        const list = CAMERAS.filter((c) => c.family === family)
        return (
          <Card
            key={family}
            title={`${family} generation`}
            subtitle={
              family === 'X-Trans IV'
                ? 'No Nostalgic Neg or Reala Ace'
                : 'Every film simulation, Reala Ace included'
            }
            index={f}
            padded={false}
          >
            {list.map((c, i) => (
              <ListRow
                key={c.id}
                title={c.name}
                subtitle={c.note ?? (c.clarity ? undefined : 'No Clarity setting')}
                leading={
                  c.id === current.id ? (
                    <Icon name="check" size={22} color={tint} />
                  ) : (
                    <Icon name="circle" size={22} />
                  )
                }
                chevron={false}
                onPress={() => {
                  haptic('select')
                  useCamera.getState().choose(c.id)
                  router.back()
                }}
                last={i === list.length - 1}
              />
            ))}
          </Card>
        )
      })}
      <Text className="px-1 text-footnote text-neutral-500 dark:text-neutral-400">
        The remote writes the same custom-slot settings to these bodies over USB. It has been built
        against the X-M5; other models are expected to work the same way but haven't been tried.
      </Text>
    </ScrollView>
  )
}
