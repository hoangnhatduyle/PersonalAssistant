import { describe, expect, it } from "vitest";
import { extendWindowForSlots } from "@/lib/assistant/study-slots";

const grid = { windowStart: 420, windowEnd: 1140, hourMarks: [420, 480], days: [] as string[] };
const slot = (startMinutes: number) => ({ key: "k", deadlineId: "d", title: "t", date: "2026-12-07", startMinutes, durationMinutes: 90 });

describe("extendWindowForSlots", () => {
  it("leaves the grid alone when every block already fits", () => {
    expect(extendWindowForSlots(grid, [slot(9 * 60)])).toBe(grid);
    expect(extendWindowForSlots(grid, [])).toBe(grid);
  });

  it("stretches the end to the hour after a late block, with hour marks to match", () => {
    const stretched = extendWindowForSlots(grid, [slot(19 * 60 + 30)]);
    expect(stretched.windowEnd).toBe(21 * 60);
    expect(stretched.hourMarks.at(-1)).toBe(21 * 60);
    expect(stretched.days).toBe(grid.days);
  });
});
