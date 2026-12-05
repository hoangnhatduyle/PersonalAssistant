/**
 * Speaks a call reply that arrives as streaming text: each sentence is
 * synthesized as soon as it is complete and played in order. No browser
 * globals; synthesis and playback are injected (see browser-speech.ts).
 */
export interface SpeechPlayer {
  /** Queues audio after anything already queued; resolves when it has finished playing. */
  play(samples: Float32Array): Promise<void>;
  stop(): void;
  close(): void;
}

export interface SpeakerEvents {
  /** The first audio of a reply is starting. */
  onStart(): void;
  /** The reply is complete and nothing is left to play; `heard` is false if none of it could be played. */
  onDrained(heard: boolean): void;
}

export interface CallSpeaker {
  beginResponse(): void;
  push(delta: string): void;
  endResponse(): void;
  /** True while there is speech being fetched or played. */
  isBusy(): boolean;
  stop(): void;
  close(): void;
}

interface SpeakerDeps {
  synthesize: (text: string, signal: AbortSignal) => Promise<Float32Array>;
  player: SpeechPlayer;
}

const COMPLETE_SENTENCE = /^([\s\S]*?[.!?…])\s+([\s\S]*)$/;

export class ExternalSpeaker implements CallSpeaker {
  private buffer = "";
  private accepting = false;
  private responseOpen = false;
  private outstanding = 0;
  private started = false;
  private heard = false;
  private queued = false;
  private chain: Promise<void> = Promise.resolve();
  private abort = new AbortController();

  constructor(
    private readonly deps: SpeakerDeps,
    private readonly events: SpeakerEvents,
  ) {}

  beginResponse(): void {
    this.accepting = true;
    this.responseOpen = true;
  }

  push(delta: string): void {
    if (!this.accepting) return;
    this.buffer += delta;
    for (let match = COMPLETE_SENTENCE.exec(this.buffer); match; match = COMPLETE_SENTENCE.exec(this.buffer)) {
      this.buffer = match[2];
      this.say(match[1]);
    }
  }

  endResponse(): void {
    if (!this.accepting) return;
    const tail = this.buffer;
    this.buffer = "";
    this.say(tail);
    this.accepting = false;
    this.responseOpen = false;
    this.checkDrained();
  }

  isBusy(): boolean {
    return this.outstanding > 0;
  }

  stop(): void {
    this.abort.abort();
    this.abort = new AbortController();
    this.deps.player.stop();
    this.chain = Promise.resolve();
    this.buffer = "";
    this.accepting = this.responseOpen = this.started = this.heard = this.queued = false;
    this.outstanding = 0;
  }

  close(): void {
    this.stop();
    this.deps.player.close();
  }

  private say(text: string): void {
    const sentence = text.trim();
    if (!sentence) return;
    const { signal } = this.abort;
    this.outstanding += 1;
    this.queued = true;
    // Fetch right away, but queue for playback strictly in order.
    const audio = this.deps.synthesize(sentence, signal);
    audio.catch(() => undefined);
    this.chain = this.chain.then(async () => {
      try {
        const samples = await audio;
        if (signal.aborted) return;
        const finished = this.deps.player.play(samples);
        this.heard = true;
        if (!this.started) {
          this.started = true;
          this.events.onStart();
        }
        void finished.then(() => this.settle(signal));
      } catch (error) {
        if (signal.aborted) return;
        console.error("[voice call] speech failed", error);
        this.settle(signal);
      }
    });
  }

  private settle(signal: AbortSignal): void {
    if (signal.aborted) return;
    this.outstanding -= 1;
    this.checkDrained();
  }

  private checkDrained(): void {
    if (!this.queued || this.responseOpen || this.outstanding > 0) return;
    const heard = this.heard;
    this.queued = this.started = this.heard = false;
    this.events.onDrained(heard);
  }
}
