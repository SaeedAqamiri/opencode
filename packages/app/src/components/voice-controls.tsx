import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { Icon } from "@opencode-ai/ui/v2/icon"
import { TooltipV2 } from "@opencode-ai/ui/v2/tooltip-v2"
import { useLanguage } from "@/context/language"
import { showToast } from "@/utils/toast"

const WHISPER_URL = "http://127.0.0.1:8178"
const CONTROL_URL = "http://127.0.0.1:8179"

type MicState = "idle" | "recording" | "transcribing"
type WhisperState = "unknown" | "down" | "loading" | "up"

export function VoiceControls(props: { onTranscript: (text: string) => void }) {
  const language = useLanguage()
  const [mic, setMic] = createSignal<MicState>("idle")
  const [whisper, setWhisper] = createSignal<WhisperState>("unknown")

  let recorder: MediaRecorder | undefined
  let chunks: Blob[] = []
  let stream: MediaStream | undefined

  const poll = async () => {
    try {
      const res = await fetch(`${CONTROL_URL}/status`, { signal: AbortSignal.timeout(3000) })
      const data: { state?: string } = await res.json()
      setWhisper(data.state === "up" ? "up" : data.state === "loading" ? "loading" : "down")
    } catch {
      setWhisper("unknown")
    }
  }

  onMount(() => {
    void poll()
    const id = setInterval(poll, 5000)
    onCleanup(() => clearInterval(id))
  })

  const ensureWhisper = async () => {
    if (whisper() === "up") return true
    try {
      await fetch(`${CONTROL_URL}/up`, { method: "POST", signal: AbortSignal.timeout(180000) })
      await poll()
      return whisper() === "up"
    } catch {
      return false
    }
  }

  const toWav16k = async (blob: Blob): Promise<Blob> => {
    const ctx = new AudioContext()
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
    void ctx.close()
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    return wavBlob(rendered.getChannelData(0))
  }

  const transcribe = async (blob: Blob): Promise<string> => {
    const wav = await toWav16k(blob)
    const form = new FormData()
    form.append("file", wav, "audio.wav")
    form.append("response_format", "json")
    const post = async (): Promise<{ text?: string }> => {
      const res = await fetch(`${WHISPER_URL}/audio/transcriptions`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(180000),
      })
      if (!res.ok) throw new Error(`whisper ${res.status}`)
      return res.json()
    }
    let data: { text?: string }
    try {
      data = await post()
    } catch (error) {
      if (!(await ensureWhisper())) throw error
      data = await post()
    }
    return data.text ?? ""
  }

  const finish = async () => {
    stream?.getTracks().forEach((track) => track.stop())
    stream = undefined
    setMic("transcribing")
    try {
      const text = await transcribe(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" })).then((t) => t.trim())
      if (text) props.onTranscript(text)
      else showToast({ title: language.t("ui.promptInput.voiceEmpty") })
    } catch {
      showToast({ title: language.t("ui.promptInput.voiceFailed") })
    } finally {
      setMic("idle")
    }
  }

  const start = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      showToast({ title: language.t("ui.promptInput.voiceFailed") })
      return
    }
    chunks = []
    recorder = new MediaRecorder(stream)
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    recorder.onstop = () => void finish()
    recorder.start()
    setMic("recording")
  }

  const toggleMic = () => {
    if (mic() === "recording") {
      recorder?.stop()
      return
    }
    if (mic() === "idle") void start()
  }

  const toggleWhisper = async () => {
    if (whisper() === "loading") return
    setWhisper("loading")
    try {
      await fetch(`${CONTROL_URL}/toggle`, { method: "POST", signal: AbortSignal.timeout(180000) })
    } catch {
      // status poll below reflects the actual state
    }
    await poll()
  }

  const micLabel = () =>
    mic() === "recording"
      ? language.t("ui.promptInput.voiceStop")
      : mic() === "transcribing"
        ? language.t("ui.promptInput.voiceTranscribing")
        : language.t("ui.promptInput.voiceRecord")

  const whisperLabel = () =>
    whisper() === "loading"
      ? language.t("ui.promptInput.whisperStarting")
      : whisper() === "up"
        ? language.t("ui.promptInput.whisperUnload")
        : language.t("ui.promptInput.whisperLoad")

  return (
    <>
      <TooltipV2 placement="top" gutter={4} value={micLabel()}>
        <button
          type="button"
          data-action="prompt-voice-record"
          aria-label={micLabel()}
          class="flex size-7 items-center justify-center rounded-md text-v2-icon-icon-muted transition-colors hover:bg-v2-background-bg-contrast/50 hover:text-v2-icon-icon-base disabled:opacity-50"
          classList={{
            "text-v2-state-fg-danger!": mic() !== "idle",
            "animate-pulse": mic() === "recording",
          }}
          disabled={mic() === "transcribing"}
          onClick={toggleMic}
        >
          <Show when={mic() === "transcribing"} fallback={<Icon name="mic" size="large" />}>
            <span class="size-3.5 animate-pulse rounded-full bg-v2-state-fg-danger" />
          </Show>
        </button>
      </TooltipV2>
      <TooltipV2 placement="top" gutter={4} value={whisperLabel()}>
        <button
          type="button"
          data-action="prompt-whisper-toggle"
          aria-label={whisperLabel()}
          class="flex size-7 items-center justify-center rounded-md transition-colors"
          classList={{
            "text-v2-icon-icon-muted hover:bg-v2-background-bg-contrast/50 hover:text-v2-icon-icon-base":
              whisper() !== "up",
            "bg-v2-state-bg-success text-v2-state-fg-success hover:bg-v2-state-border-success": whisper() === "up",
            "animate-pulse": whisper() === "loading",
          }}
          onClick={() => void toggleWhisper()}
        >
          <Icon name="power" size="large" />
        </button>
      </TooltipV2>
    </>
  )
}

function wavBlob(samples: Float32Array): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const tag = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  tag(0, "RIFF")
  view.setUint32(4, 36 + samples.length * 2, true)
  tag(8, "WAVE")
  tag(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, "data")
  view.setUint32(40, samples.length * 2, true)
  let offset = 44
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return new Blob([buffer], { type: "audio/wav" })
}
