import Constants from 'expo-constants'

/** The app version sent to the remote in hello. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0'
