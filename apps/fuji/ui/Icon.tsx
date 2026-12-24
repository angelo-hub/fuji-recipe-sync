import { MaterialIcons } from '@expo/vector-icons'
import { SymbolView, type SymbolWeight } from 'expo-symbols'
import React from 'react'
import { Platform } from 'react-native'
import { useColorScheme } from 'nativewind'

import { colors } from '@/lib/theme'

// The app's icon set: SF Symbols on iOS, Material Icons on Android, behind one
// name so screens never spell a platform symbol. Add a name here, not inline.

const ICONS = {
  gear: { sf: 'gearshape', material: 'settings' },
  info: { sf: 'info.circle', material: 'info-outline' },
  chevron: { sf: 'chevron.right', material: 'chevron-right' },
  plus: { sf: 'plus', material: 'add' },
  up: { sf: 'chevron.up', material: 'keyboard-arrow-up' },
  down: { sf: 'chevron.down', material: 'keyboard-arrow-down' },
  trash: { sf: 'trash', material: 'delete-outline' },
  import: { sf: 'square.and.arrow.down', material: 'file-download' },
  export: { sf: 'square.and.arrow.up', material: 'ios-share' },
  camera: { sf: 'camera', material: 'photo-camera' },
  film: { sf: 'film', material: 'movie-filter' },
  remote: { sf: 'antenna.radiowaves.left.and.right', material: 'settings-remote' },
  bluetooth: { sf: 'dot.radiowaves.left.and.right', material: 'bluetooth' },
  sync: { sf: 'arrow.triangle.2.circlepath', material: 'sync' },
  undo: { sf: 'arrow.uturn.backward', material: 'undo' },
  check: { sf: 'checkmark.circle.fill', material: 'check-circle' },
  circle: { sf: 'circle', material: 'radio-button-unchecked' },
  warning: { sf: 'exclamationmark.triangle.fill', material: 'warning' },
  sparkles: { sf: 'sparkles', material: 'auto-awesome' },
  search: { sf: 'magnifyingglass', material: 'search' },
  link: { sf: 'link', material: 'link' },
  paste: { sf: 'doc.on.clipboard', material: 'content-paste' },
  photos: { sf: 'photo.on.rectangle.angled', material: 'photo-library' },
  photoAdd: { sf: 'photo.badge.plus', material: 'add-photo-alternate' },
  share: { sf: 'square.and.arrow.up', material: 'share' },
  pencil: { sf: 'pencil', material: 'edit' },
  grain: { sf: 'circle.grid.3x3.fill', material: 'grain' },
  wb: { sf: 'thermometer.sun.fill', material: 'wb-sunny' },
  dr: { sf: 'circle.lefthalf.filled', material: 'contrast' },
  tone: { sf: 'slider.horizontal.3', material: 'tune' },
  chrome: { sf: 'drop.fill', material: 'opacity' },
  iso: { sf: 'camera.aperture', material: 'iso' },
  ev: { sf: 'plusminus.circle.fill', material: 'exposure' },
  books: { sf: 'books.vertical.fill', material: 'collections-bookmark' },
  cameraFill: { sf: 'camera.fill', material: 'photo-camera' },
  remoteFill: { sf: 'av.remote.fill', material: 'settings-remote' },
  seal: { sf: 'checkmark.seal.fill', material: 'verified' },
  close: { sf: 'xmark', material: 'close' },
  safari: { sf: 'safari', material: 'public' },
  tag: { sf: 'tag.fill', material: 'local-offer' },
  filmFill: { sf: 'film.fill', material: 'movie' },
} as const

export type IconName = keyof typeof ICONS

type Props = {
  name: IconName
  size?: number
  /** Explicit colour; defaults to a neutral that reads on both schemes. */
  color?: string
  weight?: SymbolWeight
}

export function Icon({ name, size = 20, color, weight = 'medium' }: Props): React.JSX.Element {
  const { colorScheme } = useColorScheme()
  const tint = color ?? (colorScheme === 'dark' ? colors.iconMuted.dark : colors.iconMuted.light)
  const icon = ICONS[name]
  if (Platform.OS === 'ios') {
    return (
      <SymbolView
        name={icon.sf}
        size={size}
        tintColor={tint}
        weight={weight}
        resizeMode="scaleAspectFit"
        fallback={<MaterialIcons name={icon.material} size={size} color={tint} />}
      />
    )
  }
  return <MaterialIcons name={icon.material} size={size} color={tint} />
}

/** The accent tint for an interactive icon (header buttons, links). */
export function useIconTint(): string {
  const { colorScheme } = useColorScheme()
  return colorScheme === 'dark' ? colors.accent[400] : colors.accent[600]
}
