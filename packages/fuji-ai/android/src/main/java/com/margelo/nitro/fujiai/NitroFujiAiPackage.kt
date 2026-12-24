package com.margelo.nitro.fujiai

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider

// No React Native modules of its own: this package exists so autolinking loads
// the C++ library, which registers the FujiAi Hybrid Object with Nitro.
class NitroFujiAiPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider { HashMap() }

  companion object {
    init {
      NitroFujiAiOnLoad.initializeNative()
    }
  }
}
