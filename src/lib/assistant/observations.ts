import type { AppointmentRow, DeadlineRow, TaskRow } from "@/lib/api/entity-types";
import type { CalendarEvent, DayColumn } from "@/lib/calendar/build-week-events";
import { isRingOverdue } from "@/lib/dashboard/countdown-rings";
import { isOpenDeadline, isOpenTask } from "@/lib/dashboard/upcoming-items";

/**
 * Things Arthur points out on a page. Plain rules over data the page already
 * has: no model, nothing sent anywhere.
 */
export interface Observation {
  id: "past-due" | "unprepared" | "overlap";
  text: string;
  href: string | null;
}

const UNPREPARED_WINDOW_MS = 48 * 60 * 60_000;

/** The user's own deadlines still waiting on them: not finished, and not already handed in. */
const awaitingWork = (deadlines: readonly DeadlineRow[]) =>
  deadlines.filter((deadline) => deadline.person_id === null && !deadline.deleted_at && isOpenDeadline(deadline.status) && deadline.status !== "Submitted");

export function pastDueObservation(deadlines: readonly DeadlineRow[], tasks: readonly TaskRow[], now: Date): Observation | null {
  const lateDeadlines = awaitingWork(deadlines)
    .filter((deadline) => isRingOverdue(new Date(deadline.due_at), now))
    .map((deadline) => ({ title: deadline.title, href: `/courses/deadlines/${deadline.id}` }));
  const lateTasks = tasks
    .filter((task) => task.person_id === null && !task.deleted_at && isOpenTask(task.status) && task.due_at && isRingOverdue(new Date(task.due_at), now))
    .map((task) => ({ title: task.title, href: "/board" }));
  const late = [...lateDeadlines, ...lateTasks];
  if (late.length === 0) return null;
  if (late.length === 1) return { id: "past-due", text: `"${late[0].title}" is past due, sir.`, href: late[0].href };
  return { id: "past-due", text: `${late.length} items are past due, sir.`, href: lateDeadlines.length > 0 ? "/courses/deadlines" : "/board" };
}

const countsAsPreparation = (session: AppointmentRow) => session.category === "Session" && !session.deleted_at && session.session_status !== "skipped";

export function unpreparedObservation(deadlines: readonly DeadlineRow[], appointments: readonly AppointmentRow[], now: Date): Observation | null {
  const prepared = new Set(appointments.filter(countsAsPreparation).map((session) => session.deadline_id));
  const [soonest] = awaitingWork(deadlines)
    .filter((deadline) => !prepared.has(deadline.id))
    .map((deadline) => ({ deadline, wait: Date.parse(deadline.due_at) - now.getTime() }))
    .filter(({ wait }) => wait > 0 && wait <= UNPREPARED_WINDOW_MS)
    .sort((a, b) => a.wait - b.wait);
  if (!soonest) return null;
  return { id: "unprepared", text: `"${soonest.deadline.title}" is due within two days with no study session, sir.`, href: `/courses/deadlines/${soonest.deadline.id}` };
}

/** What Today and Workload say: one thing, what is already late first. */
export function workloadObservation(deadlines: readonly DeadlineRow[], tasks: readonly TaskRow[], appointments: readonly AppointmentRow[], now: Date): Observation | null {
  return pastDueObservation(deadlines, tasks, now) ?? unpreparedObservation(deadlines, appointments, now);
}

/** Indexed by DayColumn.dayOfWeek (0 = Sunday); the column's own label carries the date too. */
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Deadlines and tasks are due-time markers with no length, and another person's items are not the user's clash. */
const takesTime = (event: CalendarEvent) => event.personId === null && event.kind !== "deadline" && event.kind !== "task";

/** Clashes among the user's own classes and appointments in the week on screen. */
export function overlapObservation(days: readonly DayColumn[]): Observation | null {
  const clashes = days.flatMap((day) => {
    const events = day.events.filter(takesTime).sort((a, b) => a.startMinutes - b.startMinutes);
    return events.flatMap((first, index) =>
      events
        .slice(index + 1)
        .filter((second) => second.startMinutes < first.endMinutes)
        .map((second) => ({ day: DAY_NAMES[day.dayOfWeek], first: first.title, second: second.title })),
    );
  });
  if (clashes.length === 0) return null;
  const [{ day, first, second }, ...rest] = clashes;
  const more = rest.length > 0 ? `, and ${rest.length} more ${rest.length === 1 ? "clash" : "clashes"} this week` : "";
  return { id: "overlap", text: `"${first}" and "${second}" overlap on ${day}, sir${more}.`, href: null };
}
