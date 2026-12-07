/**
 * Arthur coming online, timed to the launch animation: a rising sweep while the
 * rings draw, a soft chord as his portrait sharpens, three sparks on the words.
 */
import { encodeWav } from "@/lib/voice/wav";

const SAMPLE_RATE = 22050;
const SECONDS = 2.4;
const TAU = 2 * Math.PI;

export function buildLaunchWav(): Uint8Array {
  const mix = new Float32Array(Math.round(SECONDS * SAMPLE_RATE));
  const add = (at: number, length: number, wave: (t: number) => number) => {
    const start = Math.round(at * SAMPLE_RATE);
    for (let i = 0; i < length * SAMPLE_RATE && start + i < mix.length; i += 1) mix[start + i] += wave(i / SAMPLE_RATE);
  };

  // Sweep from 110 Hz up two and a half octaves, swelling as it climbs.
  add(0, 0.75, (t) => Math.sin(TAU * (110 * t + 340 * t * t)) * 0.22 * Math.sin((Math.PI * t) / 0.75));
  add(0.55, 0.5, (t) => Math.sin(TAU * 73 * t) * 0.35 * Math.exp(-t * 9));
  for (const hertz of [294, 440, 587, 740]) {
    add(0.6, 1.8, (t) => (Math.sin(TAU * hertz * t) + 0.2 * Math.sin(TAU * hertz * 2.003 * t)) * 0.09 * Math.min(1, t / 0.08) * Math.exp(-t * 2.2));
  }
  for (const [at, hertz] of [[1.1, 1175], [1.25, 1480], [1.42, 1760]]) {
    add(at, 0.5, (t) => Math.sin(TAU * hertz * t) * 0.1 * Math.min(1, t / 0.005) * Math.exp(-t * 11));
  }
  return encodeWav(mix, SAMPLE_RATE);
}

/**
 * Plays it if the browser allows sound without a tap (an installed desktop or
 * Android app usually does, iPhone does not). Returns a function that stops it.
 */
export function playLaunchSound(): () => void {
  const url = URL.createObjectURL(new Blob([buildLaunchWav() as BlobPart], { type: "audio/wav" }));
  const audio = new Audio(url);
  audio.volume = 0.6;
  const release = () => URL.revokeObjectURL(url);
  audio.addEventListener("ended", release);
  void Promise.resolve(audio.play()).catch(release);
  return () => {
    audio.pause();
    release();
  };
}
