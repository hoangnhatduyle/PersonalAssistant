import { CALL_KINDS, DEFAULT_CALL_SETTINGS, type CallKind } from "@/lib/arthur-calls/settings";
import type { AppointmentRow, CourseRow, DeadlineRow, TaskRow } from "@/lib/api/entity-types";
import { awaitingWork, countsAsPreparation, overlapNotices } from "@/lib/assistant/observations";
import { buildWeekGridData } from "@/lib/calendar/build-week-events";
import { isOpenTask } from "@/lib/dashboard/upcoming-items";
import { formatDate, partsInZone, todayInZone, zonedPartsToIso } from "@/lib/format/zoned-datetime";

/**
 * Why Arthur might ring right now. Plain rules over the user's own data: no
 * model, so looking costs nothing. All dates are read in the user's zone.
 */
export interface Candidate {
  kind: CallKind;
  /** The same thing keeps the same key, so it is not rung about endlessly. */
  itemKey: string;
  urgent: boolean;
  /** Shown on the lock screen and the call screen. */
  reason: string;
  /** What he says first when answered. */
  openingLine: string;
}

export interface CallSources {
  courses: CourseRow[];
  deadlines: DeadlineRow[];
  tasks: TaskRow[];
  appointments: AppointmentRow[];
  /** Pending interviews only. */
  interviews: { id: string; scheduledAt: string; roundLabel: string; employerName: string }[];
  /** The follow-up due today, if any. */
  followUp: { id: string; question: string } | null;
}

const HOUR_MS = 60 * 60_000;
const FINAL_MS = 12 * HOUR_MS;
const STUDY_MS = 48 * HOUR_MS;
/** Interviews, clashes and follow-ups ring at 6 PM, or in the last calling hour if calls stop sooner. */
export const eveningHour = (endHour: number) => Math.min(18, endHour - 1);
const REASON_MAX = 200;
const OPENING_MAX = 400;

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
// The opening line is spoken from inside a quoted instruction, and carries the user's own titles.
const speakable = (text: string) => text.replace(/["\u201C\u201D]/g, "'").replace(/\s+/g, " ");
const make = (kind: CallKind, itemKey: string, reason: string, openingLine: string): Candidate => ({
  kind,
  itemKey,
  urgent: kind === "final_warning" || kind === "urgent_task",
  reason: clip(reason, REASON_MAX),
  openingLine: clip(speakable(openingLine), OPENING_MAX),
});

function nextDay(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

const dueIn = (wait: number) => {
  const hours = Math.max(1, Math.round(wait / HOUR_MS));
  return `due in ${hours} ${hours === 1 ? "hour" : "hours"}`;
};

export function collectCandidates(
  sources: CallSources,
  now: Date,
  timeZone: string,
  hours: { startHour: number; endHour: number } = DEFAULT_CALL_SETTINGS,
): { candidates: Candidate[]; interviewTomorrow: boolean } {
  const today = todayInZone(timeZone, now);
  const tomorrow = nextDay(today);
  const { hour } = partsInZone(now, timeZone);
  const isEvening = hour >= eveningHour(hours.endHour);

  // In the last hour of calling, whatever falls due before calls reopen cannot wait for its 12-hour mark.
  const reopens = Date.parse(zonedPartsToIso(tomorrow, `${String(hours.startHour).padStart(2, "0")}:00`, timeZone) ?? "");
  const isFinal = (due: number) => due - now.getTime() <= FINAL_MS || (hour >= hours.endHour - 1 && due <= reopens);
  const isAhead = (due: number) => due > now.getTime();

  const found: Candidate[] = [];
  const prepared = new Set(sources.appointments.filter(countsAsPreparation).map((session) => session.deadline_id));

  for (const deadline of awaitingWork(sources.deadlines)) {
    const due = Date.parse(deadline.due_at);
    if (!isAhead(due)) continue;
    const wait = due - now.getTime();
    if (isFinal(due)) {
      found.push(make("final_warning", `final:${deadline.id}`, `${deadline.title} is ${dueIn(wait)} and not submitted`, `"${deadline.title}" is ${dueIn(wait)}, sir, and it is not submitted.`));
    } else if (wait <= STUDY_MS && !prepared.has(deadline.id)) {
      found.push(make("no_study", `study:${deadline.id}`, `${deadline.title} is ${dueIn(wait)} with no study session`, `Nothing is booked for "${deadline.title}", sir. Shall I find you a slot?`));
    }
  }

  for (const task of sources.tasks) {
    if (task.person_id !== null || task.deleted_at || !isOpenTask(task.status) || !task.due_at) continue;
    if (task.priority !== "Urgent" && task.priority !== "High") continue;
    const due = Date.parse(task.due_at);
    if (!isAhead(due) || !isFinal(due)) continue;
    const kind = task.priority === "Urgent" ? "urgent_task" : "high_task";
    found.push(make(kind, `task:${task.id}`, `${task.title} is ${dueIn(due - now.getTime())}`, `"${task.title}" is ${dueIn(due - now.getTime())}, sir.`));
  }

  const tomorrowInterviews = sources.interviews.filter((interview) => todayInZone(timeZone, new Date(interview.scheduledAt)) === tomorrow);
  if (isEvening) {
    for (const interview of tomorrowInterviews) {
      const time = formatDate(interview.scheduledAt, timeZone, { hour: "numeric", minute: "2-digit" });
      found.push(
        make("interview", `interview:${interview.id}`, `Interview with ${interview.employerName} tomorrow at ${time}`, `Your ${interview.roundLabel} interview with ${interview.employerName} is tomorrow at ${time}, sir. Shall we run through it?`),
      );
    }

    // Only the calendar dates of these two matter; noon keeps them clear of clock changes.
    const [year, month, day] = tomorrow.split("-").map(Number);
    const week = new Date(year, month - 1, day, 12);
    const days = buildWeekGridData(sources.courses, [], [], [], week, sources.appointments, week, null, timeZone).days.filter((column) => column.date === tomorrow);
    for (const clash of overlapNotices(days)) {
      found.push(make("clash", clash.id, `${clash.title} overlap tomorrow`, `Tomorrow has a clash, sir: ${clash.title}. Which one shall we move?`));
    }

    if (sources.followUp) {
      found.push(make("follow_up", `followup:${sources.followUp.id}`, sources.followUp.question, `You asked me to check, sir. ${sources.followUp.question}`));
    }
  }

  return {
    candidates: found.sort((a, b) => CALL_KINDS.indexOf(a.kind) - CALL_KINDS.indexOf(b.kind)),
    interviewTomorrow: tomorrowInterviews.length > 0,
  };
}
