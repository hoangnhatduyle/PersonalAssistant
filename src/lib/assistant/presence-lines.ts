/**
 * What Arthur "says" on screen. Written lines only: nothing here calls a model
 * or the voice engine, so showing them costs nothing.
 */
import { partOfDay, type PartOfDay } from "@/lib/voice/realtime/jarvis-greetings";

const TODAY_GREETINGS: Record<PartOfDay, readonly string[]> = {
  morning: ["Good morning, sir.", "Morning, sir. Ready when you are.", "Good morning, sir. A fresh page today."],
  afternoon: ["Good afternoon, sir.", "Welcome back, sir.", "Good afternoon, sir. At your service."],
  evening: ["Good evening, sir.", "Welcome home, sir.", "Good evening, sir. At your service."],
  night: ["Burning the midnight oil, sir?", "Still up, sir?", "A late one, sir."],
};

const MS_PER_DAY = 86_400_000;

function localParts(now: Date, timezone: string): { hour: number; dayNumber: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { hour: value("hour"), dayNumber: Math.floor(Date.UTC(value("year"), value("month") - 1, value("day")) / MS_PER_DAY) };
}

/** Holds still through a part of the day (no change on every visit) and moves on the next day. */
export function pickTodayGreeting(now: Date, timezone: string): string {
  const { hour, dayNumber } = localParts(now, timezone);
  const lines = TODAY_GREETINGS[partOfDay(hour)];
  return lines[dayNumber % lines.length];
}

export function formatTodayEyebrow(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long", month: "long", day: "numeric" }).format(now);
}
