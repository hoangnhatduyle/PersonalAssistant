import { describe, expect, it } from "vitest";
import { fillTemplate, pickPhrase, pluralDays } from "@/lib/assistant/phrasing";

describe("fillTemplate", () => {
  it("plugs each value in, and leaves an unknown placeholder visible rather than dropping it", () => {
    expect(fillTemplate("{title} is {n} days out, {missing}", { title: "Essay", n: 3 })).toBe("Essay is 3 days out, {missing}");
  });
});

describe("pickPhrase", () => {
  const pool = ["A {x}", "B {x}", "C {x}", "D {x}"];

  it("gives the same line for the same seed", () => {
    expect(pickPhrase(pool, "item-1:2026-12-06", { x: 1 })).toBe(pickPhrase(pool, "item-1:2026-12-06", { x: 1 }));
  });

  it("spreads different seeds across the pool", () => {
    const picked = new Set(Array.from({ length: 40 }, (_, index) => pickPhrase(pool, `item-${index}`, { x: 1 })));
    expect(picked.size).toBe(pool.length);
  });

  it("returns an empty string for an empty pool", () => {
    expect(pickPhrase([], "seed", {})).toBe("");
  });
});

describe("pluralDays", () => {
  it.each([
    [1, "1 day"],
    [3, "3 days"],
  ])("says %i as %s", (count, expected) => expect(pluralDays(count)).toBe(expected));
});
