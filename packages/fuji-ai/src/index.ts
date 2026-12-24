import { NitroModules } from 'react-native-nitro-modules'

import type { FujiAi } from './specs/FujiAi.nitro'

export type { AiStatus, FujiAi } from './specs/FujiAi.nitro'

let ai: FujiAi | undefined

/** The on-device model. Created on first use; there is one per app. */
export function getFujiAi(): FujiAi {
  if (ai === undefined) ai = NitroModules.createHybridObject<FujiAi>('FujiAi')
  return ai
}
