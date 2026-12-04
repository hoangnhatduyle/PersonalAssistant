import { SENTENCE_PAUSE_MS } from "./pauses";

/** Plays synthesized sentences back to back, with the sentence pause between them. */
export class SpeechQueue {
  private nextStart = 0;
  private readonly sources = new Set<AudioBufferSourceNode>();

  constructor(private readonly context: AudioContext) {}

  /** Returns how late, in ms, this sentence is compared with the intended pause (0 = on time). */
  enqueue(samples: Float32Array, rate: number): number {
    if (samples.length === 0) return 0;
    const buffer = this.context.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => this.sources.delete(source);

    const isFirst = this.nextStart === 0;
    const due = isFirst ? this.context.currentTime : this.nextStart + SENTENCE_PAUSE_MS / 1000;
    const startAt = Math.max(due, this.context.currentTime);
    source.start(startAt);
    this.sources.add(source);
    this.nextStart = startAt + buffer.duration;
    return Math.round((startAt - due) * 1000);
  }

  /** Milliseconds until everything queued has played. */
  remainingMs(): number {
    return Math.max(0, (this.nextStart - this.context.currentTime) * 1000);
  }

  stop(): void {
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.nextStart = 0;
  }
}
