/**
 * Pacing for the on-device George voice: whole sentences are synthesized, and
 * only silence is added, so no word is stretched. Timings are the clip the user
 * picked ("subtle-plus").
 */
export const SENTENCE_PAUSE_MS = 320;
export const COMMA_PAUSE_MS = 110;

/** Below this absolute sample value the audio counts as silence. */
const SILENCE_LEVEL = 0.006;
/** A quiet stretch at least this long is a spoken break rather than a consonant. */
const MIN_BREAK_MS = 110;
const LEAD_IN_MS = 20;
const TAIL_MS = 50;

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

const isLoud = (value: number) => Math.abs(value) > SILENCE_LEVEL;
const toSamples = (ms: number, rate: number) => Math.round((rate * ms) / 1000);

function trimPadding(samples: Float32Array, rate: number): Float32Array {
  const first = samples.findIndex(isLoud);
  if (first < 0) return new Float32Array(0);
  const last = samples.findLastIndex(isLoud);
  return samples.subarray(Math.max(0, first - toSamples(LEAD_IN_MS, rate)), Math.min(samples.length, last + 1 + toSamples(TAIL_MS, rate)));
}

/** Midpoints of the spoken breaks inside a sentence. */
function findBreaks(samples: Float32Array, rate: number): number[] {
  const breaks: number[] = [];
  let start = -1;
  samples.forEach((value, index) => {
    if (!isLoud(value)) {
      if (start < 0) start = index;
      return;
    }
    if (start >= 0 && index - start >= toSamples(MIN_BREAK_MS, rate)) breaks.push((start + index) >> 1);
    start = -1;
  });
  return breaks;
}

/** A new buffer: padding trimmed and, if the sentence has a comma, its spoken breaks lengthened. */
export function shapeSentence(samples: Float32Array, rate: number, text: string): Float32Array {
  const trimmed = trimPadding(samples, rate);
  const breaks = text.includes(",") ? findBreaks(trimmed, rate) : [];
  const extra = toSamples(COMMA_PAUSE_MS, rate);
  const shaped = new Float32Array(trimmed.length + breaks.length * extra);
  let from = 0;
  let to = 0;
  for (const at of breaks) {
    shaped.set(trimmed.subarray(from, at), to);
    to += at - from + extra;
    from = at;
  }
  shaped.set(trimmed.subarray(from), to);
  return shaped;
}
