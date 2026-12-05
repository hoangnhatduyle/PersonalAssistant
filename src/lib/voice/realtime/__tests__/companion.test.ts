import { describe, expect, it, vi } from "vitest";
import { COMPANION_MANNER, COMPANION_REPLY_MAX_WORDS } from "../companion";
import { ARTHUR_PERSONA, buildToneBlock } from "../personas";

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" }, requireEnv: (name: string) => `fake-${name}` }));

const { REALTIME_ADAPTATION } = await import("../instructions");

describe("companion manner", () => {
  it("is part of the Arthur voice only", () => {
    expect(buildToneBlock(ARTHUR_PERSONA)).toContain(COMPANION_MANNER);
  });

  it("reacts to news with one real detail and one question before any advice", () => {
    expect(COMPANION_MANNER).toMatch(/one real detail/i);
    expect(COMPANION_MANNER).toMatch(/exactly one question/i);
    expect(COMPANION_MANNER).toMatch(/at most one opinion or suggestion/i);
  });

  it("drops the wit when the user is upset and never turns a remark into a task", () => {
    expect(COMPANION_MANNER).toMatch(/upset[^.]*no wit/i);
    expect(COMPANION_MANNER).toMatch(/do not propose a change/i);
  });

  it("forbids invented memories and early congratulations", () => {
    expect(COMPANION_MANNER).toMatch(/never invent/i);
    expect(COMPANION_MANNER).toMatch(/still open/i);
  });

  it("allows a longer reply for news, and the call rules make room for it", () => {
    expect(COMPANION_MANNER).toContain(`${COMPANION_REPLY_MAX_WORDS} words`);
    expect(REALTIME_ADAPTATION).toMatch(/unless your speaking style allows longer/i);
  });

  it("gives invented examples of reacting to news", () => {
    expect(ARTHUR_PERSONA.tone).toContain("Sharing news");
  });
});
