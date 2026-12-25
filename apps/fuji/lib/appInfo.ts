import Constants from 'expo-constants'

/** The app version sent to the remote in hello. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0'

/** The privacy policy, on the remote's docs site (the App Store listing links it too). */
export const PRIVACY_POLICY_URL = 'https://angelo-hub.github.io/fujifilm-recipe-editor/privacy.html'
