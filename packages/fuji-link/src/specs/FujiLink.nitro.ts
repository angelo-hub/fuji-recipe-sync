import type { HybridObject } from 'react-native-nitro-modules'

// The Bluetooth LE link to the ESP32 remote (docs/protocol.md). The native side
// owns everything system-level: the Bluetooth adapter and its permission state,
// scanning for the remote's service, the GATT connection, MTU negotiation,
// splitting outgoing lines into MTU-sized writes and reassembling notifications
// into lines. JavaScript only sees whole newline-delimited lines.
//
// Same behaviour on both platforms: CoreBluetooth on iOS, android.bluetooth on
// Android. Anything platform-specific stays behind this interface.

/**
 * The adapter and connection state.
 * - unsupported: no Bluetooth LE on this device
 * - unauthorized: the user has not granted Bluetooth access (Android: the runtime
 *   permissions; iOS: the Bluetooth privacy prompt)
 * - off: Bluetooth is switched off
 * - idle: ready, not scanning or connected
 */
export type LinkState =
  | 'unsupported'
  | 'unauthorized'
  | 'off'
  | 'idle'
  | 'scanning'
  | 'connecting'
  | 'connected'

/** A remote found while scanning. */
export interface RemoteDevice {
  /** Platform identifier: a UUID on iOS, the MAC address on Android. Stable per phone. */
  id: string
  name: string
  rssi: number
}

export interface FujiLink extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  readonly state: LinkState
  /** Id of the connected remote, empty when not connected. */
  readonly connectedId: string

  /**
   * Registers the listeners; replaces any earlier ones. onState fires on every
   * state change, onLine for every complete line the remote sends.
   */
  setListener(onState: (state: LinkState) => void, onLine: (line: string) => void): void

  /** Scans for remotes advertising the Fuji Link service until stopScan or connect. */
  startScan(onDevice: (device: RemoteDevice) => void): void
  stopScan(): void

  /**
   * Connects, discovers the service, subscribes to TX and negotiates the MTU.
   * Resolves with the usable payload size per write (MTU - 3).
   */
  connect(id: string, timeoutMs: number): Promise<number>
  disconnect(): void

  /** Sends one line (a newline is appended), split into MTU-sized writes with response. */
  send(line: string): Promise<void>
}
