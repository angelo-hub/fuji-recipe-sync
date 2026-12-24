package com.margelo.nitro.fujilink

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider

// No React Native modules of its own: this package exists so autolinking loads
// the C++ library, which registers the FujiLink Hybrid Object with Nitro.
class NitroFujiLinkPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider { HashMap() }

  companion object {
    init {
      NitroFujiLinkOnLoad.initializeNative()
    }
  }
}
