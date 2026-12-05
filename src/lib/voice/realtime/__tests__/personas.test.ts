import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REALTIME_DEFAULT_VOICE } from "../constants";
import { buildToneBlock, DEFAULT_VOICE_PERSONA_ID, isVoicePersonaId, resolveVoicePersona, VOICE_PERSONA_IDS, VOICE_PERSONAS, voicePersonaSampleUrl } from "../personas";

describe("voice personas", () => {
  it("offers at least three presets, each keyed by its own id", () => {
    expect(VOICE_PERSONA_IDS.length).toBeGreaterThanOrEqual(3);
    for (const id of VOICE_PERSONA_IDS) expect(VOICE_PERSONAS[id].id).toBe(id);
  });

  it("keeps the default persona on the shipped voice with no added tone, so existing calls are unchanged", () => {
    const persona = VOICE_PERSONAS[DEFAULT_VOICE_PERSONA_ID];
    expect(persona.voice).toBe(REALTIME_DEFAULT_VOICE);
    expect(buildToneBlock(persona)).toBe("");
  });

  it("gives every other persona a tone and a voice of its own", () => {
    const others = VOICE_PERSONA_IDS.filter((id) => id !== DEFAULT_VOICE_PERSONA_ID).map((id) => VOICE_PERSONAS[id]);
    expect(new Set(others.map((p) => p.voice)).size).toBe(others.length);
    for (const persona of others) expect(buildToneBlock(persona)).toContain(persona.tone);
  });

  it("tells the model the style never changes what it does", () => {
    expect(buildToneBlock(VOICE_PERSONAS.jarvis)).toMatch(/never to what you do/i);
  });

  it("has Jarvis address the user as sir with butler stock phrases, at a measured pace", () => {
    const { tone, speed } = VOICE_PERSONAS.jarvis;
    expect(tone).toMatch(/British/);
    expect(tone).toMatch(/"sir"/);
    expect(tone).toContain("Certainly, sir.");
    expect(speed).toBe(1);
  });

  it("stops Jarvis stock phrases from claiming a change happened before it was confirmed", () => {
    expect(VOICE_PERSONAS.jarvis.tone).toMatch(/never use a phrase that implies a change has been made/i);
  });

  it("shows Jarvis many example replies, marked as style only so their facts are never repeated as the user's", () => {
    const { tone } = VOICE_PERSONAS.jarvis;
    expect(tone.match(/^User: /gm)?.length).toBeGreaterThanOrEqual(20);
    expect(tone).toMatch(/every name, time and item in them is invented/i);
    expect(tone).toMatch(/do not repeat them word for word/i);
  });

  it("never shows an example reply claiming a change before the user's yes", () => {
    const beforeYes = VOICE_PERSONAS.jarvis.tone.split("\n").filter((line) => line.startsWith("Proposal: "));
    expect(beforeYes.length).toBeGreaterThanOrEqual(4);
    for (const line of beforeYes) expect(line).toMatch(/\?$/);
  });

  it("asks Jarvis to pause naturally rather than rattle replies off", () => {
    expect(VOICE_PERSONAS.jarvis.tone).toMatch(/natural pauses/i);
  });

  it("has Jarvis acknowledge a question in varied ways before looking, without opening every reply that way", () => {
    const { tone } = VOICE_PERSONAS.jarvis;
    expect(tone).toContain("Let me take a look, sir.");
    expect(tone).toMatch(/before (any|every) tool call/i);
    expect(tone).toMatch(/small talk[^.]*no opener/i);
  });

  it("keeps signature lines rare", () => {
    expect(VOICE_PERSONAS.jarvis.tone).toMatch(/at most once in a call/i);
    expect(VOICE_PERSONAS.jarvis.tone).toContain("For you, sir, always.");
  });

  it("only ever shows 'Consider it done' after the confirmed change", () => {
    const [beforeConfirmed] = VOICE_PERSONAS.jarvis.tone.split("Changes, only after the confirm result");
    expect(beforeConfirmed.split("\n").filter((line) => /^(You|Proposal): .*consider it done/i.test(line))).toEqual([]);
  });

  it("falls back to the default for an unknown, null or undefined id", () => {
    for (const bad of ["pirate", null, undefined, 3]) expect(resolveVoicePersona(bad).id).toBe(DEFAULT_VOICE_PERSONA_ID);
    expect(resolveVoicePersona("coach").id).toBe("coach");
  });

  it("has a generated preview clip on disk for every preset, so the Settings Play button never 404s", () => {
    for (const id of VOICE_PERSONA_IDS) {
      expect(existsSync(path.join(process.cwd(), "public", voicePersonaSampleUrl(id)))).toBe(true);
    }
  });

  it("recognises only real ids", () => {
    expect(isVoicePersonaId("calm")).toBe(true);
    expect(isVoicePersonaId("nope")).toBe(false);
  });
});
