package com.margelo.nitro.fujilink

import com.margelo.nitro.NitroModules
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise

/** The CameraUsb Hybrid Object on Android: a thin adapter from the Nitro spec to UsbPtp. */
class HybridCameraUsb : HybridCameraUsbSpec() {
  @Volatile private var stateListener: ((CameraState) -> Unit)? = null

  private val usb = UsbPtp(
    NitroModules.applicationContext?.applicationContext
      ?: throw IllegalStateException("CameraUsb was created before React Native's context was ready"),
  ) { stateListener?.invoke(map(it)) }

  override val state: CameraState
    get() = map(usb.state)

  override val model: String
    get() = usb.model

  override fun setListener(onState: (state: CameraState) -> Unit) {
    stateListener = onState
  }

  override fun open(timeoutMs: Double): Promise<String> {
    val promise = Promise<String>()
    usb.open(timeoutMs.toLong()) { result -> result.fold({ promise.resolve(it) }, { promise.reject(it) }) }
    return promise
  }

  override fun close() {
    usb.close()
  }

  override fun transact(op: Double, params: DoubleArray, dataOut: ArrayBuffer?, timeoutMs: Double): Promise<PtpResponse> {
    // Copy the JS-owned buffer now: it is only valid during this call.
    val out = dataOut?.toByteArray()
    val promise = Promise<PtpResponse>()
    usb.transact(op.toInt(), LongArray(params.size) { params[it].toLong() }, out, timeoutMs.toLong()) { result ->
      result.fold(
        { reply ->
          promise.resolve(
            PtpResponse(
              reply.code.toDouble(),
              DoubleArray(reply.params.size) { reply.params[it].toDouble() },
              ArrayBuffer.copy(reply.data),
            ),
          )
        },
        { promise.reject(it) },
      )
    }
    return promise
  }

  override fun dispose() {
    usb.dispose()
    super.dispose()
  }

  private fun map(s: UsbPtp.State): CameraState = when (s) {
    UsbPtp.State.UNSUPPORTED -> CameraState.UNSUPPORTED
    UsbPtp.State.UNAUTHORIZED -> CameraState.UNAUTHORIZED
    UsbPtp.State.NONE -> CameraState.NONE
    UsbPtp.State.OPENING -> CameraState.OPENING
    UsbPtp.State.READY -> CameraState.READY
  }
}
