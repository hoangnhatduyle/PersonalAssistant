import { describe, expect, it } from "vitest";
import { ABOUT_CONTEXT_MAX_CHARS, measureAboutContext } from "@/lib/about/context-budget";
import type { AboutEntry } from "@/lib/about/types";

const entry = (id: string, overrides: Partial<AboutEntry> = {}): AboutEntry => ({
  id,
  user_id: "user",
  category: "personal",
  status: "current",
  title: `Entry ${id}`,
  details: "short",
  start_date: null,
  end_date: null,
  gpa: null,
  use_in_assistant: true,
  source: "manual",
  deleted_at: null,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  tasks: [],
  ...overrides,
});

describe("measureAboutContext", () => {
  it("counts only current and planned entries that are switched on", () => {
    const alone = measureAboutContext([entry("1")]);
    const withOthers = measureAboutContext([entry("1"), entry("2", { status: "past" }), entry("3", { use_in_assistant: false })]);
    expect(withOthers).toEqual(alone);
    expect(alone.usedChars).toBe(JSON.stringify(alone.entries).length);
  });

  it("counts nothing when nothing is sent", () => {
    expect(measureAboutContext([])).toEqual({ entries: [], truncated: false, usedChars: 0, titleOnly: [], leftOut: [] });
  });

  it("reports the full size needed and names what had to give", () => {
    const big = Array.from({ length: 8 }, (_, index) => entry(String(index), { details: "x".repeat(1000) }));
    const result = measureAboutContext(big);
    expect(result.usedChars).toBeGreaterThan(ABOUT_CONTEXT_MAX_CHARS);
    expect(result.truncated).toBe(true);
    expect(result.titleOnly.length).toBeGreaterThan(0);
    expect(result.titleOnly).toContain("Entry 7");
  });

  it("puts how to talk to me first, then what is current, then plans", () => {
    const result = measureAboutContext([entry("plan", { status: "planned" }), entry("now"), entry("talk", { category: "preference" })]);
    expect(result.entries.map((item) => item.id)).toEqual(["talk", "now", "plan"]);
  });
});
