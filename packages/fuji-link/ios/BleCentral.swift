import CoreBluetooth
import Foundation

/// The Bluetooth LE central for the Fuji Link service (docs/PROTOCOL.md), on
/// CoreBluetooth. Mirrors android/.../BleCentral.kt: same states, same chunking,
/// same line reassembly.
///
/// CoreBluetooth delivers every delegate callback on `queue`, and every public
/// method hops onto it too, so the state below is only touched from that queue.
final class BleCentral: NSObject {
  static let service = CBUUID(string: "f0f1e000-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
  static let rx = CBUUID(string: "f0f1e001-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
  static let tx = CBUUID(string: "f0f1e002-5c1d-4d8e-9a3b-1f2e3d4c5b6a")
  /// Longest line we buffer; the remote never sends more than 16 KiB per line.
  private static let maxLine = 64 * 1024

  enum LinkError: LocalizedError {
    case message(String)
    var errorDescription: String? {
      switch self {
      case .message(let m): return m
      }
    }
  }

  var onState: ((LinkState) -> Void)?
  var onLine: ((String) -> Void)?

  private let queue = DispatchQueue(label: "fuji-link")
  private var central: CBCentralManager!

  private var scanning = false
  /// A scan asked for before Bluetooth finished powering on; started on .poweredOn.
  private var scanWanted = false
  private var onDevice: ((RemoteDevice) -> Void)?
  private var seen: [UUID: CBPeripheral] = [:]

  private var peripheral: CBPeripheral?
  private var rxChar: CBCharacteristic?
  private var connected = false
  private var connecting: (done: (Result<Int, Error>) -> Void, timeout: DispatchWorkItem)?
  private var payload = 20
  private var inbox = Data()

  private struct Outgoing {
    var chunks: [Data]
    let done: (Result<Void, Error>) -> Void
  }
  private var outbox: [Outgoing] = []
  private var writing = false
  private var lastState: LinkState?

  private(set) var connectedId = ""

  override init() {
    super.init()
    // Creating the manager shows the Bluetooth privacy prompt on first use. Created on
    // the queue so no delegate callback can run before `central` is assigned.
    queue.sync {
      central = CBCentralManager(delegate: self, queue: queue, options: [
        CBCentralManagerOptionShowPowerAlertKey: false
      ])
    }
  }

  // MARK: state

  /// Safe to call from any thread.
  var state: LinkState {
    queue.sync { computeState() }
  }

  private func computeState() -> LinkState {
    switch central.state {
    case .unsupported: return .unsupported
    case .unauthorized: return .unauthorized
    case .poweredOff: return .off
    case .resetting, .unknown:
      // Still starting up: report the authorization we already know about.
      if CBManager.authorization == .denied || CBManager.authorization == .restricted {
        return .unauthorized
      }
      return .idle
    case .poweredOn: break
    @unknown default: return .unsupported
    }
    if connected { return .connected }
    if connecting != nil || peripheral != nil { return .connecting }
    if scanning { return .scanning }
    return .idle
  }

  private func emitState() {
    let s = computeState()
    if s == lastState { return }
    lastState = s
    onState?(s)
  }

  func refresh() {
    queue.async { self.emitState() }
  }

  private func notReady() -> String? {
    switch central.state {
    case .unsupported: return "Bluetooth LE is not available on this device"
    case .unauthorized: return "Bluetooth access has not been granted"
    case .poweredOff: return "Bluetooth is switched off"
    default: return nil
    }
  }

  // MARK: scanning

  func startScan(onDevice: @escaping (RemoteDevice) -> Void) {
    queue.async {
      self.onDevice = onDevice
      self.scanWanted = true
      self.startScanIfPossible()
    }
  }

  private func startScanIfPossible() {
    guard scanWanted, !scanning, central.state == .poweredOn else {
      emitState()
      return
    }
    central.scanForPeripherals(withServices: [BleCentral.service], options: [
      CBCentralManagerScanOptionAllowDuplicatesKey: true
    ])
    scanning = true
    emitState()
  }

  func stopScan() {
    queue.async { self.stopScanNow() }
  }

  private func stopScanNow() {
    scanWanted = false
    guard scanning else { return }
    scanning = false
    if central.state == .poweredOn { central.stopScan() }
    emitState()
  }

  // MARK: connection

  func connect(id: String, timeoutMs: Double, done: @escaping (Result<Int, Error>) -> Void) {
    queue.async {
      if let reason = self.notReady() {
        done(.failure(LinkError.message(reason)))
        return
      }
      guard let uuid = UUID(uuidString: id) else {
        done(.failure(LinkError.message("not a Bluetooth identifier: \(id)")))
        return
      }
      self.stopScanNow()
      self.teardown("replaced by a new connection")
      guard let p = self.seen[uuid] ?? self.central.retrievePeripherals(withIdentifiers: [uuid]).first
      else {
        done(.failure(LinkError.message("remote not found; scan for it first")))
        return
      }
      let timeout = DispatchWorkItem { [weak self] in
        self?.teardown("timed out connecting to the remote")
      }
      self.connecting = (done, timeout)
      self.queue.asyncAfter(deadline: .now() + .milliseconds(Int(timeoutMs)), execute: timeout)
      self.peripheral = p
      p.delegate = self
      self.central.connect(p, options: nil)
      self.emitState()
    }
  }

  func disconnect() {
    queue.async { self.teardown("disconnected") }
  }

  private func finishConnect() {
    guard let c = connecting, let p = peripheral else { return }
    connecting = nil
    c.timeout.cancel()
    payload = max(20, p.maximumWriteValueLength(for: .withoutResponse))
    connected = true
    connectedId = p.identifier.uuidString
    emitState()
    c.done(.success(payload))
  }

  /// Closes the connection and fails everything in flight.
  private func teardown(_ reason: String) {
    let pendingConnect = connecting
    connecting = nil
    pendingConnect?.timeout.cancel()
    if let p = peripheral {
      p.delegate = nil
      if central.state == .poweredOn { central.cancelPeripheralConnection(p) }
    }
    peripheral = nil
    rxChar = nil
    connected = false
    connectedId = ""
    inbox.removeAll()
    writing = false
    let failed = outbox
    outbox.removeAll()
    for o in failed { o.done(.failure(LinkError.message(reason))) }
    pendingConnect?.done(.failure(LinkError.message(reason)))
    emitState()
  }

  // MARK: lines

  private func receive(_ data: Data) {
    for byte in data {
      if byte == 0x0A {
        var line = String(decoding: inbox, as: UTF8.self)
        if line.hasSuffix("\r") { line.removeLast() }
        inbox.removeAll(keepingCapacity: true)
        if !line.isEmpty { onLine?(line) }
      } else if inbox.count < BleCentral.maxLine {
        inbox.append(byte)
      }
    }
  }

  func send(_ line: String, done: @escaping (Result<Void, Error>) -> Void) {
    queue.async {
      guard self.connected, self.rxChar != nil else {
        done(.failure(LinkError.message("not connected to a remote")))
        return
      }
      let bytes = Data((line + "\n").utf8)
      var chunks: [Data] = []
      var i = 0
      while i < bytes.count {
        let end = min(i + self.payload, bytes.count)
        chunks.append(bytes.subdata(in: i..<end))
        i = end
      }
      self.outbox.append(Outgoing(chunks: chunks, done: done))
      self.pump()
    }
  }

  /// Writes the next chunk; one write with response in flight at a time.
  private func pump() {
    guard !writing, let p = peripheral, let c = rxChar else { return }
    while !outbox.isEmpty {
      if outbox[0].chunks.isEmpty {
        let finished = outbox.removeFirst()
        finished.done(.success(()))
        continue
      }
      let chunk = outbox[0].chunks.removeFirst()
      p.writeValue(chunk, for: c, type: .withResponse)
      writing = true
      return
    }
  }
}

// MARK: - CBCentralManagerDelegate

extension BleCentral: CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOn {
      startScanIfPossible()
    } else {
      scanning = false
      if peripheral != nil { teardown("Bluetooth is no longer available") }
    }
    emitState()
  }

