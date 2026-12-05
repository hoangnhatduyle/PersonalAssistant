import { describe, expect, it } from "vitest";
import { CONVERSATION_SYSTEM_PROMPT } from "@/lib/voice/conversation-core";
import { classifyYesNo } from "@/lib/voice/yes-no";
import { pickJarvisGreeting } from "../jarvis-greetings";
import { VOICE_PERSONAS } from "../personas";
import { buildSessionConfig } from "../session-config";

describe("the assistant is Arthur", () => {
  it("knows its name in every voice and on both the call and push-to-talk prompts", () => {
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/your name is Arthur/i);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/never talk about Arthur as someone else/i);
  });

  it("labels the former Jarvis preset Arthur, keeping its saved id", () => {
    expect(VOICE_PERSONAS.jarvis.id).toBe("jarvis");
    expect(VOICE_PERSONAS.jarvis.label).toBe("Arthur");
    expect(VOICE_PERSONAS.jarvis.tone).not.toMatch(/J\.A\.R\.V\.I\.S/);
    expect(VOICE_PERSONAS.jarvis.tone).toContain("Arthur, sir.");
  });

  it("introduces itself by name in some greetings, not all", () => {
    const lines = [0, 0.2, 0.4, 0.6, 0.8, 0.99].map((r) => pickJarvisGreeting(new Date("2026-12-04T13:00:00Z"), "America/Detroit", () => r));
    const named = lines.filter((line) => line.includes("Arthur"));
    expect(named.length).toBeGreaterThan(0);
    expect(named.length).toBeLessThan(lines.length / 2);
  });

  it("tells the call's transcription to expect the name, without words that could read as a yes or no", () => {
    const transcription = buildSessionConfig({ instructions: "x" }).audio?.input?.transcription;
    expect(transcription?.prompt).toContain("Arthur");
    expect(classifyYesNo(transcription?.prompt ?? "")).toBeNull();
  });

  it("still hears a yes said with the name", () => {
    expect(classifyYesNo("Yes, Arthur.")).toBe("yes");
    expect(classifyYesNo("No, Arthur.")).toBe("no");
  });
});
