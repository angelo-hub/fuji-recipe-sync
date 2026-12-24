import Foundation
import NitroModules

#if canImport(FoundationModels)
  import FoundationModels
#endif

/// The FujiAi Hybrid Object on iOS: Apple's on-device Foundation Model (Apple
/// Intelligence, iOS 26+). The framework is weak-linked; on older iOS, or a
/// phone without Apple Intelligence, status() says "unsupported".
final class HybridFujiAi: HybridFujiAiSpec {
  private var running: Task<Void, Never>?

  var backend: String { "Apple Intelligence" }

  func status() throws -> Promise<AiStatus> {
    return Promise.resolved(withResult: Self.currentStatus())
  }

  private static func currentStatus() -> AiStatus {
    #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available:
          return .available
        case .unavailable(.appleIntelligenceNotEnabled):
          return .disabled
        case .unavailable(.modelNotReady):
          // The system fetches the model in the background once Apple Intelligence is on.
          return .downloading
        case .unavailable:
          return .unsupported
        }
      }
    #endif
    return .unsupported
  }

  func download(onProgress: @escaping (_ bytes: Double, _ total: Double) -> Void) throws -> Promise<Void> {
    return Promise.rejected(
      withError: RuntimeError.error(
        withMessage: "iOS downloads the Apple Intelligence model itself; turn Apple Intelligence on in Settings."))
  }

  func generate(instructions: String, prompt: String, temperature: Double, maxTokens: Double) throws
    -> Promise<String>
  {
    let promise = Promise<String>()
    #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        guard case .available = SystemLanguageModel.default.availability else {
          promise.reject(withError: RuntimeError.error(withMessage: "Apple Intelligence is not available"))
          return promise
        }
        running?.cancel()
        running = Task {
          do {
            // A fresh session per call: the app sends the conversation itself, and
            // a session's transcript would eat into the small context window.
            let session = LanguageModelSession(instructions: instructions)
            let options = GenerationOptions(
              temperature: temperature, maximumResponseTokens: Int(maxTokens))
            let response = try await session.respond(to: prompt, options: options)
            try Task.checkCancellation()
            promise.resolve(withResult: response.content)
          } catch is CancellationError {
            promise.reject(withError: RuntimeError.error(withMessage: "Cancelled"))
          } catch let error as LanguageModelSession.GenerationError {
            promise.reject(withError: RuntimeError.error(withMessage: Self.describe(error)))
          } catch {
            promise.reject(withError: error)
          }
        }
        return promise
      }
    #endif
    promise.reject(withError: RuntimeError.error(withMessage: "This iPhone has no on-device model"))
    return promise
  }

  #if canImport(FoundationModels)
    @available(iOS 26.0, *)
    private static func describe(_ error: LanguageModelSession.GenerationError) -> String {
      switch error {
      case .exceededContextWindowSize: return "The request was too long for the on-device model"
      case .guardrailViolation: return "Apple Intelligence declined to answer that request"
      case .unsupportedLanguageOrLocale: return "Apple Intelligence doesn't support this language yet"
      case .assetsUnavailable: return "The Apple Intelligence model is still downloading"
      case .rateLimited: return "Apple Intelligence is busy; try again in a moment"
      default: return error.localizedDescription
      }
    }
  #endif

  func cancel() throws {
    running?.cancel()
    running = nil
  }

  func dispose() {
    running?.cancel()
  }
}
