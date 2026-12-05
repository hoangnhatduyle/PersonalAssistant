import { describe, expect, it } from "vitest";
import { formatTodayEyebrow, pickTodayGreeting } from "@/lib/assistant/presence-lines";

describe("pickTodayGreeting", () => {
  it.each([
    ["2026-12-05T09:00:00Z", /morning|today/i],
    ["2026-12-05T14:00:00Z", /afternoon|welcome back/i],
    ["2026-12-05T19:00:00Z", /evening|welcome home/i],
    ["2026-12-05T23:30:00Z", /late|midnight|still up/i],
  ])("fits the time of day at %s", (instant, expected) => {
    expect(pickTodayGreeting(new Date(instant), "UTC")).toMatch(expected);
  });

  it("follows the user's time zone, not the device's", () => {
    expect(pickTodayGreeting(new Date("2026-12-05T14:00:00Z"), "America/New_York")).toMatch(/morning|today/i);
  });

  it("holds one line through a part of the day and varies across days", () => {
    const at = (day: number, hour: number) => pickTodayGreeting(new Date(Date.UTC(2026, 11, day, hour)), "UTC");
    expect(at(5, 8)).toBe(at(5, 11));
    expect(new Set([1, 2, 3, 4].map((day) => at(day, 9))).size).toBeGreaterThan(1);
  });
});

describe("formatTodayEyebrow", () => {
  it("names the day in the user's time zone", () => {
    expect(formatTodayEyebrow(new Date("2026-12-05T02:00:00Z"), "America/New_York")).toBe("Friday, December 4");
  });
});
