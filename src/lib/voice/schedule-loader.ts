import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadUserTimezone } from "@/lib/voice/intent";
import {
  addDaysToDateKey,
  enumerateDateKeys,
  localEndOfDayUtc,
  localMidnightUtc,
  resolveScheduleWindowBounds,
  resolveScheduleWindowDateKeys,
  type ScheduleTimeWindow,
} from "@/lib/voice/schedule-time-window";
import { rankScheduleItems, zonedDateKey, type Priority, type ScheduleItem } from "@/lib/voice/schedule-formatting";
import { formatMinutesOfDay, parseTimeToMinutes, type MeetingBlock } from "@/lib/calendar/recurrence";
import { resolveOccurrencesOnDates, type OccurrenceOverride } from "@/lib/calendar/occurrence-overrides";
import { OCCURRENCE_OVERRIDES_EMBED } from "@/lib/api/occurrence-overrides";
import { findConflictingAppointmentIds } from "@/lib/appointments/conflicts";

const OPEN_DEADLINE_STATUSES = ["Not Started", "In Progress", "Submitted", "Overdue"] as const;

export interface ScheduleLoadCourse {
  id: string;
  name: string;
  code: string | null;
  location: string | null;
  meeting_blocks: MeetingBlock[];
  term: string | null;
  recurrence_start_date: string | null;
  recurrence_end_date: string | null;
  /** Per-date exceptions to the weekly pattern (a class cancelled, shortened or moved for one day). */
  occurrence_overrides?: OccurrenceOverride[];
}

export interface ScheduleLoadRankedItem {
  kind: ScheduleItem["kind"];
  id: string;
  title: string;
  priority: Priority | null;
  context: string | null;
}

export interface ScheduleLoadRankedDay {
  /** YYYY-MM-DD in the user's timezone. */
  date: string;
  items: ScheduleLoadRankedItem[];
}

export interface ScheduleLoadOverdueItem extends ScheduleLoadRankedItem {
  /** YYYY-MM-DD in the user's timezone -- the day this item was originally due. A flat overdue list has no day-group to carry this implicitly the way rankedSchedule does, so each item states its own. */
  date: string;
}

export interface ScheduleLoadResult {
  scheduleItems: ScheduleItem[];
  /** Still-open Deadlines/Tasks whose due day is already in the past, flattened and ranked priority-descending then longest-overdue-first — always narrate this ahead of rankedSchedule. Always empty for window "date" (a single specific day never pulls in unrelated overdue items — see loadSchedule's includeOverdueQuery). */
  overdueItems: ScheduleLoadOverdueItem[];
  /** Today-or-future items only, grouped by calendar day and sorted by priority — the deterministic ordering a caller must narrate, never re-derive. */
  rankedSchedule: ScheduleLoadRankedDay[];
  courses: ScheduleLoadCourse[];
}

export interface ScheduleToolPayload {
  /** Set instead of data when the user has not shared their schedule. */
  notShared?: string;
  overdueItems: ScheduleLoadOverdueItem[];
  rankedSchedule: ScheduleLoadRankedDay[];
}

/**
 * Confirmed root cause of a real, reproduced hallucination (a model narrating
 * a Wednesday-only class as happening on an unrelated Monday, for an
 * explicit date whose own rankedSchedule was empty) -- confirmed NOT to be
 * conversation-history contamination (reproduced as the very first message
 * of a brand-new conversation) and NOT fixable by more reasoning effort
 * (reproduced again at reasoning_effort "medium", a verified >14s,
 * genuinely-elevated-effort narration call). Directly verified by logging
 * the actual tool payload: even after stripping result.courses down to a
 * bare {id, name, code} (no meeting_blocks/recurrence dates), the model
 * STILL fabricated a class meeting from the mere presence of a course name
 * in a top-level "courses" list, with rankedSchedule sitting right next to
 * it saying nothing was scheduled. The fix is to never send that top-level
 * list to the model at all: it was always redundant for narration anyway --
 * every ScheduleLoadRankedItem.context is already resolved server-side to
 * the right course/list name per item (see the "Homework 1 for CS 101"
 * convention in conversation-core.ts's system prompt), so nothing legitimate
 * is lost by dropping it. rankedSchedule alone is what the model may narrate
 * from. (result.courses stays on ScheduleLoadResult -- schedule-loader.ts's
 * own courseNameById/buildCourseScheduleItems still need the full row
 * server-side; only the model-facing payload boundary changed.)
 *
 * overdueItems carries the same guarantee: every field on it is already
 * server-resolved/narration-ready (kind/id/title/priority/context/date),
 * never a raw row the model would have to interpret itself.
 */
