package com.margelo.nitro.fujilink

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.SecureRandom

/**
 * A PTP camera on the phone's USB port, through the Android USB host API with
 * raw bulk transfers. Mirrors ios/PtpCamera.swift: same states, same transaction
 * shape. Unlike iOS, nothing opens the PTP session for us, so open() sends
 * OpenSession itself.
 *
 * Every public call and broadcast is moved onto one HandlerThread. Bulk
 * transfers block that thread, which also serializes transactions.
 */
internal class UsbPtp(private val context: Context, private val listener: (State) -> Unit) {
  enum class State { UNSUPPORTED, UNAUTHORIZED, NONE, OPENING, READY }

  class Reply(val code: Int, val params: LongArray, val data: ByteArray)

  class PtpException(message: String) : Exception(message)

  companion object {
    private const val TAG = "FujiUsb"
    private const val ACTION_PERMISSION = "com.margelo.nitro.fujilink.USB_PERMISSION"
    private const val EXTRA_TOKEN = "com.margelo.nitro.fujilink.TOKEN"
    private const val TYPE_COMMAND = 1
    private const val TYPE_DATA = 2
    private const val TYPE_RESPONSE = 3
    private const val HEADER = 12
    private const val OP_OPEN_SESSION = 0x1002
    private const val OP_CLOSE_SESSION = 0x1003
    private const val RC_OK = 0x2001
    private const val RC_SESSION_ALREADY_OPEN = 0x201E
    /** Largest single bulk transfer that works on every API level. */
    private const val CHUNK = 16 * 1024
    /**
     * Ceiling on one incoming container. Property values are a few hundred
     * bytes; this only stops a misbehaving device from filling app memory.
     */
    private const val MAX_CONTAINER = 4 * 1024 * 1024
    /** OpenSession's own limit when the open() deadline is further away. */
    private const val OPEN_SESSION_MS = 5000L
    private const val NO_CAMERA =
      "No camera found. Connect it with a USB-C cable and set Connection Setting to USB RAW CONV./BACKUP RESTORE."
  }

