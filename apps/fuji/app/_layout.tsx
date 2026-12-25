import { QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import React, { useEffect } from 'react'
import { hide as hideSplash } from 'react-native-bootsplash'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import '../global.css'

import { useCamera } from '@/lib/camera'
import { useLink } from '@/lib/link'
import { useUsb } from '@/lib/usb'
import { queryClient } from '@/lib/queries'
import { useThemeColors } from '@/lib/theme'
import { ToastHost } from '@/ui/ToastHost'

// The Stack is styled once at the root so every screen inherits the
// grouped-background look and a large title on the home screen. The Bluetooth
// link starts here, once, so the remembered remote reconnects at launch.
export default function RootLayout(): React.JSX.Element {
  const { dark, canvas, ink, tint } = useThemeColors()
  const start = useLink((s) => s.start)
  useEffect(() => start(), [start])
  // The native launch screen stays up until the first screen has rendered.
  useEffect(() => {
    void hideSplash({ fade: true })
  }, [])
  // A connected camera the app knows (on USB-C or on the remote) becomes the
  // camera recipes are checked against.
  const remoteModel = useLink((s) => s.camera?.model)
  const usbModel = useUsb((s) => (s.state === 'ready' && s.model !== '' ? s.model : undefined))
  const model = usbModel ?? remoteModel
  const detect = useCamera((s) => s.detect)
  useEffect(() => detect(model), [detect, model])
  return (
    // Gesture-handler gestures (the carousels) need this root view above them.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            // The header shares the grouped canvas, as iOS grouped screens do.
            headerStyle: { backgroundColor: canvas },
            headerShadowVisible: false,
            headerTintColor: tint,
            headerTitleStyle: { color: ink },
            contentStyle: { backgroundColor: canvas },
          }}
        >
          <Stack.Screen
            name="index"
            // Home draws its own large title (see app/index.tsx); the title here is
            // what the back button on pushed screens says.
            options={{ title: 'Recipes', headerShown: false }}
          />
          <Stack.Screen
            name="remote"
            options={{ title: 'Connect remote', presentation: 'modal' }}
          />
          <Stack.Screen name="recipe/[id]" options={{ title: 'Recipe' }} />
          <Stack.Screen
            name="recipe/edit/[id]"
            options={{ title: 'Edit recipe', presentation: 'modal' }}
          />
          <Stack.Screen name="recipe/assist/[id]" options={{ title: 'Assistant' }} />
          <Stack.Screen name="recipe/history/[id]" options={{ title: 'History' }} />
          <Stack.Screen name="studio" options={{ title: 'Studio' }} />
          <Stack.Screen name="photo/[id]" options={{ title: 'Photo' }} />
          <Stack.Screen name="slot/[slot]" options={{ title: 'Custom slot' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="camera" options={{ title: 'Your camera' }} />
          <Stack.Screen name="browse/index" options={{ title: 'Browse recipes' }} />
          <Stack.Screen name="browse/[id]" options={{ title: 'Recipe' }} />
          <Stack.Screen name="import" options={{ title: 'Import recipe' }} />
          <Stack.Screen name="usb" options={{ title: 'Camera over USB-C' }} />
          <Stack.Screen name="match" options={{ title: 'Match photos' }} />
        </Stack>
        <ToastHost />
      </QueryClientProvider>
    </GestureHandlerRootView>
  )
}
