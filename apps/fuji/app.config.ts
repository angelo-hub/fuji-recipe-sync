import type { ConfigContext, ExpoConfig } from 'expo/config'
import bootsplash from 'react-native-bootsplash/expo'

// The app's Expo config. app.json holds only the version; everything else lives
// here so iOS and Android are configured side by side and stay in step.
//
// Bluetooth is the one system feature the app needs:
//  - iOS: NSBluetoothAlwaysUsageDescription (the prompt text). CoreBluetooth is
//    linked by react-native-fuji-link's podspec.
//  - Android: react-native-fuji-link's manifest declares BLUETOOTH_SCAN /
//    BLUETOOTH_CONNECT (API 31+) and the legacy BLUETOOTH + location permissions
//    (API 30 and older); they merge into the app manifest at build time.
//
// Reading the camera over USB-C (Labs) uses ImageCaptureCore on iOS. It asks for
// camera control with NSCameraUsageDescription (set through expo-image-picker's
// cameraPermission below); without it iOS declines at once, with no prompt.
// The app never uses the phone's own cameras.

const BUNDLE_ID = 'io.github.angelohub.fujirecipes'

// The icon and splash logo come from one drawing, the app's film cartridge:
// scripts/brand-assets.mjs writes assets/brand/ (run `pnpm brand` after changing it).
const BRAND = './assets/brand'
/** Warm near-black behind the cartridge, on the icon and the launch screen. */
const BRAND_BACKGROUND = '#15110e'

export default ({ config }: ConfigContext): ExpoConfig => {
  const version = process.env.APP_VERSION ?? config.version ?? '0.0.0'
  return {
    ...config,
    name: 'FujiRecipes',
    slug: 'fuji-recipes',
    version,
    scheme: 'fujirecipes',
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    // react-native-bootsplash's plugin needs the platforms spelled out.
    platforms: ['ios', 'android'],
    icon: `${BRAND}/icon.png`,
    ios: {
      // iOS 18+ dark and tinted home screen icons.
      icon: {
        light: `${BRAND}/icon.png`,
        dark: `${BRAND}/icon-dark.png`,
        tinted: `${BRAND}/icon-tinted.png`,
      },
      bundleIdentifier: BUNDLE_ID,
      buildNumber: process.env.APP_BUILD_NUMBER ?? '1',
      supportsTablet: true,
      infoPlist: {
        CFBundleDisplayName: 'Fuji Recipes',
        NSBluetoothAlwaysUsageDescription:
          'Fuji Recipes connects to your ESP32 recipe remote over Bluetooth to sync recipes and write them to your camera.',
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      package: BUNDLE_ID,
      versionCode: Number(process.env.APP_BUILD_NUMBER ?? 1),
      adaptiveIcon: {
        foregroundImage: `${BRAND}/adaptive-foreground.png`,
        monochromeImage: `${BRAND}/adaptive-monochrome.png`,
        backgroundColor: BRAND_BACKGROUND,
      },
    },
    plugins: [
      [
        'expo-build-properties',
        {
          // The iOS 27 SDK stops an app at launch unless it adopts the UIScene life cycle.
          ios: { enableSceneSupport: true },
          // Bluetooth LE needs API 24+; Gemini Nano (ML Kit Prompt API) needs 26+.
          android: { minSdkVersion: 26 },
        },
      ],
      'expo-router',
      [
        'expo-image-picker',
        {
          // The system photo picker needs no library access; this text is shown
          // only if a later feature asks for it.
          photosPermission:
            'Fuji Recipes reads the camera settings recorded in your photos to find the ones shot with your recipes, and lets you tag photos with them.',
          // NSCameraUsageDescription: USB-C camera control (see the top). false
          // would delete the key, and iOS then declines camera control silently.
          cameraPermission:
            'Fuji Recipes reads the recipe slots of a Fujifilm camera you connect with a USB-C cable.',
          microphonePermission: false,
        },
      ],
      [
        'expo-media-library',
        {
          // Read-only: Match photos reads the settings in recent photos; nothing is saved.
          photosPermission:
            'Fuji Recipes reads the camera settings recorded in your photos to find the ones shot with your recipes, and lets you tag photos with them.',
          savePhotosPermission: false,
          isAccessMediaLocationEnabled: false,
          granularPermissions: ['photo'],
        },
      ],
      ['./plugins/with-development-team', { appleTeamId: 'H69V293M7J' }],
      // The launch screen, on both platforms. It replaces Expo's default
      // SplashScreen storyboard / splashscreen_logo, and expo-splash-screen must
      // stay uninstalled. JS hides it once the first screen is up (app/_layout.tsx).
      bootsplash({
        logo: `${BRAND}/logo.svg`,
        logoWidth: 72,
        background: BRAND_BACKGROUND,
        assetsOutput: `${BRAND}/bootsplash`,
      }),
    ],
    experiments: {
      typedRoutes: true,
    },
  }
}