  func centralManager(
    _ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any], rssi RSSI: NSNumber
  ) {
    seen[peripheral.identifier] = peripheral
    let name =
      (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name
      ?? "Fuji Remote"
    onDevice?(RemoteDevice(id: peripheral.identifier.uuidString, name: name, rssi: RSSI.doubleValue))
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard peripheral == self.peripheral else { return }
    peripheral.discoverServices([BleCentral.service])
  }

  func centralManager(
    _ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?
  ) {
    guard peripheral == self.peripheral else { return }
    teardown("could not connect: \(error?.localizedDescription ?? "unknown error")")
  }

  func centralManager(
    _ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?
  ) {
    guard peripheral == self.peripheral else { return }
    teardown("the remote disconnected")
  }
}

// MARK: - CBPeripheralDelegate

extension BleCentral: CBPeripheralDelegate {
  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard let service = peripheral.services?.first(where: { $0.uuid == BleCentral.service }),
      error == nil
    else {
      teardown("this device is not a Fuji remote")
      return
    }
    peripheral.discoverCharacteristics([BleCentral.rx, BleCentral.tx], for: service)
  }

  func peripheral(
    _ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?
  ) {
    let rx = service.characteristics?.first(where: { $0.uuid == BleCentral.rx })
    let tx = service.characteristics?.first(where: { $0.uuid == BleCentral.tx })
    guard error == nil, let rx, let tx else {
      teardown("this device is not a Fuji remote")
      return
    }
    rxChar = rx
    peripheral.setNotifyValue(true, for: tx)
  }

  func peripheral(
    _ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic,
    error: Error?
  ) {
    guard characteristic.uuid == BleCentral.tx else { return }
    if let error {
      teardown("could not subscribe to the remote: \(error.localizedDescription)")
    } else if characteristic.isNotifying {
      finishConnect()
    }
  }

  func peripheral(
    _ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?
  ) {
    guard characteristic.uuid == BleCentral.tx, error == nil, let value = characteristic.value
    else { return }
    receive(value)
  }

  func peripheral(
    _ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?
  ) {
    writing = false
    if let error, !outbox.isEmpty {
      let failed = outbox.removeFirst()
      failed.done(.failure(LinkError.message("write failed: \(error.localizedDescription)")))
    }
    pump()
  }
}
