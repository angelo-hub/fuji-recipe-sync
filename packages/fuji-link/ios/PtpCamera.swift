import Foundation
import ImageCaptureCore

/// A PTP camera on the phone's USB port, through ImageCaptureCore. Mirrors
/// android/.../UsbPtp.kt: same states, same transaction shape.
///
/// ImageCaptureCore opens and owns the PTP session (OpenSession is sent by the
/// system), so transact() only ever sends the caller's operation. Every call and
/// delegate callback runs on the main queue, so the state below needs no locking.
final class PtpCamera: NSObject {
  enum State: Equatable { case none, unauthorized, opening, ready }

  struct Reply {
    let code: UInt16
    let params: [UInt32]
    let data: Data
  }

  enum PtpError: LocalizedError {
    case unauthorized
    case noCamera
    case notReady
    case timeout(String)
    case failed(String)

    var errorDescription: String? {
      switch self {
      case .unauthorized: return "Access to the camera was declined. Allow it in Settings."
      case .noCamera:
        return "No camera found. Connect it with a USB-C cable and set Connection Setting to USB RAW CONV./BACKUP RESTORE."
      case .notReady: return "The camera is not connected."
      case .timeout(let what): return "The camera did not answer (\(what))."
      case .failed(let why): return why
      }
    }
  }

  private static let typeCommand: UInt16 = 1
  private static let typeData: UInt16 = 2
  private static let typeResponse: UInt16 = 3
  private static let headerSize = 12

  var onState: ((State) -> Void)?
  private(set) var state: State = .none {
    didSet { if oldValue != state { onState?(state) } }
  }
  private(set) var model = ""

  private let browser = ICDeviceBrowser()
  private var camera: ICCameraDevice?
  private var pendingOpen: ((Result<String, Error>) -> Void)?
  private var openTimeout: DispatchWorkItem?
  private var transactionId: UInt32 = 1

  // MARK: - Public API (any thread)

  func open(timeoutMs: Double, done: @escaping (Result<String, Error>) -> Void) {
    DispatchQueue.main.async {
      if self.state == .ready, self.camera != nil {
        done(.success(self.model))
        return
      }
      self.finishOpen(.failure(PtpError.failed("Superseded by a newer open()")))
      self.pendingOpen = done
      let timeout = DispatchWorkItem { self.finishOpen(.failure(PtpError.noCamera)) }
      self.openTimeout = timeout
      DispatchQueue.main.asyncAfter(deadline: .now() + timeoutMs / 1000, execute: timeout)

      self.browser.requestControlAuthorization { status in
        DispatchQueue.main.async {
          guard status == .authorized else {
            self.state = .unauthorized
            self.finishOpen(.failure(PtpError.unauthorized))
            return
          }
          self.startBrowsing()
        }
      }
    }
  }

  func close() {
    DispatchQueue.main.async {
      self.finishOpen(.failure(PtpError.failed("Closed")))
      self.camera?.requestCloseSession()
      self.detach()
      if self.browser.isBrowsing { self.browser.stop() }
    }
  }

  func transact(
    op: UInt16, params: [UInt32], dataOut: Data?, timeoutMs: Double,
    done: @escaping (Result<Reply, Error>) -> Void
  ) {
    DispatchQueue.main.async {
      guard self.state == .ready, let camera = self.camera else {
        done(.failure(PtpError.notReady))
        return
      }
      let tid = self.transactionId
      self.transactionId &+= 1
      let command = Self.container(type: Self.typeCommand, code: op, transactionId: tid, params: params)

      var finished = false
      let timeout = DispatchWorkItem {
        guard !finished else { return }
        finished = true
        done(.failure(PtpError.timeout(String(format: "operation 0x%04X", op))))
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + timeoutMs / 1000, execute: timeout)

      // UNVERIFIED: outData is passed as the raw payload, assuming
      // ImageCaptureCore wraps it in the data container. Check this with a
      // SetDevicePropValue before relying on writes.
      camera.requestSendPTPCommand(command, outData: dataOut) { inData, response, error in
        DispatchQueue.main.async {
          guard !finished else { return }
          finished = true
          timeout.cancel()
          if let error {
            done(.failure(PtpError.failed(error.localizedDescription)))
            return
          }
          guard let reply = Self.parseResponse(response, data: inData) else {
            done(.failure(PtpError.failed("Malformed PTP response (\(response.count) bytes)")))
            return
          }
          done(.success(reply))
        }
      }
    }
  }

