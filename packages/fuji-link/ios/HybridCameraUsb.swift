import Foundation
import NitroModules

/// The CameraUsb Hybrid Object on iOS: a thin adapter from the Nitro spec to PtpCamera.
final class HybridCameraUsb: HybridCameraUsbSpec {
  private let camera = PtpCamera()

  var state: CameraState { Self.map(camera.state) }

  var model: String { camera.model }

  func setListener(onState: @escaping (_ state: CameraState) -> Void) throws {
    camera.onState = { onState(Self.map($0)) }
  }

  func open(timeoutMs: Double) throws -> Promise<String> {
    let promise = Promise<String>()
    camera.open(timeoutMs: timeoutMs) { result in
      switch result {
      case .success(let model): promise.resolve(withResult: model)
      case .failure(let error): promise.reject(withError: error)
      }
    }
    return promise
  }

  func close() throws {
    camera.close()
  }

  func transact(op: Double, params: [Double], dataOut: ArrayBuffer?, timeoutMs: Double) throws
    -> Promise<PtpResponse>
  {
    // Copy the JS-owned buffer now: it is only valid during this call.
    let out = dataOut?.toData(copyIfNeeded: true)
    let promise = Promise<PtpResponse>()
    camera.transact(
      op: UInt16(truncatingIfNeeded: Int(op)), params: params.map { UInt32(truncatingIfNeeded: Int64($0)) },
      dataOut: out, timeoutMs: timeoutMs
    ) { result in
      switch result {
      case .success(let reply):
        do {
          let data = try ArrayBuffer.copy(data: reply.data)
          promise.resolve(
            withResult: PtpResponse(
              code: Double(reply.code), params: reply.params.map { Double($0) }, data: data))
        } catch {
          promise.reject(withError: error)
        }
      case .failure(let error): promise.reject(withError: error)
      }
    }
    return promise
  }

  func dispose() {
    camera.close()
  }

  private static func map(_ s: PtpCamera.State) -> CameraState {
    switch s {
    case .none: return .none
    case .unauthorized: return .unauthorized
    case .opening: return .opening
    case .ready: return .ready
    }
  }
}
