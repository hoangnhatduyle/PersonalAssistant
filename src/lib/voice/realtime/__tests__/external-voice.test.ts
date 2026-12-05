import { describe, expect, it } from "vitest";
import { usesExternalVoice } from "../external-voice";
import { buildSessionConfig } from "../session-config";

describe("external call voice switch", () => {
  const on = { REALTIME_JARVIS_VOICE: "elevenlabs", ELEVENLABS_API_KEY: "k" };

  it("is on only for Jarvis, when switched on and a key exists", () => {
    expect(usesExternalVoice("jarvis", on)).toBe(true);
    expect(usesExternalVoice("classic", on)).toBe(false);
    expect(usesExternalVoice("jarvis", { ELEVENLABS_API_KEY: "k" })).toBe(false);
    expect(usesExternalVoice("jarvis", { REALTIME_JARVIS_VOICE: "elevenlabs" })).toBe(false);
  });

  it("asks OpenAI for text only, still listening and interruptible", () => {
    const config = buildSessionConfig({ instructions: "x", voice: "cedar", externalSpeech: true });
    expect(config.output_modalities).toEqual(["text"]);
    expect(config.audio?.output).toBeUndefined();
    expect(config.audio?.input?.turn_detection).toMatchObject({ interrupt_response: true });
  });

  it("leaves a normal call speaking audio", () => {
    expect(buildSessionConfig({ instructions: "x", voice: "cedar" }).output_modalities).toEqual(["audio"]);
  });
});