  // MARK: - Private (main queue)

  private func startBrowsing() {
    browser.delegate = self
    if let mask = ICDeviceTypeMask(
      rawValue: ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue)
    {
      browser.browsedDeviceTypeMask = mask
    }
    if !browser.isBrowsing { browser.start() }
    // A camera that was already attached before browsing started.
    if camera == nil, let cam = browser.devices?.compactMap({ $0 as? ICCameraDevice }).first {
      attach(cam)
    }
  }

  private func attach(_ cam: ICCameraDevice) {
    camera = cam
    cam.delegate = self
    state = .opening
    cam.requestOpenSession()
  }

  private func detach() {
    camera?.delegate = nil
    camera = nil
    model = ""
    transactionId = 1
    if state != .unauthorized { state = .none }
  }

  private func finishOpen(_ result: Result<String, Error>) {
    openTimeout?.cancel()
    openTimeout = nil
    guard let done = pendingOpen else { return }
    pendingOpen = nil
    done(result)
  }

  static func container(type: UInt16, code: UInt16, transactionId: UInt32, params: [UInt32]) -> Data {
    var d = Data()
    d.appendLE(UInt32(headerSize + 4 * params.count))
    d.appendLE(type)
    d.appendLE(code)
    d.appendLE(transactionId)
    for p in params { d.appendLE(p) }
    return d
  }

  static func parseResponse(_ response: Data, data: Data) -> Reply? {
    let r = [UInt8](response)
    guard r.count >= headerSize, r.u16(4) == typeResponse else { return nil }
    let length = min(Int(r.u32(0)), r.count)
    var params: [UInt32] = []
    var o = headerSize
    while o + 4 <= length {
      params.append(r.u32(o))
      o += 4
    }
    return Reply(code: r.u16(6), params: params, data: stripDataHeader(data))
  }

  /// ImageCaptureCore's docs don't say whether the data phase still carries its
  /// container header, so drop it only when it is clearly there.
  static func stripDataHeader(_ data: Data) -> Data {
    let b = [UInt8](data)
    guard b.count >= headerSize, Int(b.u32(0)) == b.count, b.u16(4) == typeData else { return data }
    return data.subdata(in: data.startIndex + headerSize..<data.endIndex)
  }
}

// MARK: - ImageCaptureCore delegates

extension PtpCamera: ICDeviceBrowserDelegate {
  func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
    guard camera == nil, let cam = device as? ICCameraDevice else { return }
    attach(cam)
  }

  func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
    if device === camera { detach() }
  }
}

extension PtpCamera: ICCameraDeviceDelegate {
  func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
    guard device === camera else { return }
    if let error {
      detach()
      finishOpen(.failure(PtpError.failed("Could not open the camera: \(error.localizedDescription)")))
      return
    }
    model = device.name ?? "Camera"
    state = .ready
    finishOpen(.success(model))
  }

  func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {
    if device === camera { detach() }
  }

  func didRemove(_ device: ICDevice) {
    if device === camera { detach() }
  }

  // The camera's file catalog is not used: recipes live in device properties.
  func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {}
  func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
  func cameraDevice(
    _ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem,
    error: Error?
  ) {}
  func cameraDevice(
    _ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem,
    error: Error?
  ) {}
  func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
  func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
  func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}
  func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) {}
  func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {}
  func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {}
}

// MARK: - Little-endian helpers

private extension Data {
  mutating func appendLE<T: FixedWidthInteger>(_ v: T) {
    Swift.withUnsafeBytes(of: v.littleEndian) { append(contentsOf: $0) }
  }
}

private extension Array where Element == UInt8 {
  func u16(_ o: Int) -> UInt16 { UInt16(self[o]) | UInt16(self[o + 1]) << 8 }
  func u32(_ o: Int) -> UInt32 {
    UInt32(self[o]) | UInt32(self[o + 1]) << 8 | UInt32(self[o + 2]) << 16 | UInt32(self[o + 3]) << 24
  }
}