  private val thread = HandlerThread("fuji-usb").apply { start() }
  private val handler = Handler(thread.looper)
  private val manager = context.getSystemService(Context.USB_SERVICE) as UsbManager?
  private val hostSupported = context.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)

  @Volatile var state: State = if (manager != null && hostSupported) State.NONE else State.UNSUPPORTED
    private set
  @Volatile var model: String = ""
    private set

  private var device: UsbDevice? = null
  private var connection: UsbDeviceConnection? = null
  private var iface: UsbInterface? = null
  private var epIn: UsbEndpoint? = null
  private var epOut: UsbEndpoint? = null
  private var transactionId = 1L

  private var pendingOpen: ((Result<String>) -> Unit)? = null
  private var openTimeout: Runnable? = null
  private var openDeadline = 0L

  // The permission request in flight. Before API 33 the result receiver
  // can't be registered as not-exported, so any app could send ACTION_PERMISSION.
  // A random token that only our PendingIntent carries authenticates the
  // answer and ties it to this request and device.
  private val random = SecureRandom()
  private var permissionToken: Long? = null
  private var permissionDevice: String? = null

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
      val dev = intent.usbDevice() ?: return
      handler.post {
        when (intent.action) {
          UsbManager.ACTION_USB_DEVICE_ATTACHED ->
            if (pendingOpen != null && device == null && permissionToken == null) tryOpen()
          UsbManager.ACTION_USB_DEVICE_DETACHED -> if (dev.deviceName == device?.deviceName) detach()
          ACTION_PERMISSION -> {
            // Only the answer to the request still waiting: not one after its
            // timeout or close(), and not one some other app made up.
            val token = permissionToken
            if (pendingOpen == null || token == null) return@post
            if (intent.getLongExtra(EXTRA_TOKEN, 0L) != token || dev.deviceName != permissionDevice) {
              Log.w(TAG, "ignoring a USB permission result that is not ours")
              return@post
            }
            permissionToken = null
            permissionDevice = null
            // The OS grant decides, not the broadcast's flag.
            if (manager?.hasPermission(dev) == true) {
              tryOpen()
            } else {
              setState(State.UNAUTHORIZED)
              finishOpen(Result.failure(PtpException("USB access to the camera was declined.")))
            }
          }
        }
      }
    }
  }

  init {
    if (state != State.UNSUPPORTED) {
      val system = IntentFilter().apply {
        addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
        addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
      }
      val own = IntentFilter(ACTION_PERMISSION)
      if (Build.VERSION.SDK_INT >= 33) {
        context.registerReceiver(receiver, system, Context.RECEIVER_EXPORTED)
        context.registerReceiver(receiver, own, Context.RECEIVER_NOT_EXPORTED)
      } else {
        @Suppress("UnspecifiedRegisterReceiverFlag")
        context.registerReceiver(receiver, system)
        @Suppress("UnspecifiedRegisterReceiverFlag")
        context.registerReceiver(receiver, own)
      }
    }
  }

  // ------------------------------------------------------------ public API

  fun open(timeoutMs: Long, done: (Result<String>) -> Unit) {
    handler.post {
      if (state == State.UNSUPPORTED) {
        done(Result.failure(PtpException("This phone cannot act as a USB host.")))
        return@post
      }
      if (state == State.READY) {
        done(Result.success(model))
        return@post
      }
      finishOpen(Result.failure(PtpException("Superseded by a newer open()")))
      pendingOpen = done
      openDeadline = SystemClock.uptimeMillis() + timeoutMs
      val timeout = Runnable { finishOpen(Result.failure(PtpException(NO_CAMERA))) }
      openTimeout = timeout
      handler.postDelayed(timeout, timeoutMs)
      tryOpen()
    }
  }

  fun close() {
    handler.post {
      finishOpen(Result.failure(PtpException("Closed")))
      if (state == State.READY) {
        runCatching { transactNow(OP_CLOSE_SESSION, LongArray(0), null, 2000) }
      }
      detach()
    }
  }

  fun transact(op: Int, params: LongArray, dataOut: ByteArray?, timeoutMs: Long, done: (Result<Reply>) -> Unit) {
    handler.post {
      if (state != State.READY) {
        done(Result.failure(PtpException("The camera is not connected.")))
        return@post
      }
      val result = runCatching { transactNow(op, params, dataOut, timeoutMs) }
      // A transfer failure (not a camera refusal, which is a normal reply) can
      // leave a late reply in the pipe. Drop the connection so the next open()
      // starts a fresh session instead of reading someone else's answer.
      if (result.isFailure) {
        Log.w(TAG, "transaction 0x%04X failed; dropping the connection".format(op), result.exceptionOrNull())
        detach()
      }
      done(result)
    }
  }

  fun dispose() {
    close()
    handler.post {
      runCatching { context.unregisterReceiver(receiver) }
      thread.quitSafely()
    }
  }

  // ------------------------------------------------------------ handler thread

  private fun setState(s: State) {
    if (state == s) return
    state = s
    listener(s)
  }

  private fun finishOpen(result: Result<String>) {
    openTimeout?.let { handler.removeCallbacks(it) }
    openTimeout = null
    permissionToken = null
    permissionDevice = null
    val done = pendingOpen ?: return
    pendingOpen = null
    done(result)
  }

  /** Finds a still-image-class device, asks for permission if needed, then opens it. */
  private fun tryOpen() {
    val mgr = manager ?: return
    val dev = mgr.deviceList.values.firstOrNull { ptpInterface(it) != null } ?: return
    if (!mgr.hasPermission(dev)) {
      val token = random.nextLong().takeIf { it != 0L } ?: 1L
      permissionToken = token
      permissionDevice = dev.deviceName
      val intent = Intent(ACTION_PERMISSION).setPackage(context.packageName).putExtra(EXTRA_TOKEN, token)
      // UPDATE_CURRENT so a reused PendingIntent carries this request's token.
      val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      val flags = mutable or PendingIntent.FLAG_UPDATE_CURRENT
      mgr.requestPermission(dev, PendingIntent.getBroadcast(context, 0, intent, flags))
      return
    }
    try {
      // The whole open() shares one deadline, session setup included.
      val left = openDeadline - SystemClock.uptimeMillis()
      if (left <= 0) throw PtpException(NO_CAMERA)
      openDevice(mgr, dev, minOf(left, OPEN_SESSION_MS))
      if (SystemClock.uptimeMillis() > openDeadline) throw PtpException(NO_CAMERA)
      setState(State.READY)
      finishOpen(Result.success(model))
    } catch (e: Exception) {
      Log.w(TAG, "open failed", e)
      detach()
      finishOpen(Result.failure(e))
    }
  }

  private fun ptpInterface(dev: UsbDevice): UsbInterface? =
    (0 until dev.interfaceCount).map { dev.getInterface(it) }.firstOrNull {
      it.interfaceClass == UsbConstants.USB_CLASS_STILL_IMAGE
    }

  private fun openDevice(mgr: UsbManager, dev: UsbDevice, sessionTimeoutMs: Long) {
    setState(State.OPENING)
    val intf = ptpInterface(dev) ?: throw PtpException("Not a PTP camera")
    var inEp: UsbEndpoint? = null
    var outEp: UsbEndpoint? = null
    for (i in 0 until intf.endpointCount) {
      val ep = intf.getEndpoint(i)
      if (ep.type != UsbConstants.USB_ENDPOINT_XFER_BULK) continue
      if (ep.direction == UsbConstants.USB_DIR_IN) inEp = ep else outEp = ep
    }
    if (inEp == null || outEp == null) throw PtpException("The camera has no bulk endpoints")
    val conn = mgr.openDevice(dev) ?: throw PtpException("Could not open the USB device")
    if (!conn.claimInterface(intf, true)) {
      conn.close()
      throw PtpException("Could not claim the camera's USB interface")
    }
    device = dev
    connection = conn
    iface = intf
    epIn = inEp
    epOut = outEp

    // OpenSession uses transaction id 0 and session id 1.
    transactionId = 0
    val reply = transactNow(OP_OPEN_SESSION, longArrayOf(1), null, sessionTimeoutMs)
    if (reply.code != RC_OK && reply.code != RC_SESSION_ALREADY_OPEN) {
      throw PtpException("OpenSession refused: 0x%04X".format(reply.code))
    }
    model = dev.productName?.takeIf { it.isNotBlank() } ?: "Camera"
  }

  private fun detach() {
    connection?.let { conn ->
      iface?.let { conn.releaseInterface(it) }
      conn.close()
    }
    connection = null
    iface = null
    epIn = null
    epOut = null
    device = null
    model = ""
    if (state != State.UNSUPPORTED && state != State.UNAUTHORIZED) setState(State.NONE)
  }

  private fun transactNow(op: Int, params: LongArray, dataOut: ByteArray?, timeoutMs: Long): Reply {
    val conn = connection ?: throw PtpException("The camera is not connected.")
    val out = epOut!!
    val inEp = epIn!!
    val deadline = SystemClock.uptimeMillis() + timeoutMs
    val tid = transactionId
    transactionId = (transactionId + 1) and 0xFFFFFFFFL

    val command = ByteBuffer.allocate(HEADER + 4 * params.size).order(ByteOrder.LITTLE_ENDIAN)
    command.putInt(HEADER + 4 * params.size).putShort(TYPE_COMMAND.toShort()).putShort(op.toShort())
    command.putInt(tid.toInt())
    params.forEach { command.putInt(it.toInt()) }
    Log.d(TAG, "-> op 0x%04X tid %d params %s out %d bytes".format(op, tid, params.joinToString { "0x%X".format(it) }, dataOut?.size ?: -1))
    send(conn, out, command.array(), deadline)

    if (dataOut != null) {
      val data = ByteBuffer.allocate(HEADER + dataOut.size).order(ByteOrder.LITTLE_ENDIAN)
      data.putInt(HEADER + dataOut.size).putShort(TYPE_DATA.toShort()).putShort(op.toShort())
      data.putInt(tid.toInt()).put(dataOut)
      send(conn, out, data.array(), deadline)
    }

    var inData = ByteArray(0)
    while (true) {
      val container = receive(conn, inEp, deadline)
      val b = ByteBuffer.wrap(container).order(ByteOrder.LITTLE_ENDIAN)
      val type = b.getShort(4).toInt() and 0xFFFF
      val replyTid = b.getInt(8).toLong() and 0xFFFFFFFFL
      if (replyTid != tid) {
        Log.w(TAG, "skipping stale container type $type for transaction $replyTid (want $tid)")
        continue
      }
      when (type) {
        TYPE_DATA -> inData = container.copyOfRange(HEADER, container.size)
        TYPE_RESPONSE -> {
          val code = b.getShort(6).toInt() and 0xFFFF
          val n = (container.size - HEADER) / 4
          val rp = LongArray(n) { (b.getInt(HEADER + 4 * it).toLong()) and 0xFFFFFFFFL }
          Log.d(TAG, "<- 0x%04X tid %d data %d bytes".format(code, tid, inData.size))
          return Reply(code, rp, inData)
        }
        else -> Log.w(TAG, "skipping container type $type")
      }
    }
  }

  private fun send(conn: UsbDeviceConnection, ep: UsbEndpoint, bytes: ByteArray, deadline: Long) {
    var offset = 0
    while (offset < bytes.size) {
      val n = minOf(CHUNK, bytes.size - offset)
      val sent = conn.bulkTransfer(ep, bytes, offset, n, remaining(deadline))
      if (sent < 0) throw PtpException("USB write failed")
      offset += sent
    }
    // A transfer that ends exactly on a packet boundary needs a zero-length packet.
    if (bytes.size % ep.maxPacketSize == 0) conn.bulkTransfer(ep, bytes, 0, 0, remaining(deadline))
  }

  /** Reads one whole container (it may span several bulk transfers). */
  private fun receive(conn: UsbDeviceConnection, ep: UsbEndpoint, deadline: Long): ByteArray {
    val buf = ByteArray(CHUNK)
    val acc = ByteArrayOutputStream()
    var expected = -1
    while (expected < 0 || acc.size() < expected) {
      val n = conn.bulkTransfer(ep, buf, buf.size, remaining(deadline))
      if (n < 0) throw PtpException("The camera did not answer in time")
      if (n == 0) continue // zero-length packet ending the previous phase
      acc.write(buf, 0, n)
      if (expected < 0 && acc.size() >= 4) {
        expected = ByteBuffer.wrap(acc.toByteArray(), 0, 4).order(ByteOrder.LITTLE_ENDIAN).int
        if (expected < HEADER) throw PtpException("Malformed PTP container")
        if (expected > MAX_CONTAINER) throw PtpException("PTP container too large: $expected bytes")
      }
    }
    return acc.toByteArray().copyOf(expected)
  }

  private fun remaining(deadline: Long): Int {
    val left = deadline - SystemClock.uptimeMillis()
    if (left <= 0) throw PtpException("The camera did not answer in time")
    return left.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
  }

  private fun Intent.usbDevice(): UsbDevice? =
    if (Build.VERSION.SDK_INT >= 33) {
      getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
    } else {
      @Suppress("DEPRECATION") getParcelableExtra(UsbManager.EXTRA_DEVICE)
    }
}
