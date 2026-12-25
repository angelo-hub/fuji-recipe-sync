import { FUJI_X_WEEKLY, LIBRARY_MAX, STARTER_RECIPES, parseLibrary } from '@fuji-sync/recipes'
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useRouter } from 'expo-router'
import React from 'react'
import { Alert, Linking, ScrollView, Text } from 'react-native'

import { APP_VERSION, PRIVACY_POLICY_URL } from '@/lib/appInfo'
import { libraryRecipes, useLibrary } from '@/lib/library'
import { useCamera } from '@/lib/camera'
import { useLink } from '@/lib/link'
import { useUsb } from '@/lib/usb'
import { showToast } from '@/lib/toast'
import { Card } from '@/ui/Card'
import { FirmwareCard } from '@/ui/FirmwareCard'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'

// The remote, the library as a file (the same recipes.json the firmware embeds,
// so a list moves between the app, the remote and a text editor), and about.

async function importLibrary(): Promise<void> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  })
  if (picked.canceled || picked.assets[0] === undefined) return
  let json: unknown
  try {
    json = JSON.parse(await new File(picked.assets[0].uri).text())
  } catch {
    showToast('That file is not JSON', 'error')
    return
  }
  const { recipes, skipped } = parseLibrary(json)
  if (recipes.length === 0) {
    showToast(skipped[0] ?? 'No recipes in that file', 'error')
    return
  }
  const extra = recipes.length > LIBRARY_MAX ? ` Only the first ${LIBRARY_MAX} fit.` : ''
  const skippedText = skipped.length > 0 ? `\n\nSkipped:\n${skipped.join('\n')}` : ''
  Alert.alert(
    `Replace the library with ${recipes.length} recipes?`,
    `Your current ${useLibrary.getState().items.length} recipes are replaced.${extra}${skippedText}`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Replace',
        style: 'destructive',
        onPress: () => {
          useLibrary.getState().replace(recipes)
          showToast(`Imported ${Math.min(recipes.length, LIBRARY_MAX)} recipes`, 'success')
        },
      },
    ],
  )
}

async function exportLibrary(): Promise<void> {
  const file = new File(Paths.cache, 'recipes.json')
  if (file.exists) file.delete()
  file.create()
  file.write(`${JSON.stringify({ recipes: libraryRecipes() }, null, 2)}\n`)
  if (!(await Sharing.isAvailableAsync())) {
    showToast('Sharing is not available on this device', 'error')
    return
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Export recipes',
  })
}

