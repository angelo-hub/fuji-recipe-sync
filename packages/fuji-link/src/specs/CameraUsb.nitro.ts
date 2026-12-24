import type { HybridObject } from 'react-native-nitro-modules'

// A direct USB link from the phone to the camera, with no ESP32 remote in between.
// The camera speaks PTP (ISO 15740) over USB. The native side owns only what is
// system-level: finding the camera, the USB permission or authorization prompt,
// and the PTP session. JavaScript sends whole PTP transactions (operation code,
// parameters, optional data out) and gets the response code, the response
// parameters and any data the camera sent back. All Fujifilm-specific logic
// (property codes, slot reads/writes) stays in shared TypeScript.
//
// Same behaviour on both platforms:
//  - iOS: ImageCaptureCore (ICDeviceBrowser + ICCameraDevice.requestSendPTPCommand).
//    The system opens and owns the PTP session.
//  - Android: android.hardware.usb host API with raw bulk transfers. The module
//    opens the PTP session itself.
//
// The camera has to be in Connection Setting > USB RAW CONV./BACKUP RESTORE.

/**
 * - unsupported: this device cannot be a USB host (Android without USB host
 *   support)
 * - unauthorized: the user declined access (Android: the USB device prompt;
 *   iOS: the camera control prompt)
 * - none: no camera connected
 * - opening: camera found, session being opened
 * - ready: session open, transact() can be called
 */
export type CameraState = 'unsupported' | 'unauthorized' | 'none' | 'opening' | 'ready'

/** The result of one PTP transaction. */
export interface PtpResponse {
  /** PTP response code, 0x2001 = OK. */
  code: number
  /** Response parameters (up to 5). */
  params: number[]
  /** Data phase sent by the camera, without the PTP container header. Empty if none. */
  data: ArrayBuffer
}

export interface CameraUsb extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly state: CameraState
  /** The camera's model name once ready, empty otherwise. */
  readonly model: string

  /** Registers the state listener; replaces any earlier one. */
  setListener(onState: (state: CameraState) => void): void

  /**
   * Finds a connected PTP camera, asks for access if needed and opens a PTP
   * session. Resolves with the camera's model name.
   */
  open(timeoutMs: number): Promise<string>
  close(): void

  /**
   * Runs one PTP transaction: the command, then `dataOut` as the data phase if
   * given, then reads the camera's data phase (if any) and response.
   * Transaction ids are assigned natively.
   */
  transact(
    op: number,
    params: number[],
    dataOut: ArrayBuffer | undefined,
    timeoutMs: number,
  ): Promise<PtpResponse>
}
