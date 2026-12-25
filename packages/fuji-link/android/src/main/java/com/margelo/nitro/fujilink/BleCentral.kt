package com.margelo.nitro.fujilink

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelUuid
import android.util.Log
import java.io.ByteArrayOutputStream
import java.util.ArrayDeque
import java.util.UUID

/**
 * The Bluetooth LE central for the Fuji Link service (docs/protocol.md), on
 * android.bluetooth. Mirrors ios/BleCentral.swift: same states, same chunking,
 * same line reassembly.
 *
 * Every GATT callback and public call is moved onto one HandlerThread, so the
 * state below is only touched from that thread and needs no locking.
 */
@SuppressLint("MissingPermission") // permissions are checked by hasPermissions() before any call
internal class BleCentral(private val context: Context, private val listener: Listener) {
  interface Listener {
    fun onState(state: LinkState)
    fun onLine(line: String)
  }

  companion object {
    private const val TAG = "FujiLink"
    val SERVICE: UUID = UUID.fromString("f0f1e000-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
    val RX: UUID = UUID.fromString("f0f1e001-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
    val TX: UUID = UUID.fromString("f0f1e002-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
    private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    private const val WANTED_MTU = 247
    /** Longest line we buffer; the remote never sends more than 16 KiB per line. */
    private const val MAX_LINE = 64 * 1024
  }

  private val thread = HandlerThread("fuji-link").apply { start() }
  private val handler = Handler(thread.looper)
  private val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?
  private val adapter: BluetoothAdapter? get() = manager?.adapter

  private var scanning = false
  private var onDevice: ((RemoteDevice) -> Unit)? = null
  private var gatt: BluetoothGatt? = null
  private var rx: BluetoothGattCharacteristic? = null
  private var connected = false
  private var connecting: Connect? = null
  private var payload = 20
  private val inbox = ByteArrayOutputStream()

  private class Connect(val onDone: (Result<Int>) -> Unit, val timeout: Runnable)

  private class Outgoing(val chunks: ArrayDeque<ByteArray>, val onDone: (Result<Unit>) -> Unit)
  private val outbox = ArrayDeque<Outgoing>()
  private var writing = false

  @Volatile var connectedId: String = ""
    private set

  @Volatile private var lastState: LinkState? = null

  private val adapterReceiver = object : BroadcastReceiver() {
    override fun onReceive(c: Context?, intent: Intent?) {
      handler.post {
        if (adapter?.isEnabled != true) {
          scanning = false
          teardown("Bluetooth was switched off")
        }
        emitState()
      }
    }
  }

  init {
    val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(adapterReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      context.registerReceiver(adapterReceiver, filter)
    }
  }

  // ---------------------------------------------------------------- state

  fun hasPermissions(): Boolean {
    val needed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
    } else {
      listOf(Manifest.permission.ACCESS_FINE_LOCATION)
    }
    return needed.all { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
  }

  val state: LinkState
    get() {
      val a = adapter ?: return LinkState.UNSUPPORTED
      if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return LinkState.UNSUPPORTED
      if (!hasPermissions()) return LinkState.UNAUTHORIZED
      if (!a.isEnabled) return LinkState.OFF
      return when {
        connected -> LinkState.CONNECTED
        connecting != null || gatt != null -> LinkState.CONNECTING
        scanning -> LinkState.SCANNING
        else -> LinkState.IDLE
      }
    }

  private fun emitState() {
    val s = state
    if (s == lastState) return
    lastState = s
    listener.onState(s)
  }

  /** Re-reads permissions and adapter state, e.g. after the app asked for permission. */
  fun refresh() = handler.post { emitState() }

  private fun ready(): String? = when (state) {
    LinkState.UNSUPPORTED -> "Bluetooth LE is not available on this device"
    LinkState.UNAUTHORIZED -> "Bluetooth permission has not been granted"
    LinkState.OFF -> "Bluetooth is switched off"
    else -> null
  }

  // ---------------------------------------------------------------- scanning

  private val scanCallback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val name = result.scanRecord?.deviceName ?: result.device.name ?: "Fuji Remote"
      val device = RemoteDevice(result.device.address, name, result.rssi.toDouble())
      handler.post { onDevice?.invoke(device) }
    }

    override fun onScanFailed(errorCode: Int) {
      Log.w(TAG, "scan failed: $errorCode")
      handler.post {
        scanning = false
        emitState()
      }
    }
  }

  fun startScan(onDevice: (RemoteDevice) -> Unit) = handler.post {
    ready()?.let {
      Log.w(TAG, "startScan: $it")
      emitState()
      return@post
    }
    this.onDevice = onDevice
    if (scanning) return@post
    val scanner = adapter?.bluetoothLeScanner ?: return@post
    val filter = ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    scanner.startScan(listOf(filter), settings, scanCallback)
    scanning = true
    emitState()
  }

  fun stopScan() = handler.post { stopScanNow() }

  private fun stopScanNow() {
    if (!scanning) return
    scanning = false
    if (adapter?.isEnabled == true) adapter?.bluetoothLeScanner?.stopScan(scanCallback)
    emitState()
  }

  // ---------------------------------------------------------------- connection

  fun connect(id: String, timeoutMs: Long, onDone: (Result<Int>) -> Unit) = handler.post {
    ready()?.let {
      onDone(Result.failure(IllegalStateException(it)))
      return@post
    }
    stopScanNow()
    teardown("replaced by a new connection")
    val device: BluetoothDevice = try {
      adapter!!.getRemoteDevice(id)
    } catch (e: IllegalArgumentException) {
      onDone(Result.failure(IllegalArgumentException("not a Bluetooth address: $id")))
      return@post
    }
    val timeout = Runnable { failConnect("timed out connecting to the remote") }
    connecting = Connect(onDone, timeout)
    handler.postDelayed(timeout, timeoutMs)
    gatt = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
    emitState()
  }

  fun disconnect() = handler.post { teardown("disconnected") }

  private fun finishConnect() {
    val c = connecting ?: return
    connecting = null
    handler.removeCallbacks(c.timeout)
    connected = true
    connectedId = gatt?.device?.address ?: ""
    emitState()
    c.onDone(Result.success(payload))
  }

  /** Fails the connect in progress (teardown resolves its callback). */
  private fun failConnect(reason: String) = teardown(reason)

  /** Closes the GATT connection and fails everything in flight. */
  private fun teardown(reason: String) {
    connecting?.let { handler.removeCallbacks(it.timeout) }
    val pendingConnect = connecting
    connecting = null
    gatt?.let {
      it.disconnect()
      it.close()
    }
    gatt = null
    rx = null
    connected = false
    connectedId = ""
    inbox.reset()
    writing = false
    while (outbox.isNotEmpty()) outbox.removeFirst().onDone(Result.failure(IllegalStateException(reason)))
    pendingConnect?.onDone?.invoke(Result.failure(IllegalStateException(reason)))
    emitState()
  }

  private val gattCallback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) = handler.post {
      if (g != gatt) return@post
      if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
        if (!g.requestMtu(WANTED_MTU)) g.discoverServices()
      } else if (connecting != null) {
        failConnect("could not connect (status $status)")
      } else {
        teardown("the remote disconnected")
      }
    }.let {}

    override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) = handler.post {
      if (g != gatt) return@post
      if (status == BluetoothGatt.GATT_SUCCESS) payload = mtu - 3
      g.discoverServices()
    }.let {}

    override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = handler.post {
      if (g != gatt) return@post
      val service = g.getService(SERVICE)
      val rxChar = service?.getCharacteristic(RX)
      val txChar = service?.getCharacteristic(TX)
      if (status != BluetoothGatt.GATT_SUCCESS || rxChar == null || txChar == null) {
        failConnect("this device is not a Fuji remote")
        return@post
      }
      rx = rxChar
      g.setCharacteristicNotification(txChar, true)
      val cccd = txChar.getDescriptor(CCCD)
      if (cccd == null) {
        failConnect("the remote's TX characteristic cannot notify")
        return@post
      }
      val value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
      val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        g.writeDescriptor(cccd, value) == BluetoothStatusCodes.SUCCESS
      } else {
        @Suppress("DEPRECATION")
        cccd.value = value
        @Suppress("DEPRECATION")
        g.writeDescriptor(cccd)
      }
      if (!ok) failConnect("could not subscribe to the remote")
    }.let {}

    override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) = handler.post {
      if (g != gatt || d.uuid != CCCD) return@post
      if (status == BluetoothGatt.GATT_SUCCESS) finishConnect() else failConnect("could not subscribe (status $status)")
    }.let {}

    override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) = handler.post {
      if (g != gatt) return@post
      writing = false
      val current = outbox.peekFirst() ?: return@post
      if (status != BluetoothGatt.GATT_SUCCESS) {
        outbox.removeFirst()
        current.onDone(Result.failure(IllegalStateException("write failed (status $status)")))
      }
      pump()
    }.let {}

    // API 33+
    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
      val copy = value.copyOf()
      handler.post { if (g == gatt && c.uuid == TX) receive(copy) }
    }

    // API 32 and older
    @Deprecated("Deprecated in API 33")
    override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
      @Suppress("DEPRECATION")
      val copy = c.value?.copyOf() ?: return
      handler.post { if (g == gatt && c.uuid == TX) receive(copy) }
    }
  }

  // ---------------------------------------------------------------- lines

  private fun receive(bytes: ByteArray) {
    for (b in bytes) {
      if (b == '\n'.code.toByte()) {
        val line = inbox.toString(Charsets.UTF_8.name()).trimEnd('\r')
        inbox.reset()
        if (line.isNotEmpty()) listener.onLine(line)
      } else if (inbox.size() < MAX_LINE) {
        inbox.write(b.toInt())
      }
    }
  }

  fun send(line: String, onDone: (Result<Unit>) -> Unit) = handler.post {
    if (!connected || rx == null) {
      onDone(Result.failure(IllegalStateException("not connected to a remote")))
      return@post
    }
    val bytes = (line + "\n").toByteArray(Charsets.UTF_8)
    val chunks = ArrayDeque<ByteArray>()
    var i = 0
    while (i < bytes.size) {
      val end = minOf(i + payload, bytes.size)
      chunks.add(bytes.copyOfRange(i, end))
      i = end
    }
    outbox.add(Outgoing(chunks, onDone))
    pump()
  }

  /** Writes the next chunk; one write with response in flight at a time. */
  private fun pump() {
    if (writing) return
    val g = gatt ?: return
    val c = rx ?: return
    while (true) {
      val current = outbox.peekFirst() ?: return
      val chunk = current.chunks.pollFirst()
      if (chunk == null) {
        outbox.removeFirst()
        current.onDone(Result.success(Unit))
        continue
      }
      val type = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
      val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        g.writeCharacteristic(c, chunk, type) == BluetoothStatusCodes.SUCCESS
      } else {
        @Suppress("DEPRECATION")
        c.writeType = type
        @Suppress("DEPRECATION")
        c.value = chunk
        @Suppress("DEPRECATION")
        g.writeCharacteristic(c)
      }
      if (!ok) {
        outbox.removeFirst()
        current.onDone(Result.failure(IllegalStateException("the phone refused the write")))
        continue
      }
      writing = true
      return
    }
  }

  fun dispose() {
    handler.post {
      stopScanNow()
      teardown("closed")
      try {
        context.unregisterReceiver(adapterReceiver)
      } catch (_: IllegalArgumentException) {
      }
      thread.quitSafely()
    }
  }
}
