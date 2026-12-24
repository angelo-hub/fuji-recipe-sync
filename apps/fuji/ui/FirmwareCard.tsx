import { FIRMWARE_INSTALL_DOCS, firmwareStatus } from '@fuji-sync/recipes'
import React from 'react'
import { Alert, Linking } from 'react-native'

import { useLatestFirmware } from '@/lib/firmware'
import { useLink } from '@/lib/link'
import { Card } from '@/ui/Card'
import { IconTile } from '@/ui/IconTile'
import { ListRow } from '@/ui/ListRow'

// "Remote firmware" in Settings: the remote's version against the latest GitHub
// release, and the over-the-air update. Shown while a remote is connected.

type RowIcon = 'sync' | 'check' | 'warning'
const ICON_COLOR = { sync: 'indigo', check: 'green', warning: 'orange' } as const

function row(title: string, subtitle?: string, onPress?: () => void, icon: RowIcon = 'sync') {
  return (
    <Card title="Remote firmware" padded={false}>
      <ListRow
        leading={<IconTile name={icon} color={ICON_COLOR[icon]} />}
        title={title}
        subtitle={subtitle}
        onPress={onPress}
        chevron={false}
        last
      />
    </Card>
  )
}

export function FirmwareCard(): React.JSX.Element | null {
  const hello = useLink((s) => s.hello)
  const connected = useLink((s) => s.linkState === 'connected' && s.hello !== null)
  const progress = useLink((s) => s.firmware)
  const update = useLink((s) => s.updateFirmware)
  const latest = useLatestFirmware(connected)

  if (!connected || hello === null) return null

  if (progress !== null) {
    const pct = Math.floor((progress.sent / Math.max(progress.total, 1)) * 100)
    return row(
      progress.step === 'download' ? 'Downloading firmware…' : `Sending firmware… ${pct}%`,
      'Keep the app open and the phone near the remote',
    )
  }
  if (latest.isPending) return row(`Firmware ${hello.fw}`, 'Checking for updates…')
  if (latest.isError)
    return row(`Firmware ${hello.fw}`, 'Could not check for updates. Tap to retry.', () => {
      void latest.refetch()
    })
  if (latest.data === null) return row(`Firmware ${hello.fw}`, 'No firmware releases yet')

  const status = firmwareStatus(hello, latest.data)
  if (status.kind === 'current')
    return row(`Firmware ${hello.fw}`, 'Up to date', undefined, 'check')

  const { release } = status
  if (status.kind === 'usb-only')
    return row(
      `Firmware ${release.version} is out`,
      `${hello.fw} cannot update over Bluetooth. Install ${release.version} over USB once; tap for how.`,
      () => void Linking.openURL(`${FIRMWARE_INSTALL_DOCS}#upgrading`),
      'warning',
    )

  return row(
    `Update to ${release.version}`,
    `The remote has ${hello.fw}. Takes a minute or two.`,
    () =>
      Alert.alert(
        `Update the remote to ${release.version}?`,
        'Keep the app open and the phone near the remote. It restarts when done; your recipes stay on it.',
        [
          { text: 'Release notes', onPress: () => void Linking.openURL(release.pageUrl) },
          { text: 'Cancel', style: 'cancel' },
          { text: 'Update', onPress: () => void update(release) },
        ],
      ),
  )
}
