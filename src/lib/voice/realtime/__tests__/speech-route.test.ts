import { beforeEach, describe, expect, it, vi } from "vitest";

const found = vi.hoisted(() => ({ call: null as { id: string } | null, enabled: true }));
const synthesize = vi.hoisted(() => vi.fn(async () => ({ audio: Buffer.from([1, 2]), provider: "elevenlabs" })));
vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedContext: async () => {
    const query = { select: () => query, eq: () => query, is: () => query, gte: () => query, maybeSingle: async () => ({ data: found.call, error: null }) };
    return { supabase: { from: () => query }, user: { id: "u" } };
  },
}));
vi.mock("@/lib/voice/realtime/external-voice", async (original) => ({ ...(await original<object>()), usesExternalVoice: () => found.enabled }));
vi.mock("@/lib/voice/realtime/synthesize-speech", () => ({ synthesizeCallSpeech: synthesize }));

import { POST } from "@/app/api/voice/realtime/speech/route";

const post = (body: unknown) => POST(new Request("http://x/api/voice/realtime/speech", { method: "POST", body: JSON.stringify(body) }));
const callId = "aaaaaaaa-1111-4111-8111-111111111111";

describe("POST /api/voice/realtime/speech", () => {
  beforeEach(() => {
    found.call = { id: callId };
    found.enabled = true;
    synthesize.mockClear();
  });

  it("returns audio for the caller's open call", async () => {
    const response = await post({ callId, text: "Yes, sir." });
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Speech-Provider")).toBe("elevenlabs");
  });

  it("never spends credits without an open call, with the switch off, or on oversized text", async () => {
    found.call = null;
    expect((await post({ callId, text: "Hi" })).status).toBe(404);
    found.call = { id: callId };
    found.enabled = false;
    expect((await post({ callId, text: "Hi" })).status).toBe(404);
    found.enabled = true;
    expect((await post({ callId, text: "x".repeat(601) })).status).toBe(400);
    expect(synthesize).not.toHaveBeenCalled();
  });
});
