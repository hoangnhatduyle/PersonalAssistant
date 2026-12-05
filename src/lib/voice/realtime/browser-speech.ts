import { CALL_SPEECH_SAMPLE_RATE } from "@/lib/voice/realtime/external-voice";
import { ExternalSpeaker, type CallSpeaker, type SpeakerEvents, type SpeechPlayer } from "@/lib/voice/realtime/external-speaker";

/** The browser side of an external call voice: sentence audio from our server, played through Web Audio. */
const SENTENCE_GAP_SECONDS = 0.15;
const PCM_FULL_SCALE = 32768;

function pcmToSamples(bytes: ArrayBuffer): Float32Array {
  const view = new DataView(bytes);
  return Float32Array.from({ length: Math.floor(bytes.byteLength / 2) }, (_, i) => view.getInt16(i * 2, true) / PCM_FULL_SCALE);
}

function webAudioPlayer(context: AudioContext): SpeechPlayer {
  const sources = new Set<AudioBufferSourceNode>();
  let nextStart = 0;
  const stop = () => {
    for (const source of sources) source.stop();
    sources.clear();
    nextStart = 0;
  };
  return {
    play: (samples) =>
      new Promise((resolve) => {
        if (samples.length === 0) return resolve();
        const buffer = context.createBuffer(1, samples.length, CALL_SPEECH_SAMPLE_RATE);
        buffer.getChannelData(0).set(samples);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => {
          sources.delete(source);
          resolve();
        };
        const startAt = Math.max(context.currentTime, sources.size > 0 ? nextStart + SENTENCE_GAP_SECONDS : 0);
        sources.add(source);
        source.start(startAt);
        nextStart = startAt + buffer.duration;
      }),
    stop,
    close: stop,
  };
}

export function createBrowserSpeech() {
  let context: AudioContext | null = null;
  return {
    /** Call inside the tap that starts a call: iOS only starts audio from a user gesture. */
    unlock(): void {
      if (typeof AudioContext === "undefined") return;
      context ??= new AudioContext();
      void context.resume();
    },
    createSpeaker(callId: string, events: SpeakerEvents): CallSpeaker {
      context ??= new AudioContext();
      const synthesize = async (text: string, signal: AbortSignal) => {
        const response = await fetch("/api/voice/realtime/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId, text }), signal });
        if (!response.ok) throw new Error(`speech request failed (${response.status})`);
        return pcmToSamples(await response.arrayBuffer());
      };
      return new ExternalSpeaker({ synthesize, player: webAudioPlayer(context) }, events);
    },
  };
}
