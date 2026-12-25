import {
  LIBRARY_MAX,
  SLOTS,
  cameraName,
  recipeIssues,
  summary,
  type CameraStatus,
} from '@fuji-sync/recipes'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import React from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { LinkState } from 'react-native-fuji-link'

import { useCamera } from '@/lib/camera'
import { haptic } from '@/lib/haptics'
import { useLibrary } from '@/lib/library'
import { useLink, useSyncStatus } from '@/lib/link'
import { useMatchScan } from '@/lib/matchScan'
import { refreshSlots, useSlots } from '@/lib/slots'
import { useUsb } from '@/lib/usb'
import type { SyncStatus } from '@/lib/sync'
import { photoUri, usePhotos } from '@/lib/photos'
import { useThemeColors, type SystemColor } from '@/lib/theme'
import { Button } from '@/ui/Button'
import { StudioCard } from '@/ui/AskCard'
import { Card } from '@/ui/Card'
import { EmptyState } from '@/ui/EmptyState'
import { FilmCanister } from '@/ui/FilmCanister'
import { FilmCard } from '@/ui/FilmCard'
import { FilmCarousel } from '@/ui/FilmCarousel'
import { Icon, type IconName } from '@/ui/Icon'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'
import { ProgressBar } from '@/ui/ProgressBar'
import type { Tone } from '@/ui/StatusDot'

// Home: a large title with your camera, the remote and the camera behind it
// (C1–C3), ways to find recipes, recent tagged photos, and the library with its
// sync state. Everything the app does starts here.

function remoteLine(state: LinkState, name: string | undefined): { tone: Tone; text: string } {
  switch (state) {
    case 'connected':
      return { tone: 'ok', text: `Connected to ${name ?? 'the remote'}` }
    case 'connecting':
      return { tone: 'warn', text: `Connecting to ${name ?? 'the remote'}…` }
    case 'scanning':
      return { tone: 'warn', text: 'Searching for the remote…' }
    case 'off':
      return { tone: 'bad', text: 'Bluetooth is switched off' }
    case 'unauthorized':
      return { tone: 'bad', text: 'Bluetooth access is not allowed for this app' }
    case 'unsupported':
      return { tone: 'bad', text: 'This device has no Bluetooth LE' }
    case 'idle':
      return {
        tone: 'idle',
        text: name !== undefined ? `${name} is out of range or off` : 'Not connected',
      }
  }
}

function cameraLine(camera: CameraStatus | null): { tone: Tone; text: string } {
  switch (camera?.state) {
    case 'ready':
      return { tone: 'ok', text: `${camera.model ?? 'Camera'} connected` }
    case 'opening':
      return { tone: 'warn', text: 'Opening the camera…' }
    case 'wrong-mode':
      return {
        tone: 'bad',
        text: 'Set the camera to Connection Setting › PC Connection Mode › USB RAW CONV./BACKUP RESTORE',
      }
    case 'error':
      return { tone: 'bad', text: camera.error ?? 'The camera stopped answering' }
    default:
      return { tone: 'idle', text: "No camera. Plug the X-M5 into the remote's camera USB port." }
  }
}

const SYNC_TEXT: Record<SyncStatus, string> = {
  synced: 'The remote has this list',
  'local-changes': 'Changes to send to the remote',
  'remote-changes': "The remote's list changed",
  diverged: 'Both lists changed since the last sync',
  never: 'Not synced with this remote yet',
}

const TONE_COLOR: Record<Tone, SystemColor> = {
  ok: 'green',
  warn: 'orange',
  bad: 'red',
  idle: 'gray',
}

function ActionTile({
  icon,
  color,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName
  color: SystemColor
  title: string
  subtitle: string
  onPress: () => void
}): React.JSX.Element {
  return (
    <Pressable
      onPress={() => {
        haptic('select')
        onPress()
      }}
      accessibilityRole="button"
      className="flex-1 gap-3 rounded-card bg-card p-4 shadow-soft active:opacity-80 dark:bg-card-dark"
      style={{ borderCurve: 'continuous' }}
    >
      <IconTile name={icon} color={color} size={38} />
      <View>
        <Text className="text-headline font-semibold text-neutral-900 dark:text-neutral-100">
          {title}
        </Text>
        <Text className="text-footnote text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
    </Pressable>
  )
}

