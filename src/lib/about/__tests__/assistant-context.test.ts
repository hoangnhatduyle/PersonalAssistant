import { describe, expect, it } from "vitest";
import { ABOUT_CONTEXT_MAX_CHARS, fitToBudget, type AboutContextEntry } from "@/lib/about/assistant-context";

const entry = (id: string, details: string): AboutContextEntry => ({ id, category: "personal", status: "current", title: `Entry ${id}`, details });

describe("fitToBudget", () => {
  it("keeps everything that fits and says nothing was cut", () => {
    const entries = [entry("1", "short"), entry("2", "short")];
    expect(fitToBudget(entries, ABOUT_CONTEXT_MAX_CHARS)).toEqual({ entries, truncated: false });
  });

  it("stays within the budget and says so when something had to give", () => {
    const entries = Array.from({ length: 10 }, (_, index) => entry(String(index), "x".repeat(1000)));
    const result = fitToBudget(entries, ABOUT_CONTEXT_MAX_CHARS);
    expect(result.truncated).toBe(true);
    expect(JSON.stringify(result.entries).length).toBeLessThanOrEqual(ABOUT_CONTEXT_MAX_CHARS);
  });

  it("keeps a title without its details before dropping the entry", () => {
    const result = fitToBudget([entry("1", "x".repeat(500))], 200);
    expect(result.entries).toEqual([{ id: "1", category: "personal", status: "current", title: "Entry 1" }]);
    expect(result.truncated).toBe(true);
  });
});
