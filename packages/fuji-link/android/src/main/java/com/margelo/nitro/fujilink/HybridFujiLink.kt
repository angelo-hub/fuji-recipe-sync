package com.margelo.nitro.fujilink

import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.Promise

/** The FujiLink Hybrid Object on Android: a thin adapter from the Nitro spec to BleCentral. */
class HybridFujiLink : HybridFujiLinkSpec(), BleCentral.Listener {
  private val central = BleCentral(
    NitroModules.applicationContext?.applicationContext
      ?: throw IllegalStateException("FujiLink was created before React Native's context was ready"),
    this,
  )

  @Volatile private var stateListener: ((LinkState) -> Unit)? = null
  @Volatile private var lineListener: ((String) -> Unit)? = null

  override val state: LinkState
    get() = central.state

  override val connectedId: String
    get() = central.connectedId

  override fun setListener(onState: (state: LinkState) -> Unit, onLine: (line: String) -> Unit) {
    stateListener = onState
    lineListener = onLine
    // Permissions may have changed since the last emit (the app asks for them in JS).
    central.refresh()
  }

  override fun startScan(onDevice: (device: RemoteDevice) -> Unit) {
    central.startScan(onDevice)
  }

  override fun stopScan() {
    central.stopScan()
  }

  override fun connect(id: String, timeoutMs: Double): Promise<Double> {
    val promise = Promise<Double>()
    central.connect(id, timeoutMs.toLong()) { result ->
      result.fold({ promise.resolve(it.toDouble()) }, { promise.reject(it) })
    }
    return promise
  }

  override fun disconnect() {
    central.disconnect()
  }

  override fun send(line: String): Promise<Unit> {
    val promise = Promise<Unit>()
    central.send(line) { result -> result.fold({ promise.resolve(Unit) }, { promise.reject(it) }) }
    return promise
  }

  override fun onState(state: LinkState) {
    stateListener?.invoke(state)
  }

  override fun onLine(line: String) {
    lineListener?.invoke(line)
  }

  override fun dispose() {
    central.dispose()
    super.dispose()
  }
}
