import { Platform, PermissionsAndroid, type Permission } from 'react-native'

// Bluetooth permission is the one place the platforms differ in the flow, so it
// lives here and the rest of the app treats both the same:
//  - iOS: the system shows its Bluetooth prompt the first time the link starts;
//    nothing to ask for up front.
//  - Android 12+: BLUETOOTH_SCAN and BLUETOOTH_CONNECT are runtime permissions.
//  - Android 11 and older: BLE scanning needs fine location.

function needed(): Permission[] {
  if (Platform.OS !== 'android') return []
  if (Platform.Version >= 31) {
    return [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]
  }
  return [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION]
}

/** Asks for whatever this platform needs; true when the app may use Bluetooth. */
export async function ensureBluetoothPermission(): Promise<boolean> {
  const list = needed()
  if (list.length === 0) return true
  const result = await PermissionsAndroid.requestMultiple(list)
  return list.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED)
}
