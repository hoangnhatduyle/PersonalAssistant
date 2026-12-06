import type { AppointmentRow, DeadlineRow } from "@/lib/api/entity-types";
import type { DayColumn } from "@/lib/calendar/build-week-events";
import { awaitingWork, countsAsPreparation, takesTime } from "@/lib/assistant/observations";
import { isoToZonedParts, partsInZone, todayInZone } from "@/lib/format/zoned-datetime";

/** A block of time Arthur would set aside to work on a deadline. Nothing is booked until the user says so. */
export interface StudySlot {
  key: string;
  deadlineId: string;
  title: string;
  date: string;
  startMinutes: number;
  durationMinutes: number;
}

const DAY_START_MINUTES = 9 * 60;
const DAY_END_MINUTES = 21 * 60;
const SESSION_MINUTES = 90;
const STEP_MINUTES = 30;
const SESSIONS_PER_DEADLINE = 2;
const HORIZON_DAYS = 7;
const DAY_MS = 86_400_000;

interface Span {
  start: number;
  end: number;
}

const roundUp = (minutes: number) => Math.ceil(minutes / STEP_MINUTES) * STEP_MINUTES;

/** First start time in the day's open hours where a whole session fits between busy spans, or null. */
function firstFit(busy: readonly Span[], earliest: number, latestEnd: number): number | null {
  for (let start = roundUp(Math.max(earliest, DAY_START_MINUTES)); start + SESSION_MINUTES <= Math.min(latestEnd, DAY_END_MINUTES); start += STEP_MINUTES) {
    const end = start + SESSION_MINUTES;
    if (!busy.some((span) => span.start < end && start < span.end)) return start;
  }
  return null;
}

export interface SlotSources {
  deadlines: readonly DeadlineRow[];
  appointments: readonly AppointmentRow[];
  /** The days on screen: their own classes and appointments are what is already taken. */
  days: readonly DayColumn[];
  now: Date;
  /** The profile zone: due dates, today and the clock are read in it, as everywhere else in the app. */
  timeZone: string;
}

/**
 * For each of the user's deadlines due within a week that has no study session,
 * up to two free blocks before it falls due, one per day, soonest days first.
 * Blocks suggested for one deadline are taken for the next, so none overlap.
 */
export function suggestStudySlots({ deadlines, appointments, days, now, timeZone }: SlotSources): StudySlot[] {
  const prepared = new Set(appointments.filter(countsAsPreparation).map((session) => session.deadline_id));
  const todayKey = todayInZone(timeZone, now);
  const clock = partsInZone(now, timeZone);
  const busyByDate = new Map<string, Span[]>(days.map((day) => [day.date, day.events.filter(takesTime).map((event) => ({ start: event.startMinutes, end: event.endMinutes }))]));
  const needing = awaitingWork(deadlines)
    .filter((deadline) => !prepared.has(deadline.id))
    .map((deadline) => ({ deadline, at: Date.parse(deadline.due_at), due: isoToZonedParts(deadline.due_at, timeZone) }))
    .filter(({ at, due }) => due !== null && at > now.getTime() && at - now.getTime() <= HORIZON_DAYS * DAY_MS)
    .sort((a, b) => a.at - b.at);

  const slots: StudySlot[] = [];
  for (const { deadline, due } of needing) {
    if (!due) continue;
    const dueKey = due.date;
    const [dueHour, dueMinute] = due.time.split(":").map(Number);
    let found = 0;
    for (const day of days) {
      if (found >= SESSIONS_PER_DEADLINE) break;
      if (day.date < todayKey || day.date > dueKey) continue;
      const earliest = day.date === todayKey ? clock.hour * 60 + clock.minute : 0;
      const latestEnd = day.date === dueKey ? dueHour * 60 + dueMinute : DAY_END_MINUTES;
      const busy = busyByDate.get(day.date) ?? [];
      const start = firstFit(busy, earliest, latestEnd);
      if (start === null) continue;
      busyByDate.set(day.date, [...busy, { start, end: start + SESSION_MINUTES }]);
      slots.push({ key: `slot:${deadline.id}:${day.date}:${start}`, deadlineId: deadline.id, title: deadline.title, date: day.date, startMinutes: start, durationMinutes: SESSION_MINUTES });
      found += 1;
    }
  }
  return slots;
}

/** "9:30 AM" for minutes since midnight. */
export function formatSlotTime(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const label = `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")}`;
  return `${label} ${hour < 12 ? "AM" : "PM"}`;
}

export interface GridWindow {
  windowStart: number;
  windowEnd: number;
  hourMarks: number[];
}

const HOUR_MINUTES = 60;

/** The grid's hours, stretched if need be so every suggested block can be seen. Unchanged when they all fit. */
export function extendWindowForSlots<T extends GridWindow>(grid: T, slots: readonly StudySlot[]): T {
  if (slots.length === 0) return grid;
  const windowStart = Math.min(grid.windowStart, Math.floor(Math.min(...slots.map((slot) => slot.startMinutes)) / HOUR_MINUTES) * HOUR_MINUTES);
  const windowEnd = Math.max(grid.windowEnd, Math.ceil(Math.max(...slots.map((slot) => slot.startMinutes + slot.durationMinutes)) / HOUR_MINUTES) * HOUR_MINUTES);
  if (windowStart === grid.windowStart && windowEnd === grid.windowEnd) return grid;
  const hourMarks: number[] = [];
  for (let minute = windowStart; minute <= windowEnd; minute += HOUR_MINUTES) hourMarks.push(minute);
  return { ...grid, windowStart, windowEnd, hourMarks };
}
