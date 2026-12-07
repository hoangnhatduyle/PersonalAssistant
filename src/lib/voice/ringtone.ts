/**
 * Arthur's own ringtone: a rising bell figure with a soft echo, and a tighter,
 * higher one for urgent calls. Generated in code and played through <audio>,
 * for the same reasons as ringback.ts.
 */
const SAMPLE_RATE = 16000;
const NOTE_SECONDS = 0.55;
const ECHO_SECONDS = 0.24;
const ECHO_LEVEL = 0.3;
const ATTACK_SECONDS = 0.015;
const AMPLITUDE = 0.22;
const MAX_RING_SECONDS = 30;
const WAV_HEADER_BYTES = 44;

type Note = readonly [hertz: number, atSeconds: number];
const CALM: { loopSeconds: number; notes: readonly Note[] } = {
  loopSeconds: 2.6,
  notes: [[587, 0], [880, 0.16], [740, 0.32], [1175, 0.48], [880, 0.9], [1319, 1.08]],
};
const URGENT: typeof CALM = {
  loopSeconds: 1.7,
  notes: [[880, 0], [1175, 0.11], [1397, 0.22], [1760, 0.33], [880, 0.62], [1175, 0.73], [1397, 0.84], [1760, 0.95]],
};

export function buildRingtoneWav(urgent: boolean): Uint8Array {
  const { loopSeconds, notes } = urgent ? URGENT : CALM;
  const total = Math.round(loopSeconds * SAMPLE_RATE);
  const mix = new Float32Array(total);
  for (const [echoAt, level] of [[0, 1], [ECHO_SECONDS, ECHO_LEVEL]]) {
    for (const [hertz, at] of notes) {
      const start = Math.round((at + echoAt) * SAMPLE_RATE);
      for (let i = 0; i < NOTE_SECONDS * SAMPLE_RATE; i += 1) {
        const t = i / SAMPLE_RATE;
        const envelope = Math.min(1, t / ATTACK_SECONDS) * Math.exp(-t * 7);
        const tone = Math.sin(2 * Math.PI * hertz * t) + 0.28 * Math.sin(4 * Math.PI * hertz * t);
        // A note running past the end carries into the start, so the loop has no seam.
        mix[(start + i) % total] += tone * envelope * level * AMPLITUDE;
      }
    }
  }

  const wav = new Uint8Array(WAV_HEADER_BYTES + total * 2);
  const view = new DataView(wav.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) wav[offset + i] = value.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, wav.byteLength - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, total * 2, true);
  mix.forEach((sample, i) => view.setInt16(WAV_HEADER_BYTES + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true));
  return wav;
}

export interface Ringtone {
  /** False when the browser refused to play without a tap. */
  started: Promise<boolean>;
  stop: () => void;
}

export function startRingtone(urgent: boolean): Ringtone {
  const url = URL.createObjectURL(new Blob([buildRingtoneWav(urgent) as BlobPart], { type: "audio/wav" }));
  const audio = new Audio(url);
  audio.loop = true;
  audio.setAttribute("playsinline", "true");
  const started = Promise.resolve(audio.play()).then(
    () => true,
    () => false,
  );

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(safetyTimer);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  };
  const safetyTimer = setTimeout(stop, MAX_RING_SECONDS * 1000);
  return { started, stop };
}
