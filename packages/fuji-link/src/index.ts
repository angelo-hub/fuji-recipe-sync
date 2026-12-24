import { NitroModules } from 'react-native-nitro-modules'

import type { CameraUsb } from './specs/CameraUsb.nitro'
import type { FujiLink } from './specs/FujiLink.nitro'

export type { FujiLink, LinkState, RemoteDevice } from './specs/FujiLink.nitro'
export type { CameraState, CameraUsb, PtpResponse } from './specs/CameraUsb.nitro'

/** GATT identifiers of the remote; the native side uses the same values. */
export const FUJI_LINK_SERVICE = 'f0f1e000-5c1d-4d8e-9a3b-1f2e3d4c5b6a'
export const FUJI_LINK_RX = 'f0f1e001-5c1d-4d8e-9a3b-1f2e3d4c5b6a'
export const FUJI_LINK_TX = 'f0f1e002-5c1d-4d8e-9a3b-1f2e3d4c5b6a'

let link: FujiLink | undefined

/** The Bluetooth link. Created on first use; there is one per app. */
export function getFujiLink(): FujiLink {
  if (link === undefined) link = NitroModules.createHybridObject<FujiLink>('FujiLink')
  return link
}

let cameraUsb: CameraUsb | undefined

/** The direct USB link to the camera (no remote). Created on first use; there is one per app. */
export function getCameraUsb(): CameraUsb {
  if (cameraUsb === undefined) cameraUsb = NitroModules.createHybridObject<CameraUsb>('CameraUsb')
  return cameraUsb
}