export default function Home(): React.JSX.Element {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { tint } = useThemeColors()
  const linkState = useLink((s) => s.linkState)
  const remote = useLink((s) => s.remote)
  const hello = useLink((s) => s.hello)
  const view = useSlots()
  const { camera, slots, slotsLoading } = view
  const usbState = useUsb((s) => s.state)
  const usbModel = useUsb((s) => s.model)
  const usbConnecting = useUsb((s) => s.connecting)
  const usbError = useUsb((s) => s.error)
  const connectUsb = useUsb((s) => s.connect)
  const error = useLink((s) => s.error)
  const busy = useLink((s) => s.busy)
  const connect = useLink((s) => s.connect)
  const push = useLink((s) => s.push)
  const pull = useLink((s) => s.pull)
  const items = useLibrary((s) => s.items)
  const photos = usePhotos((s) => s.photos)
  const myCamera = useCamera((s) => s.camera)
  const sync = useSyncStatus()
  const scan = useMatchScan()

  const connected = linkState === 'connected'
  const viaUsb = view.source === 'usb'
  // Offer USB-C when nothing else is connected and the phone can be a USB host.
  const offerUsb = !viaUsb && !connected && usbState !== 'unsupported'
  const r = remoteLine(linkState, remote?.name)
  const c = cameraLine(camera)
  const nameOf = (id: string): string => items.find((i) => i.id === id)?.recipe.name ?? ''
  // Only photos whose recipe is still in the library.
  const recent = photos.filter((p) => items.some((i) => i.id === p.recipeId)).slice(0, 12)
  const openRecipe = (id: string): void => router.push({ pathname: '/recipe/[id]', params: { id } })

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-canvas-dark"
      contentContainerStyle={{ paddingTop: insets.top + 12 }}
      contentContainerClassName="gap-6 px-4 pb-12"
    >
      <View className="flex-row items-end justify-between px-1">
        <View className="flex-1">
          <Text className="text-display font-bold tracking-tight text-neutral-950 dark:text-white">
            Recipes
          </Text>
          <Text className="text-subhead text-neutral-500 dark:text-neutral-400">
            {myCamera.name} · {items.length} in your library
          </Text>
        </View>
        <Pressable
          onPress={() => router.push('/settings')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          className="h-10 w-10 items-center justify-center rounded-full bg-card shadow-soft active:opacity-70 dark:bg-card-dark"
        >
          <Icon name="gear" size={20} color={tint} />
        </Pressable>
      </View>

      {items.length > 0 ? (
        <View>
          <Text className="mb-2 px-1 text-caption font-semibold uppercase tracking-caps text-neutral-500 dark:text-neutral-400">
            Your films
          </Text>
          <FilmCarousel
            data={items}
            height={212}
            keyExtractor={(item) => item.id}
            renderItem={(item) => {
              const blocked = recipeIssues(item.recipe, myCamera).some((i) => i.level === 'error')
              const inSlot = slots?.find((sl) => sl.recipe?.name === cameraName(item.recipe.name))
              return (
                <FilmCard
                  recipe={item.recipe}
                  badge={
                    blocked
                      ? { icon: 'warning', text: `Not on ${myCamera.name}` }
                      : inSlot !== undefined
                        ? { icon: 'cameraFill', text: `In C${inSlot.slot}` }
                        : undefined
                  }
                  onPress={() => openRecipe(item.id)}
                />
              )
            }}
          />
        </View>
      ) : null}

      <Card index={0} padded={false}>
        {viaUsb ? (
          <ListRow
            leading={<IconTile name="usb" color="green" />}
            title="Connected over USB-C"
            subtitle={`${usbModel || 'The camera'} is plugged into this phone, no remote needed`}
            detail="Manage"
            onPress={() => router.push('/usb')}
          />
        ) : (
          <ListRow
            leading={
              <IconTile name="remoteFill" color={remote === null ? 'blue' : TONE_COLOR[r.tone]} />
            }
            title={remote === null ? 'Connect your remote' : r.text}
            subtitle={
              remote === null
                ? 'The ESP32 remote writes recipes to your camera'
                : hello !== null
                  ? `Firmware ${hello.fw} · ${hello.library.count} recipes on the remote`
                  : (remote.name ?? undefined)
            }
            detail={remote !== null && linkState === 'idle' ? 'Connect' : undefined}
            onPress={() =>
              remote !== null && linkState === 'idle'
                ? void connect(remote)
                : router.push('/remote')
            }
            last={!connected && !offerUsb}
          />
        )}
        {offerUsb ? (
          <ListRow
            leading={<IconTile name="usb" color="orange" />}
            title="Or plug the camera into this phone"
            subtitle={
              usbConnecting
                ? 'Looking for the camera…'
                : (usbError ?? 'USB-C cable, no remote needed')
            }
            detail={usbConnecting ? undefined : 'Connect'}
            onPress={usbConnecting ? undefined : () => void connectUsb()}
            chevron={false}
            last
          />
        ) : null}
        {view.source !== null ? (
          <ListRow
            leading={<IconTile name="cameraFill" color={TONE_COLOR[c.tone]} />}
            title={c.text}
            subtitle={c.tone === 'ok' ? 'Tap a slot below to write a recipe' : undefined}
            detail={camera?.state === 'ready' ? (slotsLoading ? 'Reading…' : 'Reload') : undefined}
            onPress={camera?.state === 'ready' ? () => void refreshSlots() : undefined}
            chevron={false}
            last={camera?.state !== 'ready'}
          />
        ) : null}
        {view.ready
          ? SLOTS.map((slot, i) => {
              const content = slots?.find((s) => s.slot === slot)
              const title = content?.recipe != null ? cameraName(content.recipe.name) : 'Empty'
              return (
                <ListRow
                  key={slot}
                  leading={
                    content?.recipe != null ? (
                      <FilmCanister film={content.recipe.film} size={36} />
                    ) : (
                      <View className="h-[30px] w-[30px] items-center justify-center rounded-lg bg-fill dark:bg-fill-dark">
                        <Text className="text-label font-bold text-neutral-500">C{slot}</Text>
                      </View>
                    )
                  }
                  title={slotsLoading && slots === null ? 'Reading…' : `C${slot} · ${title}`}
                  subtitle={
                    content?.error ??
                    (content?.recipe != null ? summary(content.recipe) : undefined)
                  }
                  onPress={() => router.push({ pathname: '/slot/[slot]', params: { slot } })}
                  last={i === SLOTS.length - 1}
                />
              )
            })
          : null}
      </Card>
      {error !== null && !connected ? (
        <Text className="-mt-4 px-1 text-footnote text-red-600 dark:text-red-400">{error}</Text>
      ) : null}

      <StudioCard
        recipes={items.length}
        onOpen={(prompt) =>
          router.push(
            prompt === undefined ? '/studio' : { pathname: '/studio', params: { prompt } },
          )
        }
      />

      <View className="flex-row gap-3">
        <ActionTile
          icon="books"
          color="orange"
          title="Browse"
          subtitle="Fuji X Weekly"
          onPress={() => router.push('/browse')}
        />
        <ActionTile
          icon="link"
          color="blue"
          title="Import"
          subtitle="A link or pasted text"
          onPress={() => router.push('/import')}
        />
      </View>

      <Card index={1} padded={false}>
        <ListRow
          leading={<IconTile name="photos" color="indigo" />}
          title="Match photos to recipes"
          subtitle={
            scan.phase === 'scanning'
              ? scan.total > 0
                ? `Reading ${scan.scanned} of ${scan.total} · ${scan.matched.length} found`
                : 'Looking for photos…'
              : scan.phase === 'done' && scan.selected.size > 0
                ? `${scan.selected.size} photos ready to tag`
                : 'Find shots in your library by the settings your camera recorded'
          }
          detail={scan.phase === 'done' && scan.selected.size > 0 ? 'Review' : undefined}
          onPress={() => router.push('/match')}
          last={scan.phase !== 'scanning'}
        />
        {scan.phase === 'scanning' ? (
          <View className="px-4 pb-3.5 pl-[58px]">
            <ProgressBar value={scan.total > 0 ? scan.scanned / scan.total : null} height={4} />
          </View>
        ) : null}
      </Card>

      {recent.length > 0 ? (
        <Card title="Recent photos" index={1} padded={false}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2 p-2"
          >
            {recent.map((p) => (
              <Pressable
                key={p.id}
                onPress={() => router.push({ pathname: '/photo/[id]', params: { id: p.id } })}
                className="active:opacity-80"
              >
                <View className="overflow-hidden rounded-2xl" style={{ borderCurve: 'continuous' }}>
                  <Image
                    source={{ uri: photoUri(p) }}
                    style={{ width: 120, height: 120 }}
                    contentFit="cover"
                  />
                  <View className="absolute bottom-0 left-0 right-0 bg-black/45 px-2 py-1">
                    <Text className="text-label font-semibold text-white" numberOfLines={1}>
                      {nameOf(p.recipeId)}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </Card>
      ) : null}

      <Card
        title={`Library · ${items.length}/${LIBRARY_MAX}`}
        subtitle={sync !== null ? SYNC_TEXT[sync] : undefined}
        index={2}
        padded={false}
        action={
          sync !== null && sync !== 'synced' ? (
            <Button
              title={sync === 'remote-changes' ? 'Get' : 'Send'}
              variant="ghost"
              loading={busy !== null}
              onPress={() => void (sync === 'remote-changes' ? pull() : push())}
            />
          ) : undefined
        }
      >
        {items.length === 0 ? (
          <EmptyState
            icon="film"
            title="No recipes yet"
            body="Browse or import one, or create your own."
            action={{
              title: 'New recipe',
              onPress: () => router.push({ pathname: '/recipe/edit/[id]', params: { id: 'new' } }),
            }}
          />
        ) : (
          <>
            {items.map((item) => {
              const blocked = recipeIssues(item.recipe, myCamera).some((i) => i.level === 'error')
              return (
                <ListRow
                  key={item.id}
                  leading={<FilmCanister film={item.recipe.film} size={36} />}
                  title={item.recipe.name}
                  subtitle={summary(item.recipe)}
                  detail={blocked ? `Not on ${myCamera.name}` : undefined}
                  onPress={() => openRecipe(item.id)}
                />
              )
            })}
            <ListRow
              title="New recipe"
              leading={<IconTile name="plus" color="gray" />}
              onPress={() => router.push({ pathname: '/recipe/edit/[id]', params: { id: 'new' } })}
              chevron={false}
              last
            />
          </>
        )}
      </Card>
    </ScrollView>
  )
}
