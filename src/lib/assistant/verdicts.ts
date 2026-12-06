import type { AppointmentRow, CourseRow, DeadlineRow } from "@/lib/api/entity-types";
import type { StaleItem } from "@/lib/dashboard/stale-items";
import { formatRelativeTime } from "@/lib/format-relative-time";
import { awaitingWork, countsAsPreparation } from "@/lib/assistant/observations";
import { localDateKey } from "@/lib/local-date-key";
import { pickPhrase, pluralDays } from "@/lib/assistant/phrasing";

/**
 * One sentence Arthur offers about a card, and what he would do about it.
 * Written from rules and templates: no model, so showing one costs nothing.
 */
export interface Verdict {
  /**
   * Changes when the situation gets worse, so a dismissal holds until then and
   * no longer: the same item turning from stale to late is a new key.
   */
  key: string;
  text: string;
  action: { label: string; href: string } | null;
}

const DAY_MS = 86_400_000;
const COURSE_WINDOW_DAYS = 3;
const URGENT_NEGLECT_RATIO = 2;

type RiskTier = "late" | "urgent" | "stale";

const AT_RISK_TEMPLATES: Record<RiskTier, readonly string[]> = {
  late: [
    "{title} is already late and has sat untouched for {days}. Shall we get it moving?",
    "{title} slipped past its date and nobody has touched it for {days}, sir.",
    "I am worried about {title}: late, and quiet for {days}.",
    "{title} is overdue, and {days} have passed without a touch.",
  ],
  urgent: [
    "{title} has been quiet for {days} and is due {due}. I would act on it soon.",
    "Nothing on {title} for {days}, with the date {due}. That is getting tight.",
    "{title} is falling behind: {days} untouched, due {due}.",
    "Sir, {title} needs attention. {days} of silence and it is due {due}.",
  ],
  stale: [
    "{title} has gone quiet for {days}. Still on it, or shall I help?",
    "It has been {days} since anyone touched {title}.",
    "{title} has not moved in {days}. Worth a look when you can.",
    "A small flag, sir: {title} has sat for {days}.",
  ],
};

const riskTierOf = (item: StaleItem, now: Date): RiskTier => {
  if (item.dueAt && item.dueAt.getTime() < now.getTime()) return "late";
  return item.neglectRatio >= URGENT_NEGLECT_RATIO ? "urgent" : "stale";
};

/** What Arthur says about the most neglected thing at risk, or nothing when nothing is. */
export function atRiskVerdict(items: readonly StaleItem[], now: Date): Verdict | null {
  const item = items[0];
  if (!item) return null;
  const tier = riskTierOf(item, now);
  const text = pickPhrase(AT_RISK_TEMPLATES[tier], `${item.id}:${localDateKey(now)}`, {
    title: item.title,
    days: pluralDays(item.daysSinceUpdate),
    due: item.dueAt ? formatRelativeTime(item.dueAt, now) : "undated",
  });
  return {
    key: `at-risk:${item.kind}:${item.id}:${tier}`,
    text,
    action: item.kind === "deadline" ? { label: "Plan time", href: "/calendar" } : { label: "Open", href: item.href },
  };
}

const COURSE_TEMPLATES: readonly string[] = [
  "{title} ({course}) is due {when} and has no study time planned.",
  "Nothing is planned for {title} in {course}, and it is due {when}.",
  "{course}: {title} is due {when}, and I see no session for it.",
  "Sir, {title} for {course} falls {when} with no time set aside.",
];

/** The user's own deadlines due within three days that have no study session, soonest first, each said for its course. */
export function courseVerdicts(courses: readonly CourseRow[], deadlines: readonly DeadlineRow[], appointments: readonly AppointmentRow[], now: Date): Verdict[] {
  const prepared = new Set(appointments.filter(countsAsPreparation).map((session) => session.deadline_id));
  const courseName = new Map(courses.map((course) => [course.id, course.name]));
  return awaitingWork(deadlines)
    .filter((deadline) => !prepared.has(deadline.id))
    .map((deadline) => ({ deadline, wait: Date.parse(deadline.due_at) - now.getTime() }))
    .filter(({ wait }) => wait > 0 && wait <= COURSE_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => a.wait - b.wait)
    .map(({ deadline, wait }) => ({
      key: `course:${deadline.id}:${wait <= DAY_MS ? "1" : "3"}`,
      text: pickPhrase(COURSE_TEMPLATES, `${deadline.id}:${localDateKey(now)}`, {
        title: deadline.title,
        course: courseName.get(deadline.course_id) ?? "this course",
        when: formatRelativeTime(new Date(deadline.due_at), now),
      }),
      action: { label: "Plan it", href: "/calendar" },
    }));
}

/** For the Workload page: the most pressing thing, a missing plan before a quiet item. */
export function workloadVerdicts(courseSays: readonly Verdict[], atRiskSays: Verdict | null): Verdict[] {
  return atRiskSays ? [...courseSays, atRiskSays] : [...courseSays];
}
