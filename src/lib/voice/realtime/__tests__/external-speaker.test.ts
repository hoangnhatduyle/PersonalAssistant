import { describe, expect, it, vi } from "vitest";
import { ExternalSpeaker, type SpeechPlayer } from "../external-speaker";

function rig(options: { fail?: boolean } = {}) {
  const spoken: string[] = [];
  const ends: Array<() => void> = [];
  const player: SpeechPlayer = { play: vi.fn(() => new Promise<void>((resolve) => void ends.push(resolve))), stop: vi.fn(), close: vi.fn() };
  const synthesize = vi.fn(async (text: string) => {
    spoken.push(text);
    if (options.fail) throw new Error("no credits");
    return new Float32Array(4);
  });
  const events = { onStart: vi.fn(), onDrained: vi.fn() };
  const speaker = new ExternalSpeaker({ synthesize, player }, events);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const finishPlayback = async () => {
    ends.splice(0).forEach((end) => end());
    await settle();
  };
  return { speaker, player, spoken, events, settle, finishPlayback };
}

describe("ExternalSpeaker", () => {
  it("speaks each sentence as soon as it is complete, in order, and the tail when the response ends", async () => {
    const r = rig();
    r.speaker.beginResponse();
    r.speaker.push("Certainly, sir. Two dead");
    await r.settle();
    expect(r.spoken).toEqual(["Certainly, sir."]);
    r.speaker.push("lines tomorrow");
    r.speaker.endResponse();
    await r.settle();
    expect(r.spoken).toEqual(["Certainly, sir.", "Two deadlines tomorrow"]);
    expect(r.events.onStart).toHaveBeenCalledTimes(1);
  });

  it("reports drained only after the response is over and everything has played", async () => {
    const r = rig();
    r.speaker.beginResponse();
    r.speaker.push("One. ");
    await r.settle();
    await r.finishPlayback();
    expect(r.events.onDrained).not.toHaveBeenCalled();
    r.speaker.endResponse();
    expect(r.events.onDrained).toHaveBeenCalledWith(true);
  });

  it("stays silent for a response with no text", async () => {
    const r = rig();
    r.speaker.beginResponse();
    r.speaker.endResponse();
    await r.settle();
    expect(r.events.onDrained).not.toHaveBeenCalled();
  });

  it("stops at once when interrupted and ignores the cancelled response's leftovers", async () => {
    const r = rig();
    r.speaker.beginResponse();
    r.speaker.push("One. Two. ");
    expect(r.speaker.isBusy()).toBe(true);
    r.speaker.stop();
    r.speaker.push("Three. ");
    r.speaker.endResponse();
    await r.settle();
    expect(r.player.stop).toHaveBeenCalled();
    expect(r.player.play).not.toHaveBeenCalled();
    expect(r.events.onDrained).not.toHaveBeenCalled();
    expect(r.speaker.isBusy()).toBe(false);
  });

  it("reports that nothing was heard when synthesis fails", async () => {
    const r = rig({ fail: true });
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    r.speaker.beginResponse();
    r.speaker.push("One. ");
    r.speaker.endResponse();
    await r.settle();
    expect(r.events.onDrained).toHaveBeenCalledWith(false);
    warn.mockRestore();
  });
});
