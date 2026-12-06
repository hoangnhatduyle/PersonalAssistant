import type { AppointmentRow, CourseRow, DeadlineRow, TaskRow } from "@/lib/api/entity-types";
import { buildWeekGridData, type CalendarEvent, type DayColumn } from "@/lib/calendar/build-week-events";
import { isRingOverdue } from "@/lib/dashboard/countdown-rings";
import { isOpenDeadline, isOpenTask } from "@/lib/dashboard/upcoming-items";
import { formatRelativeTime } from "@/lib/format-relative-time";
import { localDateKey } from "@/lib/local-date-key";

/**
 * Things Arthur has noticed, listed under the bell. Plain rules over data the
 * app already has: no model, nothing sent anywhere.
 */
export interface Notice {
  /** Stable for as long as the same thing is true, so a dismissal sticks. */
  id: string;
  title: string;
  detail: string;
  href: string;
}

const UNPREPARED_WINDOW_MS = 48 * 60 * 60_000;
const CLASH_DAYS_AHEAD = 7;

/** The user's own deadlines still waiting on them: not finished, and not already handed in. */
export const awaitingWork = (deadlines: readonly DeadlineRow[]) =>
  deadlines.filter((deadline) => deadline.person_id === null && !deadline.deleted_at && isOpenDeadline(deadline.status) && deadline.status !== "Submitted");

export function pastDueNotices(deadlines: readonly DeadlineRow[], tasks: readonly TaskRow[], now: Date): Notice[] {
  const lateDeadlines = awaitingWork(deadlines).map((deadline) => ({ id: deadline.id, title: deadline.title, due: new Date(deadline.due_at), href: `/courses/deadlines/${deadline.id}` }));
  const lateTasks = tasks.flatMap((task) =>
    task.person_id === null && !task.deleted_at && isOpenTask(task.status) && task.due_at ? [{ id: task.id, title: task.title, due: new Date(task.due_at), href: "/board" }] : [],
  );
  return [...lateDeadlines, ...lateTasks]
    .filter(({ due }) => isRingOverdue(due, now))
    .sort((a, b) => a.due.getTime() - b.due.getTime())
    .map(({ id, title, due, href }) => ({ id: `past-due:${id}`, title, detail: `Past due · ${formatRelativeTime(due, now)}`, href }));
}

export const countsAsPreparation = (session: AppointmentRow) => session.category === "Session" && !session.deleted_at && session.session_status !== "skipped";

export function unpreparedNotices(deadlines: readonly DeadlineRow[], appointments: readonly AppointmentRow[], now: Date): Notice[] {
  const prepared = new Set(appointments.filter(countsAsPreparation).map((session) => session.deadline_id));
  return awaitingWork(deadlines)
    .filter((deadline) => !prepared.has(deadline.id))
    .map((deadline) => ({ deadline, wait: Date.parse(deadline.due_at) - now.getTime() }))
    .filter(({ wait }) => wait > 0 && wait <= UNPREPARED_WINDOW_MS)
    .sort((a, b) => a.wait - b.wait)
    .map(({ deadline }) => ({ id: `unprepared:${deadline.id}`, title: deadline.title, detail: "Due within two days, no study session", href: `/courses/deadlines/${deadline.id}` }));
}

/** Deadlines and tasks are due-time markers with no length, and another person's items are not the user's clash. */
export const takesTime = (event: CalendarEvent) => event.personId === null && event.kind !== "deadline" && event.kind !== "task";

const describeDay = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

/** Clashes among the user's own classes and appointments on the days given. */
export function overlapNotices(days: readonly DayColumn[]): Notice[] {
  return days.flatMap((day) => {
    const events = day.events.filter(takesTime).sort((a, b) => a.startMinutes - b.startMinutes);
    return events.flatMap((first, index) =>
      events
        .slice(index + 1)
        .filter((second) => second.startMinutes < first.endMinutes)
        .map((second) => ({ id: `overlap:${day.date}:${first.id}:${second.id}`, title: `"${first.title}" and "${second.title}"`, detail: `Overlap on ${describeDay(day.date)}`, href: "/calendar" })),
    );
  });
}

/** Today and the six days after it, which usually spans two calendar weeks. */
function comingDays(courses: CourseRow[], appointments: AppointmentRow[], now: Date): DayColumn[] {
  const wanted = new Set(Array.from({ length: CLASH_DAYS_AHEAD }, (_, offset) => localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset))));
  const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + CLASH_DAYS_AHEAD);
  return [now, nextWeek].flatMap((week) => buildWeekGridData(courses, [], [], [], week, appointments, now).days).filter((day) => wanted.has(day.date));
}

export interface NoticeSources {
  courses: CourseRow[];
  deadlines: DeadlineRow[];
  tasks: TaskRow[];
  appointments: AppointmentRow[];
}

/** Everything worth the bell: what is late, then what is coming unprepared, then clashes. */
export function arthurNotices({ courses, deadlines, tasks, appointments }: NoticeSources, now: Date): Notice[] {
  return [...pastDueNotices(deadlines, tasks, now), ...unpreparedNotices(deadlines, appointments, now), ...overlapNotices(comingDays(courses, appointments, now))];
}