export function toScheduleToolPayload(result: ScheduleLoadResult): ScheduleToolPayload {
  return { overdueItems: result.overdueItems, rankedSchedule: result.rankedSchedule };
}

/**
 * The one schedule query, merging what were previously two near-duplicate
 * implementations: session.ts's runUpcomingScheduleQuery (window-bounded
 * filtering via resolveScheduleWindowBounds/resolveScheduleWindowDateKeys)
 * and general-conversation.ts's loadScheduleContext (richer course fields,
 * the todo_lists join, and rankScheduleItems' day-grouping). Deadlines and
 * Tasks (including ones filed under a Board List, post board-merge) are all
 * equally "due" and equally represented here — none is structurally
 * privileged over the others.
 */
export async function loadSchedule(
  supabase: SupabaseClient<Database>,
  userId: string,
  window: ScheduleTimeWindow,
  now: Date = new Date(),
  personId?: string,
  explicitDateKey?: string,
): Promise<ScheduleLoadResult> {
  const timezone = await loadUserTimezone(supabase, userId);
  const bounds = resolveScheduleWindowBounds(window, timezone, now, explicitDateKey);
  const dateKeys = resolveScheduleWindowDateKeys(window, timezone, now, explicitDateKey);

  // Today's local-midnight boundary, computed once and reused both as the
  // "unscoped" branch's anchor date below and as the upper bound for
  // widening every window (except "date") with already-overdue Deadlines/
  // Tasks -- see overdueDeadlinesQuery/overdueTasksQuery below.
  const todayDateKey = resolveScheduleWindowDateKeys("today", timezone, now)!.startDateKey;
  const [todayYear, todayMonth, todayDay] = todayDateKey.split("-").map(Number);
  const overdueBoundaryUtc = localMidnightUtc(todayYear, todayMonth, todayDay, timezone);
  // A "date" window means "describe exactly this one day, no more" (see the
  // system prompt's "describes only the exact window/date it was requested
  // for" invariant) -- widening it with overdue items from unrelated days
  // would violate that and risks reintroducing the exact class of cross-day
  // hallucination toScheduleToolPayload's own comment documents fixing once.
  // "today"/"week"/"unscoped" are all "now-forward" queries where surfacing
  // "this is still hanging over you" is exactly what's being asked for.
  const includeOverdueQuery = window !== "date";

  // Deadlines are never part of a tracked Person's (0013_people.sql)
  // schedule by product decision (a Deadline only ever gets a person_id
  // indirectly, by inheriting it from an assigned Course -- the app has no
  // flow to assign one directly, and a Person's schedule should never
  // surface one anyway). That query below is skipped entirely (never sent
  // to the DB, not just filtered) whenever personId is set.
  const includeOwnerOnlyData = !personId;

  let deadlinesQuery = supabase
    .from("deadlines")
    .select("id, title, due_at, priority, course_id")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("person_id", null)
    .in("status", OPEN_DEADLINE_STATUSES);
  let tasksQuery = supabase
    .from("tasks")
    .select("id, title, due_at, priority, list_id")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .not("due_at", "is", null)
    .eq("status", "Open");
  tasksQuery = personId ? tasksQuery.eq("person_id", personId) : tasksQuery.is("person_id", null);
  // Still-open Deadlines/Tasks whose due day has already passed relative to
  // today, fetched in ADDITION to (never instead of) deadlinesQuery/
  // tasksQuery above, which only ever look now-forward. Bounded by today's
  // local midnight rather than `now` itself, so this is exactly
  // complementary to a "today"/"week" window's own lower bound (both anchor
  // to the same instant) -- no double-fetch of an item due earlier today.
  // Skipped entirely (see includeOverdueQuery below) for a "date" window.
  const overdueDeadlinesQuery = supabase
    .from("deadlines")
    .select("id, title, due_at, priority, course_id")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("person_id", null)
    .in("status", OPEN_DEADLINE_STATUSES)
    .lt("due_at", overdueBoundaryUtc.toISOString())
    .order("due_at", { ascending: true })
    .limit(OVERDUE_ITEM_CAP);
  let overdueTasksQuery = supabase
    .from("tasks")
    .select("id, title, due_at, priority, list_id")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .not("due_at", "is", null)
    .eq("status", "Open")
    .lt("due_at", overdueBoundaryUtc.toISOString())
    .order("due_at", { ascending: true })
    .limit(OVERDUE_ITEM_CAP);
  overdueTasksQuery = personId ? overdueTasksQuery.eq("person_id", personId) : overdueTasksQuery.is("person_id", null);
  // Deadline Sessions (planned work sessions toward a Deadline -- appointments
  // rows with category "Session"/session_status "planned") are, like
  // Deadlines and Course To-Do items, an owner-only concept: a tracked
  // Person is never assigned a Deadline directly in this app, so there is
  // nothing for a Session to attach to on their side either.
  let sessionsQuery = supabase
    .from("appointments")
    .select("id, title, date, time, deadline_id")
    .eq("user_id", userId)
    .eq("category", "Session")
    .eq("session_status", "planned")
    .is("deleted_at", null);
  // General Appointments/Events (every other category) -- same owner-only
  // scoping as sessionsQuery above (appointments has no person_id column).
  // duration_minutes is fetched alongside time so conflicts between two
  // same-day appointments can be computed once, in-memory, before narration
  // (findConflictingAppointmentIds) -- no extra round trip.
  let appointmentsQuery = supabase
    .from("appointments")
    .select("id, title, date, time, duration_minutes, category, location")
    .eq("user_id", userId)
    .neq("category", "Session")
    .is("deleted_at", null);
  // Session rows only carry a deadline_id, not the Deadline's own title --
  // fetched unscoped (all the owner's open Deadlines, not window-bounded)
  // since a session's linked Deadline may be due well outside the window
  // being asked about. Small, indexed, per-user query -- same "fetch once,
  // look up by id" shape as courseNameById/listNameById below.
  const deadlineTitlesQuery = supabase.from("deadlines").select("id, title").eq("user_id", userId).is("deleted_at", null);
  // Course/list names for the "Title (context)" disambiguation carried on
  // each ScheduleItem, plus the richer fields (code/location/meeting_blocks/
  // recurrence_start_date/recurrence_end_date/term) needed to expand each
  // course's recurring class times into actual dated occurrences below --
  // run alongside the item queries rather than sequentially.
  let coursesQuery = supabase
    .from("courses")
    .select(`id, name, code, location, meeting_blocks, term, recurrence_start_date, recurrence_end_date, ${OCCURRENCE_OVERRIDES_EMBED}`)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("name", { ascending: true });
  coursesQuery = personId ? coursesQuery.eq("person_id", personId) : coursesQuery.is("person_id", null);
  const todoListsQuery = supabase.from("todo_lists").select("id, name").eq("user_id", userId).is("deleted_at", null);

  let todayKeyForUnscoped: string | undefined;
  if (bounds && dateKeys) {
    // A single day/week window is naturally small -- a generous sanity
    // ceiling, not a "top N" cap like the unscoped branch below.
    deadlinesQuery = deadlinesQuery.gte("due_at", bounds.startUtcIso).lt("due_at", bounds.endUtcIsoExclusive).order("due_at", { ascending: true }).limit(20);
    tasksQuery = tasksQuery.gte("due_at", bounds.startUtcIso).lt("due_at", bounds.endUtcIsoExclusive).order("due_at", { ascending: true }).limit(20);
    sessionsQuery = sessionsQuery
      .gte("date", dateKeys.startDateKey)
      .lt("date", dateKeys.endDateKeyExclusive)
      .order("date", { ascending: true })
      .limit(20);
    appointmentsQuery = appointmentsQuery
      .gte("date", dateKeys.startDateKey)
      .lt("date", dateKeys.endDateKeyExclusive)
      .order("date", { ascending: true })
      .limit(20);
  } else {
    // "unscoped": next-5-of-each, anchored to "today" for the date-only
    // appointments.date column.
    todayKeyForUnscoped = todayDateKey;
    deadlinesQuery = deadlinesQuery.gte("due_at", now.toISOString()).order("due_at", { ascending: true }).limit(5);
    tasksQuery = tasksQuery.gte("due_at", now.toISOString()).order("due_at", { ascending: true }).limit(5);
    sessionsQuery = sessionsQuery.gte("date", todayKeyForUnscoped).order("date", { ascending: true }).limit(5);
    appointmentsQuery = appointmentsQuery.gte("date", todayKeyForUnscoped).order("date", { ascending: true }).limit(5);
  }

  // Resolved-empty stand-ins (never touch the DB) for the owner-only
  // queries when this is a person-scoped call -- see includeOwnerOnlyData
  // above. `data: null` round-trips through the same `?? []` fallback used
  // for a real empty result below.
  const skippedResult = Promise.resolve({ data: null, error: null });

  const [
    deadlinesResult,
    tasksResult,
    coursesResult,
    todoListsResult,
    sessionsResult,
    appointmentsResult,
    deadlineTitlesResult,
    overdueDeadlinesResult,
    overdueTasksResult,
  ] = await Promise.all([
    includeOwnerOnlyData ? deadlinesQuery : skippedResult,
    tasksQuery,
    coursesQuery,
    todoListsQuery,
    includeOwnerOnlyData ? sessionsQuery : skippedResult,
    includeOwnerOnlyData ? appointmentsQuery : skippedResult,
    includeOwnerOnlyData ? deadlineTitlesQuery : skippedResult,
    includeOwnerOnlyData && includeOverdueQuery ? overdueDeadlinesQuery : skippedResult,
    includeOverdueQuery ? overdueTasksQuery : skippedResult,
  ]);
  if (deadlinesResult.error) throw deadlinesResult.error;
  if (tasksResult.error) throw tasksResult.error;
  if (coursesResult.error) throw coursesResult.error;
  if (todoListsResult.error) throw todoListsResult.error;
  if (sessionsResult.error) throw sessionsResult.error;
  if (appointmentsResult.error) throw appointmentsResult.error;
  if (deadlineTitlesResult.error) throw deadlineTitlesResult.error;
  if (overdueDeadlinesResult.error) throw overdueDeadlinesResult.error;
  if (overdueTasksResult.error) throw overdueTasksResult.error;

  // meeting_blocks/recurrence_start_date/recurrence_end_date are typed
  // generically (Json/string) by the Supabase generator, which can't see the
  // app-level MeetingBlock[] shape actually stored -- same widening
  // convention as entity-types.ts's CourseRow and intelligence/route.ts's
  // inline meeting_blocks cast.
  const courses = (coursesResult.data ?? []) as unknown as ScheduleLoadCourse[];
  const courseNameById = new Map(courses.map((course) => [course.id, course.name]));
  const listNameById = new Map((todoListsResult.data ?? []).map((list) => [list.id, list.name]));
  const deadlineTitleById = new Map((deadlineTitlesResult.data ?? []).map((d) => [d.id, d.title]));
  const appointmentConflictIds = findConflictingAppointmentIds(appointmentsResult.data ?? []);

  const courseScheduleItems = buildCourseScheduleItems(courses, dateKeys, todayKeyForUnscoped, timezone);

  // Factored out of the plain inline map below so overdueDeadlinesResult/
  // overdueTasksResult (same row shape, just a different query) can reuse
  // the exact same mapping without duplicating it.
  const toDeadlineItem = (d: { id: string; title: string; due_at: string; priority: Priority | null; course_id: string }): ScheduleItem => ({
    id: d.id,
    title: d.title,
    dueAt: new Date(d.due_at),
    kind: "deadline",
    priority: d.priority,
    context: courseNameById.get(d.course_id) ?? null,
  });
  // Board merge: a Task filed under a Board List (list_id) carries that
  // list's name as context, the same way a Course To-Do item used to; an
  // unlisted Task has no natural grouping.
  const toTaskItem = (t: { id: string; title: string; due_at: string | null; priority: Priority | null; list_id: string | null }): ScheduleItem => ({
    id: t.id,
    title: t.title,
    dueAt: new Date(t.due_at!),
    kind: "task",
    priority: t.priority,
    context: t.list_id ? listNameById.get(t.list_id) ?? null : null,
  });

  const scheduleItems: ScheduleItem[] = [
    ...(deadlinesResult.data ?? []).map(toDeadlineItem),
    ...(overdueDeadlinesResult.data ?? []).map(toDeadlineItem),
    ...(tasksResult.data ?? []).map(toTaskItem),
    ...(overdueTasksResult.data ?? []).map(toTaskItem),
    ...(sessionsResult.data ?? []).map((session): ScheduleItem => {
      const [year, month, day] = session.date.split("-").map(Number);
      const deadlineTitle = deadlineTitleById.get(session.deadline_id!) ?? null;
      // appointments.time is a structured "HH:MM" now (SessionForm switched
      // from free text), but older rows can still hold a free-text label
      // (e.g. "Starting at 7:00 PM") -- narrate the structured case as a
      // natural clock phrase, and fall back to the raw string otherwise.
      // Never parsed into dueAt -- Sessions still always anchor to end of
      // day here, only the dashboard's countdown uses the structured time.
      const sessionMinutes = parseTimeToMinutes(session.time);
      const sessionTimeLabel = sessionMinutes !== null ? formatMinutesOfDay(sessionMinutes) : session.time;
      const context =
        deadlineTitle && sessionTimeLabel ? `${deadlineTitle} — ${sessionTimeLabel}` : (deadlineTitle ?? sessionTimeLabel ?? null);
      return {
        id: session.id,
        title: session.title,
        // appointments.date has no time-of-day/timezone of its own --
        // anchored to the end of that calendar day in the user's real
        // timezone (not the server process's local time).
        dueAt: localEndOfDayUtc(year, month, day, timezone),
        kind: "session",
        priority: null,
        context,
      };
    }),
    // General Appointments/Events (every non-Session category). Unlike a
    // Session, these have a real structured HH:MM time (enforced at create
    // time -- see appointmentPayloadSchema/POST /api/appointments), so
    // conflicts between two same-day appointments are computed once here,
    // entirely in-memory before the model ever runs, and folded into context
    // as a plain-language note the assistant is instructed (conversation-core
    // .ts) to always relay rather than omit.
    ...(appointmentsResult.data ?? []).map((appointment): ScheduleItem => {
      const [year, month, day] = appointment.date.split("-").map(Number);
      const structuredMinutes = parseTimeToMinutes(appointment.time);
      const conflictNote = appointmentConflictIds.has(appointment.id) ? "conflicts with another appointment at the same time" : null;
      const contextParts = [appointment.category, appointment.location, conflictNote].filter((part): part is string => Boolean(part));
      return {
        id: appointment.id,
        title: appointment.title,
        dueAt:
          structuredMinutes === null
            ? localEndOfDayUtc(year, month, day, timezone)
            : new Date(localMidnightUtc(year, month, day, timezone).getTime() + structuredMinutes * 60_000),
        kind: "appointment",
        priority: null,
        context: contextParts.length > 0 ? contextParts.join(" — ") : null,
      };
    }),
    ...courseScheduleItems,
  ];

  const toRankedItem = (item: ScheduleItem): ScheduleLoadRankedItem => ({
    kind: item.kind,
    id: item.id,
    title: item.title,
    priority: item.priority,
    context: item.context,
  });

  const ranked = rankScheduleItems(scheduleItems, timezone, now);
  const rankedSchedule: ScheduleLoadRankedDay[] = ranked.dayGroups.map((group) => ({ date: group.dateKey, items: group.items.map(toRankedItem) }));
  const overdueItems: ScheduleLoadOverdueItem[] = ranked.overdueItems.map((item) => ({
    ...toRankedItem(item),
    date: zonedDateKey(item.dueAt, timezone),
  }));

  return { scheduleItems, overdueItems, rankedSchedule, courses };
}

