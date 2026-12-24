package com.margelo.nitro.fujiai

import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.SystemInstruction
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * The FujiAi Hybrid Object on Android: Gemini Nano through ML Kit's Prompt API,
 * which runs in the system's AICore service. Only some phones have it (recent
 * Pixels, Galaxy and others); elsewhere status() says "unsupported". The model
 * may need a one-time download, which download() starts.
 */
class HybridFujiAi : HybridFujiAiSpec() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

  // Creating the client is cheap; it binds to AICore on first use.
  private val model: GenerativeModel? by lazy {
    try {
      Generation.getClient()
    } catch (_: Throwable) {
      null
    }
  }

  @Volatile private var running: Job? = null

  override val backend: String
    get() = "Gemini Nano"

  override fun status(): Promise<AiStatus> = Promise.async(scope) { currentStatus() }

  private suspend fun currentStatus(): AiStatus {
    val m = model ?: return AiStatus.UNSUPPORTED
    return try {
      when (m.checkStatus()) {
        FeatureStatus.AVAILABLE -> AiStatus.AVAILABLE
        FeatureStatus.DOWNLOADABLE -> AiStatus.DOWNLOADABLE
        FeatureStatus.DOWNLOADING -> AiStatus.DOWNLOADING
        else -> AiStatus.UNSUPPORTED
      }
    } catch (_: Throwable) {
      // No AICore on this phone, or it refused the binding.
      AiStatus.UNSUPPORTED
    }
  }

  override fun download(onProgress: (bytes: Double, total: Double) -> Unit): Promise<Unit> {
    val promise = Promise<Unit>()
    val m = model
    if (m == null) {
      promise.reject(IllegalStateException("This phone has no on-device model"))
      return promise
    }
    scope.launch {
      var total = 0.0
      try {
        m.download().collect { status ->
          when (status) {
            is DownloadStatus.DownloadStarted -> {
              total = status.bytesToDownload.toDouble()
              onProgress(0.0, total)
            }
            is DownloadStatus.DownloadProgress ->
              onProgress(status.totalBytesDownloaded.toDouble(), total)
            is DownloadStatus.DownloadCompleted -> {
              onProgress(total, total)
              promise.resolve(Unit)
            }
            is DownloadStatus.DownloadFailed -> promise.reject(status.e)
          }
        }
      } catch (e: Throwable) {
        promise.reject(e)
      }
    }
    return promise
  }

  override fun generate(
    instructions: String,
    prompt: String,
    temperature: Double,
    maxTokens: Double,
  ): Promise<String> {
    val promise = Promise<String>()
    val m = model
    if (m == null) {
      promise.reject(IllegalStateException("This phone has no on-device model"))
      return promise
    }
    running?.cancel()
    running = scope.launch {
      try {
        val request = generateContentRequest(SystemInstruction(instructions), TextPart(prompt)) {
          this.temperature = temperature.toFloat()
          this.maxOutputTokens = maxTokens.toInt()
          this.candidateCount = 1
        }
        val text = m.generateContent(request).candidates.firstOrNull()?.text
        if (text.isNullOrBlank()) promise.reject(IllegalStateException("Gemini Nano gave no answer"))
        else promise.resolve(text)
      } catch (e: CancellationException) {
        promise.reject(IllegalStateException("Cancelled"))
      } catch (e: GenAiException) {
        promise.reject(IllegalStateException(describe(e), e))
      } catch (e: Throwable) {
        promise.reject(e)
      }
    }
    return promise
  }

  private fun describe(e: GenAiException): String =
    when (e.errorCode) {
      GenAiException.ErrorCode.BUSY, GenAiException.ErrorCode.PER_APP_BATTERY_USE_QUOTA_EXCEEDED ->
        "Gemini Nano is busy; try again in a moment"
      GenAiException.ErrorCode.BACKGROUND_USE_BLOCKED -> "Gemini Nano only answers while the app is open"
      GenAiException.ErrorCode.REQUEST_TOO_LARGE -> "The request was too long for the on-device model"
      GenAiException.ErrorCode.NOT_ENOUGH_DISK_SPACE -> "Not enough free space for the Gemini Nano model"
      GenAiException.ErrorCode.NEEDS_SYSTEM_UPDATE,
      GenAiException.ErrorCode.AICORE_INCOMPATIBLE ->
        "Gemini Nano needs a system update (update AICore from the Play Store)"
      else -> e.message ?: "Gemini Nano failed (code ${e.errorCode})"
    }

  override fun cancel() {
    running?.cancel()
    running = null
  }

  override fun dispose() {
    scope.cancel()
    try {
      model?.close()
    } catch (_: Throwable) {}
    super.dispose()
  }
}
