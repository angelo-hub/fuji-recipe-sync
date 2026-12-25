import type { Icon as PhosphorIcon, IconWeight } from 'phosphor-react-native'
// One file per glyph: the package index pulls in every icon (and every weight).
import { ApertureIcon } from 'phosphor-react-native/src/icons/Aperture'
import { ArrowRightIcon } from 'phosphor-react-native/src/icons/ArrowRight'
import { ArrowUpIcon } from 'phosphor-react-native/src/icons/ArrowUp'
import { ArrowCounterClockwiseIcon } from 'phosphor-react-native/src/icons/ArrowCounterClockwise'
import { ArrowsClockwiseIcon } from 'phosphor-react-native/src/icons/ArrowsClockwise'
import { BluetoothIcon } from 'phosphor-react-native/src/icons/Bluetooth'
import { BooksIcon } from 'phosphor-react-native/src/icons/Books'
import { BroadcastIcon } from 'phosphor-react-native/src/icons/Broadcast'
import { CameraIcon } from 'phosphor-react-native/src/icons/Camera'
import { CaretDownIcon } from 'phosphor-react-native/src/icons/CaretDown'
import { CaretRightIcon } from 'phosphor-react-native/src/icons/CaretRight'
import { CaretUpIcon } from 'phosphor-react-native/src/icons/CaretUp'
import { CheckCircleIcon } from 'phosphor-react-native/src/icons/CheckCircle'
import { CircleIcon } from 'phosphor-react-native/src/icons/Circle'
import { ClockCounterClockwiseIcon } from 'phosphor-react-native/src/icons/ClockCounterClockwise'
import { CircleHalfIcon } from 'phosphor-react-native/src/icons/CircleHalf'
import { ClipboardTextIcon } from 'phosphor-react-native/src/icons/ClipboardText'
import { CompassIcon } from 'phosphor-react-native/src/icons/Compass'
import { CpuIcon } from 'phosphor-react-native/src/icons/Cpu'
import { DotsNineIcon } from 'phosphor-react-native/src/icons/DotsNine'
import { DownloadSimpleIcon } from 'phosphor-react-native/src/icons/DownloadSimple'
import { DropIcon } from 'phosphor-react-native/src/icons/Drop'
import { ExportIcon } from 'phosphor-react-native/src/icons/Export'
import { FilmStripIcon } from 'phosphor-react-native/src/icons/FilmStrip'
import { GitForkIcon } from 'phosphor-react-native/src/icons/GitFork'
import { GearSixIcon } from 'phosphor-react-native/src/icons/GearSix'
import { ImageSquareIcon } from 'phosphor-react-native/src/icons/ImageSquare'
import { ImagesIcon } from 'phosphor-react-native/src/icons/Images'
import { InfoIcon } from 'phosphor-react-native/src/icons/Info'
import { LinkSimpleIcon } from 'phosphor-react-native/src/icons/LinkSimple'
import { MagnifyingGlassIcon } from 'phosphor-react-native/src/icons/MagnifyingGlass'
import { PencilSimpleIcon } from 'phosphor-react-native/src/icons/PencilSimple'
import { PlusIcon } from 'phosphor-react-native/src/icons/Plus'
import { PlusMinusIcon } from 'phosphor-react-native/src/icons/PlusMinus'
import { SealCheckIcon } from 'phosphor-react-native/src/icons/SealCheck'
import { SlidersHorizontalIcon } from 'phosphor-react-native/src/icons/SlidersHorizontal'
import { SparkleIcon } from 'phosphor-react-native/src/icons/Sparkle'
import { TagIcon } from 'phosphor-react-native/src/icons/Tag'
import { ThermometerIcon } from 'phosphor-react-native/src/icons/Thermometer'
import { TrashIcon } from 'phosphor-react-native/src/icons/Trash'
import { UsbIcon } from 'phosphor-react-native/src/icons/Usb'
import { WarningIcon } from 'phosphor-react-native/src/icons/Warning'
import { XIcon } from 'phosphor-react-native/src/icons/X'
import React from 'react'
import { useColorScheme } from 'nativewind'

import { colors } from '@/lib/theme'