export default function Settings(): React.JSX.Element {
  const router = useRouter()
  const camera = useCamera((s) => s.camera)
  const remote = useLink((s) => s.remote)
  const connected = useLink((s) => s.linkState === 'connected' && s.hello !== null)
  const hello = useLink((s) => s.hello)
  const busy = useLink((s) => s.busy)
  const forget = useLink((s) => s.forget)
  const push = useLink((s) => s.push)
  const pull = useLink((s) => s.pull)
  const usbReady = useUsb((s) => s.state === 'ready')
  const usbModel = useUsb((s) => s.model)

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="gap-6 p-4 pb-12"
    >
      <Card title="Camera" padded={false}>
        <ListRow
          title={camera.name}
          subtitle={`${camera.family} · recipes are checked against it`}
          leading={<IconTile name="cameraFill" color="orange" />}
          detail="Change"
          onPress={() => router.push('/camera')}
          last
        />
      </Card>

      <Card title="USB-C" padded={false}>
        <ListRow
          title={usbReady ? `${usbModel || 'Camera'} connected` : 'Camera over USB-C'}
          subtitle="Read and write C1–C3 with a cable, no remote needed"
          leading={<IconTile name="usb" color={usbReady ? 'green' : 'orange'} />}
          onPress={() => router.push('/usb')}
          last
        />
      </Card>

      <Card title="Remote" padded={false}>
        <ListRow
          leading={<IconTile name="remoteFill" color="blue" />}
          title={remote?.name ?? 'No remote'}
          subtitle={
            hello !== null ? `Firmware ${hello.fw}` : remote !== null ? 'Not connected' : undefined
          }
          detail={remote !== null ? undefined : 'Find'}
          onPress={() => router.push('/remote')}
        />
        <ListRow
          leading={<IconTile name="export" color="green" />}
          title="Send library to the remote"
          subtitle="Replaces the list on the remote's screen"
          onPress={connected && busy === null ? () => void push() : undefined}
          chevron={false}
        />
        <ListRow
          leading={<IconTile name="import" color="teal" />}
          title="Copy the remote's library here"
          subtitle="Replaces the list on this phone"
          onPress={
            connected && busy === null
              ? () =>
                  Alert.alert(
                    "Replace this phone's library?",
                    'The recipes stored on the remote replace the ones here.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Replace', style: 'destructive', onPress: () => void pull() },
                    ],
                  )
              : undefined
          }
          chevron={false}
        />
        <ListRow
          leading={<IconTile name="trash" color="red" />}
          title="Forget this remote"
          onPress={
            remote !== null
              ? () =>
                  Alert.alert(`Forget ${remote.name}?`, 'The app stops reconnecting to it.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Forget', style: 'destructive', onPress: forget },
                  ])
              : undefined
          }
          chevron={false}
          last
        />
      </Card>

      <FirmwareCard />

      <Card title="Library file" padded={false}>
        <ListRow
          title="Import recipes.json"
          subtitle="The firmware's format, or a list of recipes"
          onPress={() => void importLibrary()}
          chevron={false}
        />
        <ListRow title="Export recipes.json" onPress={() => void exportLibrary()} chevron={false} />
        <ListRow
          title="Restore the sample recipes"
          onPress={() =>
            Alert.alert(
              'Replace the library with the samples?',
              `The ${STARTER_RECIPES.length} samples the firmware ships with.`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Replace',
                  style: 'destructive',
                  onPress: () => useLibrary.getState().replace(STARTER_RECIPES),
                },
              ],
            )
          }
          chevron={false}
          last
        />
      </Card>

      {/* Where the app's content comes from, and the licence each one asks for. */}
      <Card title="Credits" padded={false}>
        <ListRow
          title={FUJI_X_WEEKLY.name}
          subtitle="Browsed recipes and their example photos belong to their authors. Each recipe keeps a link to its page."
          leading={<IconTile name="filmFill" color="orange" />}
          onPress={() => void Linking.openURL(FUJI_X_WEEKLY.home)}
        />
        <ListRow
          title="Wikipedia"
          subtitle="Assistant lookups quote article summaries, available under CC BY-SA 4.0. Each answer links its article."
          leading={<IconTile name="books" color="gray" />}
          onPress={() => void Linking.openURL('https://creativecommons.org/licenses/by-sa/4.0/')}
        />
        <ListRow
          title="Privacy policy"
          subtitle="The app collects no personal data"
          leading={<IconTile name="seal" color="blue" />}
          onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)}
          last
        />
      </Card>

      <Card title="About">
        <Text className="text-callout text-neutral-700 dark:text-neutral-200">
          Fuji Recipe Sync {APP_VERSION}
        </Text>
        <Text className="text-footnote leading-5 text-neutral-500 dark:text-neutral-400">
          The phone talks to the ESP32 remote over Bluetooth LE; the remote writes to the camera
          over USB. Camera writes follow the protocol notes of the FujiKit project. Writing custom
          slots is not an official Fujifilm feature: the remote saves each slot before changing it,
          so Undo can put it back.
        </Text>
        <Text className="text-footnote leading-5 text-neutral-500 dark:text-neutral-400">
          An independent project, not affiliated with or endorsed by FUJIFILM Corporation. Fujifilm
          and the film simulation names are trademarks of FUJIFILM Corporation.
        </Text>
      </Card>
    </ScrollView>
  )
}
