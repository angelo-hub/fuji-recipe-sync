import Foundation
import NitroModules

/// The FujiLink Hybrid Object on iOS: a thin adapter from the Nitro spec to BleCentral.
final class HybridFujiLink: HybridFujiLinkSpec {
  private let central = BleCentral()

  var state: LinkState { central.state }

  var connectedId: String { central.connectedId }

  func setListener(
    onState: @escaping (_ state: LinkState) -> Void, onLine: @escaping (_ line: String) -> Void
  ) throws {
    central.onState = onState
    central.onLine = onLine
    central.refresh()
  }

  func startScan(onDevice: @escaping (_ device: RemoteDevice) -> Void) throws {
    central.startScan(onDevice: onDevice)
  }

  func stopScan() throws {
    central.stopScan()
  }

  func connect(id: String, timeoutMs: Double) throws -> Promise<Double> {
    let promise = Promise<Double>()
    central.connect(id: id, timeoutMs: timeoutMs) { result in
      switch result {
      case .success(let payload): promise.resolve(withResult: Double(payload))
      case .failure(let error): promise.reject(withError: error)
      }
    }
    return promise
  }

  func disconnect() throws {
    central.disconnect()
  }

  func send(line: String) throws -> Promise<Void> {
    let promise = Promise<Void>()
    central.send(line) { result in
      switch result {
      case .success: promise.resolve()
      case .failure(let error): promise.reject(withError: error)
      }
    }
    return promise
  }

  func dispose() {
    central.disconnect()
  }
}