const WINDOWED_COURSE_ITEM_CAP = 30;
const UNSCOPED_COURSE_LOOKAHEAD_DAYS = 90;
const UNSCOPED_COURSE_ITEM_CAP = 5;
// Generous sanity ceiling for the supplemental "still overdue, from any past
// day" queries -- same spirit as the window-scoped queries' own .limit(20),
// not a "top N most important" cap (ranking/truncation for narration
// purposes happens downstream, in rankScheduleItems).
const OVERDUE_ITEM_CAP = 20;

/**
 * Expands every course's recurring meeting_blocks into dated ScheduleItems
 * ("kind: course") for the resolved window -- runs identically for self and
 * person-scoped calls, since `courses` here is already the correctly-scoped
 * list from coursesQuery's own .eq/.is split (no new personId branching
 * needed). `dateKeys` is the bounded window's {startDateKey,
 * endDateKeyExclusive} (today/tomorrow/week/date); when null ("unscoped"),
 * scans forward day-by-day from `todayKeyForUnscoped` for parity with the
 * "next N upcoming" treatment already given to deadlines/tasks/todos above.
 */
function buildCourseScheduleItems(
  courses: ScheduleLoadCourse[],
  dateKeys: { startDateKey: string; endDateKeyExclusive: string } | null,
  todayKeyForUnscoped: string | undefined,
  timezone: string,
): ScheduleItem[] {
  if (courses.length === 0) return [];

  const dateKeysToExpand = dateKeys
    ? enumerateDateKeys(dateKeys.startDateKey, dateKeys.endDateKeyExclusive)
    : enumerateDateKeys(todayKeyForUnscoped!, addDaysToDateKey(todayKeyForUnscoped!, UNSCOPED_COURSE_LOOKAHEAD_DAYS));

  const items: ScheduleItem[] = [];
  for (const course of courses) {
    // Through the occurrence resolver, so a class cancelled, shortened or moved for one date is reported as it really is.
    for (const occurrence of resolveOccurrencesOnDates(course, dateKeysToExpand)) {
      const [year, month, day] = occurrence.date.split("-").map(Number);
      const dueAt = new Date(localMidnightUtc(year, month, day, timezone).getTime() + occurrence.startMinutes * 60_000);
      const timeRange = `${formatMinutesOfDay(occurrence.startMinutes)}–${formatMinutesOfDay(occurrence.endMinutes)}`;
      items.push({
        // A moved-in occurrence can share a date and start with that day's own one; the series date keeps ids unique.
        id: `course:${course.id}:${occurrence.date}:${occurrence.originalStartMinutes}${occurrence.isOverridden ? `:from-${occurrence.originalDate}` : ""}`,
        title: course.code ? `${course.code} ${course.name}` : course.name,
        dueAt,
        kind: "course",
        priority: null,
        context: course.location ? `${timeRange} in ${course.location}` : timeRange,
      });
    }
  }

  items.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  return items.slice(0, dateKeys ? WINDOWED_COURSE_ITEM_CAP : UNSCOPED_COURSE_ITEM_CAP);
}
