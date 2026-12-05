import { describe, expect, it } from "vitest";
import { ARTHUR_PERSONA, buildToneBlock } from "../personas";

describe("the one voice: Arthur", () => {
  it("keeps the saved id jarvis, so the external-voice switch and old rows still line up", () => {
    expect(ARTHUR_PERSONA.id).toBe("jarvis");
    expect(ARTHUR_PERSONA.voice).toBe("cedar");
  });

  it("puts the whole tone in the call instructions", () => {
    expect(buildToneBlock(ARTHUR_PERSONA)).toContain(ARTHUR_PERSONA.tone);
  });

  it("tells the model the style never changes what it does", () => {
    expect(buildToneBlock(ARTHUR_PERSONA)).toMatch(/never to what you do/i);
  });

  it("has Jarvis address the user as sir with butler stock phrases, at a measured pace", () => {
    const { tone, speed } = ARTHUR_PERSONA;
    expect(tone).toMatch(/British/);
    expect(tone).toMatch(/"sir"/);
    expect(tone).toContain("Certainly, sir.");
    expect(speed).toBe(1);
  });

  it("stops Jarvis stock phrases from claiming a change happened before it was confirmed", () => {
    expect(ARTHUR_PERSONA.tone).toMatch(/never use a phrase that implies a change has been made/i);
  });

  it("shows Jarvis many example replies, marked as style only so their facts are never repeated as the user's", () => {
    const { tone } = ARTHUR_PERSONA;
    expect(tone.match(/^User: /gm)?.length).toBeGreaterThanOrEqual(20);
    expect(tone).toMatch(/every name, time and item in them is invented/i);
    expect(tone).toMatch(/do not repeat them word for word/i);
  });

  it("never shows an example reply claiming a change before the user's yes", () => {
    const beforeYes = ARTHUR_PERSONA.tone.split("\n").filter((line) => line.startsWith("Proposal: "));
    expect(beforeYes.length).toBeGreaterThanOrEqual(4);
    for (const line of beforeYes) expect(line).toMatch(/\?$/);
  });

  it("asks Jarvis to pause naturally rather than rattle replies off", () => {
    expect(ARTHUR_PERSONA.tone).toMatch(/natural pauses/i);
  });

  it("has Jarvis acknowledge a question in varied ways before looking, without opening every reply that way", () => {
    const { tone } = ARTHUR_PERSONA;
    expect(tone).toContain("Let me take a look, sir.");
    expect(tone).toMatch(/before (any|every) tool call/i);
    expect(tone).toMatch(/small talk[^.]*no opener/i);
  });

  it("keeps signature lines rare", () => {
    expect(ARTHUR_PERSONA.tone).toMatch(/at most once in a call/i);
    expect(ARTHUR_PERSONA.tone).toContain("For you, sir, always.");
  });

  it("only ever shows 'Consider it done' after the confirmed change", () => {
    const [beforeConfirmed] = ARTHUR_PERSONA.tone.split("Changes, only after the confirm result");
    expect(beforeConfirmed.split("\n").filter((line) => /^(You|Proposal): .*consider it done/i.test(line))).toEqual([]);
  });
});
