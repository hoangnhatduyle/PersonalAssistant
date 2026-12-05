import { beforeEach, describe, expect, it, vi } from "vitest";

const eleven = vi.hoisted(() => vi.fn());
const openai = vi.hoisted(() => vi.fn());
vi.mock("@elevenlabs/elevenlabs-js", () => ({ ElevenLabsClient: class { textToSpeech = { convert: eleven }; } }));
vi.mock("openai", () => ({ default: class { audio = { speech: { create: openai } }; } }));
vi.mock("@/lib/env", () => ({ requireEnv: () => "key" }));

import { synthesizeCallSpeech } from "../synthesize-speech";

describe("synthesizeCallSpeech", () => {
  beforeEach(() => {
    eleven.mockReset();
    openai.mockReset();
  });

  it("speaks with ElevenLabs when it works", async () => {
    eleven.mockResolvedValue(new Response(new Uint8Array([1, 2])).body);
    const speech = await synthesizeCallSpeech("Yes, sir.");
    expect(speech.provider).toBe("elevenlabs");
    expect(openai).not.toHaveBeenCalled();
  });

  it("falls back to the cedar voice when ElevenLabs fails, e.g. out of credits", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    eleven.mockRejectedValue(new Error("quota_exceeded"));
    openai.mockResolvedValue(new Response(new Uint8Array([3, 4])));
    const speech = await synthesizeCallSpeech("Yes, sir.");
    expect(speech.provider).toBe("openai");
    expect(openai).toHaveBeenCalledWith(expect.objectContaining({ voice: "cedar", response_format: "pcm" }));
    log.mockRestore();
  });
});