// The app's icon set: Phosphor, drawn with react-native-svg, so iOS and Android
// show the same glyphs. Each name carries its default weight (filled ones read
// as status marks); screens name an icon here rather than importing Phosphor.

const ICONS = {
  gear: { glyph: GearSixIcon },
  info: { glyph: InfoIcon },
  chevron: { glyph: CaretRightIcon, weight: 'bold' },
  plus: { glyph: PlusIcon, weight: 'bold' },
  up: { glyph: CaretUpIcon, weight: 'bold' },
  down: { glyph: CaretDownIcon, weight: 'bold' },
  trash: { glyph: TrashIcon },
  import: { glyph: DownloadSimpleIcon },
  export: { glyph: ExportIcon },
  camera: { glyph: CameraIcon },
  film: { glyph: FilmStripIcon },
  remote: { glyph: BroadcastIcon },
  bluetooth: { glyph: BluetoothIcon },
  usb: { glyph: UsbIcon, weight: 'bold' },
  sync: { glyph: ArrowsClockwiseIcon },
  undo: { glyph: ArrowCounterClockwiseIcon },
  check: { glyph: CheckCircleIcon, weight: 'fill' },
  circle: { glyph: CircleIcon },
  warning: { glyph: WarningIcon, weight: 'fill' },
  sparkles: { glyph: SparkleIcon, weight: 'fill' },
  search: { glyph: MagnifyingGlassIcon },
  link: { glyph: LinkSimpleIcon, weight: 'bold' },
  paste: { glyph: ClipboardTextIcon },
  photos: { glyph: ImagesIcon },
  photoAdd: { glyph: ImageSquareIcon, weight: 'fill' },
  share: { glyph: ExportIcon },
  pencil: { glyph: PencilSimpleIcon },
  grain: { glyph: DotsNineIcon, weight: 'bold' },
  wb: { glyph: ThermometerIcon, weight: 'fill' },
  dr: { glyph: CircleHalfIcon, weight: 'fill' },
  tone: { glyph: SlidersHorizontalIcon, weight: 'bold' },
  chrome: { glyph: DropIcon, weight: 'fill' },
  iso: { glyph: ApertureIcon, weight: 'fill' },
  ev: { glyph: PlusMinusIcon, weight: 'bold' },
  books: { glyph: BooksIcon, weight: 'fill' },
  cameraFill: { glyph: CameraIcon, weight: 'fill' },
  remoteFill: { glyph: CpuIcon, weight: 'fill' },
  seal: { glyph: SealCheckIcon, weight: 'fill' },
  close: { glyph: XIcon, weight: 'bold' },
  safari: { glyph: CompassIcon, weight: 'fill' },
  tag: { glyph: TagIcon, weight: 'fill' },
  filmFill: { glyph: FilmStripIcon, weight: 'fill' },
  history: { glyph: ClockCounterClockwiseIcon, weight: 'bold' },
  fork: { glyph: GitForkIcon, weight: 'bold' },
  send: { glyph: ArrowUpIcon, weight: 'bold' },
  arrowRight: { glyph: ArrowRightIcon, weight: 'bold' },
} satisfies Record<string, { glyph: PhosphorIcon; weight?: IconWeight }>

export type IconName = keyof typeof ICONS
export type { IconWeight }

type Props = {
  name: IconName
  size?: number
  /** Explicit colour; defaults to a neutral that reads on both schemes. */
  color?: string
  /** Overrides the icon's default weight. */
  weight?: IconWeight
}

export function Icon({ name, size = 20, color, weight }: Props): React.JSX.Element {
  const { colorScheme } = useColorScheme()
  const tint = color ?? (colorScheme === 'dark' ? colors.iconMuted.dark : colors.iconMuted.light)
  const icon: { glyph: PhosphorIcon; weight?: IconWeight } = ICONS[name]
  const Glyph = icon.glyph
  return <Glyph size={size} color={tint} weight={weight ?? icon.weight ?? 'regular'} />
}

/** The accent tint for an interactive icon (header buttons, links). */
export function useIconTint(): string {
  const { colorScheme } = useColorScheme()
  return colorScheme === 'dark' ? colors.accent[400] : colors.accent[600]
}
