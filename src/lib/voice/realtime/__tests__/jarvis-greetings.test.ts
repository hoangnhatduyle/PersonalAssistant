import { describe, expect, it } from "vitest";
import { pickJarvisGreeting } from "../jarvis-greetings";
import { VOICE_PERSONAS } from "../personas";

const at = (iso: string) => new Date(iso);

describe("pickJarvisGreeting", () => {
  it("greets by the user's own time of day, not the server's", () => {
    // 13:00 UTC is 08:00 in Detroit.
    expect(pickJarvisGreeting(at("2026-12-04T13:00:00Z"), "America/Detroit", () => 0)).toMatch(/morning/i);
    expect(pickJarvisGreeting(at("2026-12-04T19:00:00Z"), "America/Detroit", () => 0)).toMatch(/afternoon/i);
    expect(pickJarvisGreeting(at("2026-12-05T00:00:00Z"), "America/Detroit", () => 0)).toMatch(/evening/i);
    expect(pickJarvisGreeting(at("2026-12-04T07:00:00Z"), "America/Detroit", () => 0)).toMatch(/midnight oil|late/i);
  });

  it("varies within one time of day and always addresses the user as sir", () => {
    const lines = new Set([0, 0.3, 0.6, 0.99].map((r) => pickJarvisGreeting(at("2026-12-04T13:00:00Z"), "America/Detroit", () => r)));
    expect(lines.size).toBeGreaterThan(2);
    for (const line of lines) expect(line).toMatch(/sir/i);
  });

  it("is what the Jarvis preset opens a call with", () => {
    expect(VOICE_PERSONAS.jarvis.greeting?.(at("2026-12-04T13:00:00Z"), "America/Detroit")).toMatch(/sir/i);
    expect(VOICE_PERSONAS.classic.greeting).toBeUndefined();
  });
});
