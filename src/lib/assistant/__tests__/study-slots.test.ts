import { describe, expect, it } from "vitest";
import { formatSlotTime, suggestStudySlots } from "@/lib/assistant/study-slots";
import type { AppointmentRow, DeadlineRow } from "@/lib/api/entity-types";
import type { CalendarEvent, DayColumn } from "@/lib/calendar/build-week-events";

// Sunday 6 Dec 2026, 13:30 in the profile zone (Detroit, UTC-5 in December), whatever zone the machine is in.
const ZONE = "America/Detroit";
const at = (month: number, day: number, hour: number, minute = 0) => new Date(Date.UTC(2026, month, day, hour + 5, minute));
const NOW = at(11, 6, 13, 30);
const dateKey = (offset: number) => new Date(Date.UTC(2026, 11, 6 + offset)).toISOString().slice(0, 10);
const event = (startMinutes: number, endMinutes: number, extra: Partial<CalendarEvent> = {}) => ({ id: `e${startMinutes}`, kind: "course", personId: null, startMinutes, endMinutes, ...extra }) as CalendarEvent;
const week = (busy: Record<number, CalendarEvent[]> = {}): DayColumn[] => Array.from({ length: 7 }, (_, offset) => ({ key: dateKey(offset), date: dateKey(offset), dayOfWeek: offset, label: "", isToday: offset === 0, events: busy[offset] ?? [] }));
const deadline = (id: string, due: Date, extra: Partial<DeadlineRow> = {}) => ({ id, title: id, due_at: due.toISOString(), status: "Not Started", person_id: null, deleted_at: null, ...extra }) as DeadlineRow;
const session = (deadline_id: string) => ({ id: "s", deadline_id, category: "Session", session_status: "planned", deleted_at: null }) as unknown as AppointmentRow;
const wednesdayNoon = at(11, 9, 12);

describe("suggestStudySlots", () => {
  it("offers two ninety-minute blocks on different days before the deadline", () => {
    const slots = suggestStudySlots({ deadlines: [deadline("Paper", wednesdayNoon)], appointments: [], days: week(), now: NOW, timeZone: ZONE });
    expect(slots).toHaveLength(2);
    expect(new Set(slots.map((slot) => slot.date)).size).toBe(2);
    expect(slots.every((slot) => slot.durationMinutes === 90 && slot.date <= dateKey(3))).toBe(true);
  });

  it("does not start in the past today", () => {
    const [first] = suggestStudySlots({ deadlines: [deadline("Paper", wednesdayNoon)], appointments: [], days: week(), now: NOW, timeZone: ZONE });
    expect(first.date).toBe(dateKey(0));
    expect(first.startMinutes).toBeGreaterThanOrEqual(13 * 60 + 30);
  });

  it("steps around classes", () => {
    const slots = suggestStudySlots({ deadlines: [deadline("Paper", wednesdayNoon)], appointments: [], days: week({ 1: [event(9 * 60, 12 * 60)] }), now: NOW, timeZone: ZONE });
    const monday = slots.find((slot) => slot.date === dateKey(1));
    expect(monday?.startMinutes).toBe(12 * 60);
  });

  it("ignores deadline and task markers, which have no length", () => {
    const slots = suggestStudySlots({ deadlines: [deadline("Paper", wednesdayNoon)], appointments: [], days: week({ 1: [event(9 * 60, 21 * 60, { kind: "deadline" })] }), now: NOW, timeZone: ZONE });
    expect(slots.find((slot) => slot.date === dateKey(1))?.startMinutes).toBe(9 * 60);
  });

  it("reads the clock in the profile zone, not the machine's: late evening in Detroit is already tomorrow in UTC", () => {
    const lateNow = at(11, 6, 22, 0);
    const [first] = suggestStudySlots({ deadlines: [deadline("Paper", wednesdayNoon)], appointments: [], days: week(), now: lateNow, timeZone: ZONE });
    expect(first.date).toBe(dateKey(1));
  });

  it("finishes before the deadline on the day it falls due", () => {
    const slots = suggestStudySlots({ deadlines: [deadline("Quiz", at(11, 7, 10))], appointments: [], days: week(), now: NOW, timeZone: ZONE });
    const dueDay = slots.find((slot) => slot.date === dateKey(1));
    expect(dueDay === undefined || dueDay.startMinutes + dueDay.durationMinutes <= 10 * 60).toBe(true);
  });

  it("never overlaps blocks suggested for two deadlines", () => {
    const slots = suggestStudySlots({ deadlines: [deadline("A", wednesdayNoon), deadline("B", wednesdayNoon)], appointments: [], days: week(), now: NOW, timeZone: ZONE });
    for (const a of slots) for (const b of slots) {
      if (a !== b && a.date === b.date) expect(a.startMinutes + a.durationMinutes <= b.startMinutes || b.startMinutes + b.durationMinutes <= a.startMinutes).toBe(true);
    }
  });

  it.each([
    ["has a session", [deadline("d", wednesdayNoon)], [session("d")]],
    ["is more than a week out", [deadline("d", at(11, 20, 12))], []],
    ["is already past", [deadline("d", at(11, 5, 12))], []],
    ["is another person's", [deadline("d", wednesdayNoon, { person_id: "p" })], []],
  ])("offers nothing when the deadline %s", (_name, deadlines, sessions) => {
    expect(suggestStudySlots({ deadlines: deadlines as DeadlineRow[], appointments: sessions as AppointmentRow[], days: week(), now: NOW, timeZone: ZONE })).toEqual([]);
  });
});

describe("formatSlotTime", () => {
  it.each([[570, "9:30 AM"], [720, "12:00 PM"], [0, "12:00 AM"], [1110, "6:30 PM"]])("writes %i as %s", (minutes, text) => expect(formatSlotTime(minutes)).toBe(text));
});
