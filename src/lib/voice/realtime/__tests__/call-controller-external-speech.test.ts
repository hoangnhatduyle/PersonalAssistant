import { describe, expect, it, vi } from "vitest";
import { CallController, type CallControllerDeps } from "../call-controller";
import type { SpeakerEvents } from "../external-speaker";

async function rig(options: { greet?: boolean; greeting?: string } = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const dc = { readyState: "open", send: (raw: string) => void sent.push(JSON.parse(raw)), close: () => undefined, onopen: null as null | (() => void), onerror: null, onmessage: null as null | ((e: { data: string }) => void) };
  const pc = { addTrack: () => undefined, createDataChannel: () => dc, createOffer: async () => ({ sdp: "o" }), setLocalDescription: async () => undefined, setRemoteDescription: async () => queueMicrotask(() => dc.onopen?.()), close: () => undefined };
  let events!: SpeakerEvents;
  let busy = false;
  const speaker = { beginResponse: vi.fn(), push: vi.fn(), endResponse: vi.fn(), stop: vi.fn(() => void (busy = false)), close: vi.fn(), isBusy: () => busy };
  const createSpeaker = vi.fn((_callId: string, e: SpeakerEvents) => {
    events = e;
    return speaker;
  });
  const deps: CallControllerDeps = {
    fetch: vi.fn(async () => ({ ok: true, status: 200, text: async () => "a", json: async () => ({ success: true, data: { clientSecret: "s", callId: "c1", maxSeconds: 300, externalSpeech: true, greeting: options.greeting } }) })) as unknown as typeof fetch,
    getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [] }) as unknown as MediaStream,
    createPeerConnection: () => pc as unknown as RTCPeerConnection,
    createAudioElement: () => ({ play: async () => undefined }) as unknown as HTMLAudioElement,
    unlockAudio: () => undefined,
    createSpeaker,
  };
  const controller = new CallController(deps, { greet: options.greet ?? false });
  await controller.start();
  const receive = (event: Record<string, unknown>) => dc.onmessage?.({ data: JSON.stringify(event) });
  return { sent, controller, speaker, createSpeaker, receive, events: () => events, setBusy: (v: boolean) => void (busy = v) };
}

describe("CallController with an external voice", () => {
  it("feeds the reply text to the speaker and shows it as the assistant's line", async () => {
    const r = await rig();
    expect(r.createSpeaker).toHaveBeenCalledWith("c1", expect.anything());
    r.receive({ type: "response.created" });
    r.receive({ type: "response.output_text.delta", delta: "Yes, " });
    r.receive({ type: "response.output_text.done", text: "Yes, sir." });
    r.receive({ type: "response.done", response: { output: [] } });
    expect(r.speaker.beginResponse).toHaveBeenCalled();
    expect(r.speaker.push).toHaveBeenCalledWith("Yes, ");
    expect(r.speaker.endResponse).toHaveBeenCalled();
    expect(r.controller.getSnapshot().assistantLine).toBe("Yes, sir.");
    r.controller.end("user");
  });

  it("follows the speaker for the speaking and listening states", async () => {
    const r = await rig();
    r.events().onStart();
    expect(r.controller.getSnapshot().activity).toBe("speaking");
    r.events().onDrained(true);
    expect(r.controller.getSnapshot().activity).toBe("listening");
    r.controller.end("user");
    expect(r.speaker.close).toHaveBeenCalled();
  });

  it("silences the speaker when the user talks over it", async () => {
    const r = await rig();
    r.setBusy(true);
    r.receive({ type: "input_audio_buffer.speech_started" });
    expect(r.speaker.stop).toHaveBeenCalled();
    r.controller.end("user");
  });
});

describe("CallController greeting", () => {
  it("opens with the preset's own line when the session provides one", async () => {
    const r = await rig({ greet: true, greeting: "At your service, sir." });
    const [first] = r.sent.filter((event) => event.type === "response.create");
    expect(JSON.stringify(first)).toContain("At your service, sir.");
    r.controller.end("user");
  });

  it("keeps the default hello otherwise", async () => {
    const r = await rig({ greet: true });
    expect(JSON.stringify(r.sent[0])).toContain("Hi, I'm here.");
    r.controller.end("user");
  });
});
