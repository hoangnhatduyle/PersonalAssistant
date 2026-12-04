import { describe, expect, it, vi } from "vitest";
import { SpeechQueue } from "../speech-queue";

function fakeContext() {
  const starts: number[] = [];
  const stop = vi.fn();
  const context = {
    currentTime: 0,
    destination: {},
    createBuffer: (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ buffer: null, connect: () => undefined, start: (at: number) => starts.push(at), stop, onended: null }),
  };
  return { context, starts, stop, asAudioContext: context as unknown as AudioContext };
}

describe("SpeechQueue", () => {
  it("plays the first sentence at once and the next after the sentence pause", () => {
    const fake = fakeContext();
    const queue = new SpeechQueue(fake.asAudioContext);
    expect(queue.enqueue(new Float32Array(1000), 1000)).toBe(0);
    expect(queue.enqueue(new Float32Array(1000), 1000)).toBe(0);
    expect(fake.starts).toEqual([0, 1.32]);
  });

  it("reports how late a sentence is when synthesis falls behind playback", () => {
    const fake = fakeContext();
    const queue = new SpeechQueue(fake.asAudioContext);
    queue.enqueue(new Float32Array(1000), 1000);
    fake.context.currentTime = 2.32;
    expect(queue.enqueue(new Float32Array(1000), 1000)).toBe(1000);
  });

  it("stops everything queued and starts fresh afterwards", () => {
    const fake = fakeContext();
    const queue = new SpeechQueue(fake.asAudioContext);
    queue.enqueue(new Float32Array(1000), 1000);
    queue.stop();
    expect(fake.stop).toHaveBeenCalledTimes(1);
    expect(queue.remainingMs()).toBe(0);
  });
});
