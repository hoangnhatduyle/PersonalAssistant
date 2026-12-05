import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadAboutContext, type AboutContextEntry } from "@/lib/about/assistant-context";
import type { Database } from "@/lib/supabase/types";
import { COURSE_GRADES, COURSE_REFLECTION_MAX_CHARS } from "@/lib/about/constants";
import { aboutMutationSchema, checkAboutMutation, toAboutPendingMutation } from "@/lib/about/mutation-schema";
import { checkFollowUpMutation, followUpMutationSchema, toFollowUpPendingMutation } from "@/lib/about/followup-mutation-schema";
import type { ArthurAccess } from "@/lib/assistant/access";
import { loadArthurAccess } from "@/lib/assistant/access-server";
import { applyAccessToContext } from "@/lib/voice/access-gate";
import type { PendingMutation } from "@/lib/voice/mutations";
import { getFirstOccurrenceEndOfDay } from "@/lib/deadlines/recurrence";
import { localEndOfTodayUtc } from "@/lib/voice/schedule-time-window";
import { MAX_REMINDER_LEAD_MINUTES } from "@/lib/reminders/lead-time";
import { MAX_APPOINTMENT_DURATION_MINUTES } from "@/lib/appointments/types";
import { MAX_ESTIMATED_HOURS, MAX_PROGRESS_NOTE_LENGTH } from "@/lib/api/schemas";
import {
  getValidDeadlineEvents,
  getValidEventEvents,
  getValidSessionEvents,
  getValidTaskEvents,
} from "@/lib/api/transitions";

// Shared across the deadline/task mutation variants below — mirrors
// supabase/migrations/0021_item_priority.sql's item_priority enum. A bare
// z.string() previously let the LLM emit any free text, which could fail
// the DB insert/update once the column became a strict enum.
//
// .default(null): gpt-4o-mini's JSON mode is not fully reliable about
// including every declared key when it has nothing to report for it —
// verified directly (a live "remind me to buy textbooks tomorrow at 5pm"
// call, no priority mentioned) that it sometimes omits `priority` entirely
// rather than emitting `null`, which a bare `.nullable()` (required key)
// rejects outright. Tolerate the omission as equivalent to null; an
// explicitly-provided invalid value is still rejected.
const itemPriorityMutationSchema = z.enum(["Low", "Medium", "High", "Urgent"]).nullable().default(null);

// Estimate + hand-set progress (0063_estimate_and_progress.sql). Same omission tolerance as
// priority (.default(null)). 0 percent is a real answer ("I haven't started"), so toPendingMutation
// checks these with `!== null`, never truthiness.
const estimatedHoursMutationSchema = z.number().positive().max(MAX_ESTIMATED_HOURS).nullable().default(null);
const progressPercentMutationSchema = z.number().int().min(0).max(100).nullable().default(null);
const progressNoteMutationSchema = z.string().trim().max(MAX_PROGRESS_NOTE_LENGTH).nullable().default(null);

// Deadline/Task/Session status fields only ever change through one of these
// explicit transition events (NC-API-002, mirrors src/lib/api/transitions.ts
// exactly) — never an arbitrary status value. `.default(null)` for the same
// omission-tolerance reason as itemPriorityMutationSchema above: only
// required (superRefine, below) when operation is actually "transition".
const deadlineTransitionEventSchema = z
  .enum(["user_marks_in_progress", "user_marks_submitted", "user_confirms_done", "user_cancels"])
  .nullable()
  .default(null);
const taskTransitionEventSchema = z.enum(["user_marks_done", "user_cancels"]).nullable().default(null);
const sessionTransitionEventSchema = z.enum(["user_marks_session_done", "user_marks_session_skipped", "user_reopens_session"]).nullable().default(null);
const eventTransitionEventSchema = z.enum(["user_marks_event_done", "user_marks_event_missed", "user_reopens_event"]).nullable().default(null);

// Email triage (src/lib/email-triage): the triage item a Deadline/Task/Event
// create was proposed from. Create-only and optional; omission is tolerated
// as null for the same reason as itemPriorityMutationSchema above.
const triageItemIdSchema = z.uuid().nullable().default(null);

const mutationSchemaBase = z.discriminatedUnion("target_type", [
  z.object({
    target_type: z.literal("course"),
    operation: z.enum(["create", "update", "delete"]),
    target_id: z.uuid().nullable(),
    name: z.string().nullable().default(null),
    code: z.string().nullable().default(null),
    term: z.string().nullable().default(null),
    // How a class went (update only). The reflection is added below what the user wrote (about/mutations.ts).
    grade: z.enum(COURSE_GRADES).nullable().default(null),
    reflection: z.string().trim().max(COURSE_REFLECTION_MAX_CHARS).nullable().default(null),
  }),
  aboutMutationSchema,
  followUpMutationSchema,
  z.object({
    target_type: z.literal("deadline"),
    operation: z.enum(["create", "update", "delete", "transition"]),
    target_id: z.uuid().nullable(),
    course_id: z.uuid().nullable(),
    title: z.string().nullable(),
    due_at: z.iso.datetime({ offset: true }).nullable(),
    priority: itemPriorityMutationSchema,
    estimated_hours: estimatedHoursMutationSchema,
    progress_percent: progressPercentMutationSchema,
    progress_note: progressNoteMutationSchema,
    event: deadlineTransitionEventSchema,
    // Weekly roll-forward recurrence (0041_deadline_recurrence.sql).
    // `recurring`: null = the user hasn't answered/been asked yet (the
    // conversational core asks a new Deadline create before proposing it --
    // see deadline-recurrence-gate.ts), false = one-off, true = repeats on
    // recurrence_days (0=Sunday..6=Saturday). All `.default(null)` for the
    // same omission-tolerance reason as itemPriorityMutationSchema above;
    // null is treated as one-off when mapped to a PendingMutation.
    recurring: z.boolean().nullable().default(null),
    recurrence_days: z.array(z.number().int().min(0).max(6)).max(7).nullable().default(null),
    recurrence_end_date: z.iso.date().nullable().default(null),
    // Cancelling a REPEATING deadline: null = not chosen yet (the core asks --
    // deadline-recurrence-gate.ts), "occurrence" = just this one, "series" =
    // every open occurrence + no more (cancel_deadline_series, 0042).
    cancel_scope: z.enum(["occurrence", "series"]).nullable().default(null),
    triage_item_id: triageItemIdSchema,
  }),
  z.object({
    target_type: z.literal("task"),
    // "duplicate": reopen a Done card by copying it into a fresh Open one --
    // see task-duplicate-gate.ts and duplicate_task (0052_duplicate_task.sql).
    // The user-facing words "duplicate" and "reopen" both map to this.
    operation: z.enum(["create", "update", "delete", "transition", "duplicate"]),
    target_id: z.uuid().nullable(),
    title: z.string().nullable(),
    due_at: z.iso.datetime({ offset: true }).nullable(),
    // null = no reminder-timing phrase present in the request (e.g. plain
    // "add a task to buy milk" with no "remind me" wording). 0 = an explicit
    // "remind me AT <time>" phrasing, meaning the reminder should fire
    // exactly at due_at rather than some minutes before it.
    reminder_lead_minutes: z.number().int().min(0).max(MAX_REMINDER_LEAD_MINUTES).nullable(),
    priority: itemPriorityMutationSchema,
    estimated_hours: estimatedHoursMutationSchema,
    progress_percent: progressPercentMutationSchema,
    progress_note: progressNoteMutationSchema,
    event: taskTransitionEventSchema,
    // Board merge (0029_board_merge.sql): optional Board List placement.
    // null on create = Miscellaneous; null on update = leave list_id unchanged
    // (see toPendingMutation's due_at-style "!== null means explicit" rule).
    list_id: z.uuid().nullable().default(null),
    triage_item_id: triageItemIdSchema,
  }),
  z.object({
    target_type: z.literal("note"),
    operation: z.enum(["create", "update", "delete"]),
    target_id: z.uuid().nullable(),
    body: z.string().nullable(),
  }),
  z.object({
    target_type: z.literal("reminder"),
    operation: z.literal("acknowledge"),
    target_id: z.uuid(),
    event: z.enum(["user_acknowledges", "user_dismisses", "user_snoozes"]),
    snooze_until: z.iso.datetime({ offset: true }).nullable(),
  }),
  // Deadline Sessions (appointments rows tagged category "Session"). "update" is
  // deliberately narrow: only the session's estimate (duration_minutes) and its
  // hand-set progress/note. A session's title/date/time are not changeable by voice,
  // matching what the conversation prompt tells the model.
  z.object({
    target_type: z.literal("session"),
    operation: z.enum(["create", "update", "delete", "transition"]),
    target_id: z.uuid().nullable(),
    deadline_id: z.uuid().nullable(),
    title: z.string().nullable(),
    date: z.iso.date().nullable(),
    time: z.string().nullable(),
    duration_minutes: z.number().int().positive().nullable(),
    progress_percent: progressPercentMutationSchema,
    progress_note: progressNoteMutationSchema,
    event: sessionTransitionEventSchema,
  }),
  // Board List (todo_lists row). A Task is placed into one via the "task"
  // branch's own list_id field above; there's no separate "item" target_type
  // anymore (board merge, 0029_board_merge.sql).
  z.object({
    target_type: z.literal("todo_list"),
    operation: z.enum(["create", "update", "delete"]),
    target_id: z.uuid().nullable(),
    course_id: z.uuid().nullable(),
    name: z.string().nullable(),
  }),
  // General Appointments/Events (appointments rows with deadline_id null,
  // category anything but "Session") -- the other, non-Session branch of the
  // same appointments table "session" above covers. Unlike a Session, an
  // Event needs a real start time + duration (mirrors POST /api/appointments'
  // own runtime requirement for a non-Session, non-recurring appointment),
  // enforced below in superRefine.
  z.object({
    target_type: z.literal("event"),
    operation: z.enum(["create", "update", "delete", "transition"]),
    target_id: z.uuid().nullable(),
    title: z.string().nullable(),
    date: z.iso.date().nullable(),
    time: z.string().nullable(),
    // Capped at 24h (MAX_APPOINTMENT_DURATION_MINUTES) so a multi-day request
    // can't collapse into one appointment spanning several calendar days --
    // the model must propose one appointment per day instead (see the
    // Appointment/Event paragraph in conversation-core.ts's system prompt).
    duration_minutes: z
      .number()
      .int()
      .positive()
      .max(MAX_APPOINTMENT_DURATION_MINUTES, "duration_minutes cannot exceed 1440 (24 hours) -- propose one appointment per day instead for anything spanning multiple days")
      .nullable(),
    location: z.string().nullable(),
    event: eventTransitionEventSchema,
    triage_item_id: triageItemIdSchema,
  }),
]);

function requireTargetIdUnlessCreate(
  value: { operation: string; target_id: string | null },
  ctx: z.RefinementCtx,
): void {
  if (value.operation !== "create" && !value.target_id) {
    ctx.addIssue({ code: "custom", message: `target_id is required when operation is "${value.operation}"`, path: ["target_id"] });
  }
}

// Review finding (code/typescript/security reviewers, independently):
// target_id and the per-entity fields were nullable regardless of
// `operation`, relying on toPendingMutation's `!` non-null assertions
// (compile-time only) to keep a null value out of a PendingMutation.
// Enforce every such invariant in the schema itself instead, so a
// schema-violating LLM response fails validation cleanly rather than
// producing a runtime `null` typed as `string`.
export const mutationSchema = mutationSchemaBase.superRefine((value, ctx) => {
  switch (value.target_type) {
    case "about_entry":
      checkAboutMutation(value, ctx);
      return;
    case "follow_up":
      checkFollowUpMutation(value, ctx);
      return;
    case "course": {
      requireTargetIdUnlessCreate(value, ctx);
      if (value.operation === "create" && !value.name) {
        ctx.addIssue({ code: "custom", message: "name is required to create a course", path: ["name"] });
      }
      if (value.operation === "create" && (value.grade || value.reflection)) {
        ctx.addIssue({ code: "custom", message: "record a grade or reflection with an update, once the course exists", path: ["grade"] });
      }
      return;
    }
    case "deadline": {
      const seriesCancel = value.operation === "transition" && value.event === "user_cancels" && value.cancel_scope === "series";
      // Whole-series cancel does not need a specific occurrence: the gate
      // fills target_id from the unique matching series, or asks which series.
      if (!seriesCancel) requireTargetIdUnlessCreate(value, ctx);
      // due_at is intentionally NOT required here (unlike course_id/title) --
      // toPendingMutation defaults a create's missing due_at to end-of-today
      // in the user's timezone, so a deadline with no date given still
      // resolves to a real instant instead of failing validation.
      if (value.operation === "create" && (!value.course_id || !value.title)) {
        ctx.addIssue({ code: "custom", message: "course_id and title are required to create a deadline", path: ["title"] });
      }
      if (value.operation === "update" && value.course_id) {
        ctx.addIssue({
          code: "custom",
          message: "course_id cannot be changed on a deadline update — a Deadline's course is fixed at create time",
          path: ["course_id"],
        });
      }
      if (value.operation === "transition" && !value.event) {
        ctx.addIssue({ code: "custom", message: "event is required for a transition operation", path: ["event"] });
      }
      if (value.recurring === true && (value.recurrence_days?.length ?? 0) === 0) {
        ctx.addIssue({ code: "custom", message: "recurrence_days is required when recurring is true", path: ["recurrence_days"] });
      }
      return;
    }
    case "task": {
      requireTargetIdUnlessCreate(value, ctx);
      if (value.operation === "create" && !value.title) {
        ctx.addIssue({ code: "custom", message: "title is required to create a task", path: ["title"] });
      }
      if (value.operation === "transition" && !value.event) {
        ctx.addIssue({ code: "custom", message: "event is required for a transition operation", path: ["event"] });
      }
      return;
    }
    case "note": {
      requireTargetIdUnlessCreate(value, ctx);
      if (value.operation === "create" && !value.body) {
        ctx.addIssue({ code: "custom", message: "body is required to create a note", path: ["body"] });
      }
      return;
    }
    case "reminder": {
      if (value.event === "user_snoozes" && !value.snooze_until) {
        ctx.addIssue({ code: "custom", message: "snooze_until is required for user_snoozes", path: ["snooze_until"] });
      }
      return;
    }
    case "session": {
      requireTargetIdUnlessCreate(value, ctx);
      if (value.operation === "create" && (!value.deadline_id || !value.title || !value.date)) {
        ctx.addIssue({ code: "custom", message: "deadline_id, title, and date are required to create a session", path: ["title"] });
      }
      if (value.operation === "transition" && !value.event) {
        ctx.addIssue({ code: "custom", message: "event is required for a transition operation", path: ["event"] });
      }
      return;
    }
    case "todo_list": {
      requireTargetIdUnlessCreate(value, ctx);
      if (value.operation === "create" && !value.name) {
        ctx.addIssue({ code: "custom", message: "name is required to create a Board List", path: ["name"] });
      }
      return;
    }
    case "event": {
      requireTargetIdUnlessCreate(value, ctx);
      // Mirrors POST /api/appointments' own runtime check for a non-Session,
      // non-recurring appointment -- an Event always needs a real start time
      // and duration, unlike a Deadline Session's optional free-text time.
      if (value.operation === "create" && (!value.title || !value.date || !value.time || !value.duration_minutes)) {
        ctx.addIssue({
          code: "custom",
          message: "title, date, time, and duration_minutes are required to create an Event",
          path: ["title"],
        });
      }
      if (value.operation === "transition" && !value.event) {
        ctx.addIssue({ code: "custom", message: "event is required for a transition operation", path: ["event"] });
      }
      return;
    }
  }
});

export type RawMutation = z.infer<typeof mutationSchema>;

/**
 * One item of propose_mutation's additional_steps array (tools.ts) -- the
 * general multi-step command queue mechanism (a same-pattern-repeated-daily
 * Event, or a compound request naming multiple distinct targets). Each item
 * is a *complete*, independently-valid mutation, validated through the exact
 * same mutationSchema (including its per-target-type superRefine
 * completeness checks) every top-level propose_mutation call is, plus its
 * own one-line summary for its own confirmation prompt once session.ts's
 * confirmVoiceSession pops it off the queue. z.intersection (rather than
 * declaring `summary` on each of mutationSchemaBase's own branches) is what
 * lets `summary` survive parsing -- a plain (non-strict) zod object branch
 * would otherwise silently strip it as an unrecognized key, the same reason
 * propose_mutation's own confidence/summary fields are parsed separately
 * from the mutation payload in conversation-core.ts's parseProposeMutationArgs.
 */
export const queuedMutationStepSchema = z.intersection(mutationSchema, z.object({ summary: z.string().trim().min(1) }));
export type RawQueuedMutationStep = z.infer<typeof queuedMutationStepSchema>;

// Capped at 20 -- a technical safety net against a pathological response,
// not a realistic product limit (mirrors MAX_TOOL_CALL_ITERATIONS's own
// role in conversation-core.ts).
export const additionalStepsSchema = z.array(queuedMutationStepSchema).max(20).nullable().default(null);

/**
 * The same discriminated union as mutationSchema, WITHOUT its superRefine
 * per-operation completeness checks -- used by save_mutation_draft
 * (conversation-core.ts), which by definition may be missing a required
 * field. Structurally identical output type to RawMutation (superRefine
 * never changes the inferred type, only adds validation), so a draft and a
 * complete mutation share the same RawMutation shape -- only mutationSchema
 * additionally guarantees completeness for the given operation.
 */
export const mutationDraftSchema = mutationSchemaBase;

/**
 * The transition events that are legal from an entity's CURRENT status,
 * derived from src/lib/api/transitions.ts -- the same tables the API route and
 * the DB guard trigger enforce, and the same helpers the UI uses to gate its
 * status dropdown.
 *
 * Listed per entity rather than left to the model to infer from the prompt's
 * prose. `event`'s tool-schema enum can only be the union of every
 * target_type's vocabulary (a flat JSON schema cannot discriminate on
 * target_type, let alone on a row's status), so without this the model had no
 * way to tell that "mark done" is unreachable from "Not Started" -- and
 * reliably proposed it anyway at 0.97+ confidence.
 */
type ValidEvents = { validEvents: string[] };

export interface EntityContext {
  /** Present only when the user has limited what he may see or change (voice/access-gate.ts). */
  access?: ArthurAccess;
  accessLimits?: string;
  // code is what a student says out loud ("PHYS 6540"); the name alone never
  // matches a spoken code, which once made a deadline create unresolvable.
  // term/dates/grade/reflection are present only when recorded.
  courses: Array<{
    id: string;
    code: string | null;
    name: string;
    term?: string;
    starts?: string;
    ends?: string;
    grade?: string;
    reflection?: string;
  }>;
  // What the user wrote under "About me" (current and planned), see about/assistant-context.ts.
  aboutEntries?: AboutContextEntry[];
  /** Set when some of it did not fit: get_about has the rest. */
  aboutTruncated?: boolean;
  // due_at/status/recurring: every occurrence of a repeating deadline is its
  // own row with the SAME title, so due date (and status) is what tells them
  // apart; `recurring` drives the cancel-scope question.
  deadlines: Array<
    { id: string; title: string; course_id: string; due_at: string; status: Database["public"]["Enums"]["deadline_status"]; recurring: boolean } & ValidEvents
  >;
  // list_id (board merge, 0029_board_merge.sql) -- lets the model match "the
  // task in my grocery list" against the right Task when a title alone is
  // ambiguous, the same way a deadline's course_id disambiguates it.
  // completed_at is set on Done tasks only: several completed cards can share
  // one title (every "duplicate" of a card that was then finished again), and
  // task-duplicate-gate.ts picks the most recently finished one.
  tasks: Array<
    {
      id: string;
      title: string;
      list_id: string | null;
      status: Database["public"]["Enums"]["task_status"];
      completed_at?: string;
    } & ValidEvents
  >;
  // Board Lists (todo_lists, 0015_course_todos.sql) -- for resolving a
  // Task's list_id, or an existing list's id by name, the same "id from the
  // entity context, never invented" pattern as deadlines/tasks above.
  todoLists: Array<{ id: string; name: string; course_id: string | null }>;
  // Deadline Sessions (0025_deadline_sessions.sql) -- appointments rows
  // tagged category "Session", for resolving an existing session's id to
  // delete/mark done/mark skipped. The date tells one deadline's sessions apart.
  sessions: Array<{ id: string; title: string; deadline_id: string | null; date: string; status: Database["public"]["Enums"]["session_status"] } & ValidEvents>;
  // General Appointments/Events (appointments rows, category != "Session")
  // -- for matching an existing one by title on an update/delete/transition,
  // the same "id from the entity context, never invented" pattern as
  // deadlines/tasks/sessions above.
  appointments: Array<
    { id: string; title: string; date: string; time: string | null; status: Database["public"]["Enums"]["event_status"] } & ValidEvents
  >;
  // Bug fix: without this, mutation-vs-read-only classification had zero
  // visibility into what the user's knowledge base actually contains, so a
  // request naming a saved source by its own title/topic (e.g. "test the
  // bucket list" against a source titled "My Girlfriend (Tien) Bucket
  // List") had no anchor to recognize it as a read-only lookup — it fell
  // back to treating the bare imperative as an instruction to create a
  // task literally titled that. Titles only (no content) — same shape/cost
  // as the courses/deadlines/tasks lists above, just enough for the model
  // to match a reference.
  knowledgeSources: Array<{ id: string; title: string }>;
  // Tracked People (0013_people.sql) the model may resolve "my sister"/
  // "Châu" against for get_person_schedule's person_id arg -- id + name +
  // relationship only, never any of that person's own items (those stay
  // excluded from courses/deadlines/tasks above by the person_id IS NULL
  // filter, unchanged).
  people: Array<{ id: string; name: string; relationship: string | null }>;
}

/** A long reflection is cut here; get_about returns it whole. */
const COURSE_REFLECTION_CONTEXT_CHARS = 300;

type ContextCourseRow = Pick<
  Database["public"]["Tables"]["courses"]["Row"],
  "id" | "code" | "name" | "term" | "recurrence_start_date" | "recurrence_end_date" | "grade" | "reflection"
>;

function toContextCourse({ id, code, name, term, recurrence_start_date: starts, recurrence_end_date: ends, grade, reflection }: ContextCourseRow): EntityContext["courses"][number] {
  return {
    id,
    code,
    name,
    ...(term ? { term } : {}),
    ...(starts ? { starts } : {}),
    ...(ends ? { ends } : {}),
    ...(grade ? { grade } : {}),
    ...(reflection ? { reflection: reflection.slice(0, COURSE_REFLECTION_CONTEXT_CHARS) } : {}),
  };
}

export async function loadEntityContext(supabase: SupabaseClient<Database>, userId: string): Promise<EntityContext> {
  // person_id IS NULL excludes rows tagged to a tracked Person (0013_people.sql
  // -- e.g. a family member's courses/tasks/deadlines an account owner tracks
  // under their own user_id). Without this, a mutation (or, since the 2h
  // merge, any conversational turn) could reference or target another
  // tracked person's item by id — mirrors the same filter in
  // src/lib/voice/schedule-loader.ts's loadSchedule and
  // src/app/api/intelligence/route.ts. todo_lists and appointments have no
  // person_id column at all (Board Lists and Deadline Sessions are
  // owner-only concepts — see schedule-loader.ts's own includeOwnerOnlyData
  // comment), so those two queries need no such filter.
  const [
    { data: courses },
    { data: deadlines },
    { data: tasks },
    { data: todoLists },
    { data: sessions },
    { data: appointments },
    { data: knowledgeSources },
    { data: people },
    about,
    access,
  ] = await Promise.all([
    supabase.from("courses").select("id, code, name, term, recurrence_start_date, recurrence_end_date, grade, reflection").eq("user_id", userId).is("person_id", null).is("deleted_at", null),
    supabase.from("deadlines").select("id, title, course_id, due_at, status, recurrence_days").eq("user_id", userId).is("person_id", null).is("deleted_at", null),
    supabase.from("tasks").select("id, title, list_id, status, completed_at").eq("user_id", userId).is("person_id", null).is("deleted_at", null),
    supabase.from("todo_lists").select("id, name, course_id").eq("user_id", userId).is("deleted_at", null),
    supabase.from("appointments").select("id, title, deadline_id, date, session_status").eq("user_id", userId).eq("category", "Session").is("deleted_at", null),
    // Same owner-only, not-deleted filter schedule-loader.ts's loadSchedule
    // already applies for the general-Events branch of this same table.
    supabase.from("appointments").select("id, title, date, time, event_status").eq("user_id", userId).neq("category", "Session").is("deleted_at", null),
    supabase.from("knowledge_sources").select("id, title").eq("user_id", userId).eq("status", "Ready"),
    supabase.from("people").select("id, name, relationship").eq("user_id", userId).is("deleted_at", null),
    loadAboutContext(supabase, userId),
    loadArthurAccess(supabase, userId),
  ]);
  const everything: EntityContext = {
    courses: (courses ?? []).map(toContextCourse),
    ...(about.entries.length > 0 ? { aboutEntries: about.entries } : {}),
    ...(about.truncated ? { aboutTruncated: true } : {}),
    // A repeating series adds one row per occurrence forever; its finished
    // (Completed/Cancelled) occurrences can never be acted on again, so they
    // stay out of every prompt. One-off deadlines are listed in every status,
    // exactly as before.
    deadlines: (deadlines ?? [])
      .filter((deadline) => deadline.recurrence_days.length === 0 || (deadline.status !== "Completed" && deadline.status !== "Cancelled"))
      .map(({ recurrence_days, ...deadline }) => ({
        ...deadline,
        recurring: recurrence_days.length > 0,
        validEvents: getValidDeadlineEvents(deadline.status),
      })),
    tasks: (tasks ?? []).map(({ completed_at, ...task }) => ({
      ...task,
      ...(task.status === "Done" && completed_at ? { completed_at } : {}),
      validEvents: getValidTaskEvents(task.status),
    })),
    todoLists: todoLists ?? [],
    // session_status/event_status are nullable columns on the shared
    // appointments table; a row that has never transitioned reads as "planned",
    // which is what both guard triggers treat null as.
    sessions: (sessions ?? []).map(({ session_status, ...session }) => {
      const status = session_status ?? "planned";
      return { ...session, status, validEvents: getValidSessionEvents(status) };
    }),
    appointments: (appointments ?? []).map(({ event_status, ...appointment }) => {
      const status = event_status ?? "planned";
      return { ...appointment, status, validEvents: getValidEventEvents(status) };
    }),
    knowledgeSources: knowledgeSources ?? [],
    people: people ?? [],
  };
  return applyAccessToContext(everything, access);
}

/**
 * The anchor the conversational core needs so relative date/time phrases
 * ("tomorrow at 5pm") resolve against the user's actual timezone rather
 * than the model's own guess. Falls back to "UTC" (matches
 * DEFAULT_USER_PREFERENCES.timezone) when the user has never saved a
 * preferences row.
 */
export async function loadUserTimezone(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  const { data } = await supabase.from("user_preferences").select("timezone").eq("user_id", userId).maybeSingle();
  return data?.timezone ?? "UTC";
}

type RawDeadlineMutation = Extract<RawMutation, { target_type: "deadline" }>;

/** The stored repeat rule for a deadline mutation, or nothing when it isn't (confirmed) recurring -- null/false both mean one-off. */
function recurrenceFields(raw: RawDeadlineMutation): { recurrence_days?: number[]; recurrence_end_date?: string | null } {
  if (raw.recurring !== true || !raw.recurrence_days?.length) return {};
  return {
    recurrence_days: [...new Set(raw.recurrence_days)].sort((a, b) => a - b),
    recurrence_end_date: raw.recurrence_end_date,
  };
}

/** A Deadline create with no due_at: end of today, or -- for a recurring one -- end of its first selected weekday on/after today. */
function defaultDeadlineDueAt(raw: RawDeadlineMutation, now: Date, timeZone: string): string {
  const days = raw.recurring === true ? raw.recurrence_days ?? [] : [];
  return getFirstOccurrenceEndOfDay(days, timeZone, now) ?? localEndOfTodayUtc(now, timeZone).toISOString();
}

/**
 * The estimate/progress fields a Deadline or Task create/update may carry. Each is included only when the
 * user actually said it (not null): 0 percent is a real answer, so these are `!== null` checks, never truthiness.
 */
function estimateAndProgressFields(raw: {
  estimated_hours: number | null;
  progress_percent: number | null;
  progress_note: string | null;
}): { estimated_hours?: number; progress_percent?: number; progress_note?: string } {
  return {
    ...(raw.estimated_hours !== null ? { estimated_hours: raw.estimated_hours } : {}),
    ...(raw.progress_percent !== null ? { progress_percent: raw.progress_percent } : {}),
    ...(raw.progress_note ? { progress_note: raw.progress_note } : {}),
  };
}

/**
 * mutationSchema's superRefine above guarantees every field this function
 * asserts non-null on (`!`) is actually present for the given operation —
 * these are no longer bare compile-time-only assertions papering over a
 * runtime gap; a schema-violating response never reaches this function.
 *
 * `now`/`timeZone` are only used to default a Deadline create's missing
 * due_at to end-of-today in the user's own timezone (a Task's due_at is
 * legitimately nullable by product design — e.g. an undated shopping item —
 * so it is deliberately left as-is here, unlike priority below).
 */
export function toPendingMutation(raw: RawMutation, now: Date, timeZone: string): PendingMutation {
  switch (raw.target_type) {
    case "about_entry":
      return toAboutPendingMutation(raw);
    case "follow_up":
      return toFollowUpPendingMutation(raw);
    case "course": {
      if (raw.operation === "delete") {
        return { targetType: "course", operation: "delete", targetId: raw.target_id! };
      }
      if (raw.operation === "create") {
        return {
          targetType: "course",
          operation: "create",
          payload: { name: raw.name!, ...(raw.code ? { code: raw.code } : {}), ...(raw.term ? { term: raw.term } : {}) },
        };
      }
      return {
        targetType: "course",
        operation: "update",
        targetId: raw.target_id!,
        payload: {
          ...(raw.name ? { name: raw.name } : {}),
          ...(raw.code ? { code: raw.code } : {}),
          ...(raw.term ? { term: raw.term } : {}),
          ...(raw.grade ? { grade: raw.grade } : {}),
          ...(raw.reflection ? { reflection: raw.reflection } : {}),
        },
      };
    }
    case "deadline": {
      if (raw.operation === "create") {
        return {
          targetType: "deadline",
          operation: "create",
          payload: {
            course_id: raw.course_id!,
            title: raw.title!,
            // Default to end-of-today (user's own timezone) when the user
            // gave no date, rather than failing — a Deadline always needs a
            // due-by instant, unlike a Task.
            due_at: raw.due_at ?? defaultDeadlineDueAt(raw, now, timeZone),
            priority: raw.priority ?? "Medium",
            ...estimateAndProgressFields(raw),
            ...recurrenceFields(raw),
          },
          ...(raw.triage_item_id ? { triageItemId: raw.triage_item_id } : {}),
        };
      }
      if (raw.operation === "delete") {
        return { targetType: "deadline", operation: "delete", targetId: raw.target_id! };
      }
      if (raw.operation === "transition") {
        return {
          targetType: "deadline",
          operation: "transition",
          targetId: raw.target_id!,
          event: raw.event!,
          ...(raw.event === "user_cancels" && raw.cancel_scope ? { cancelScope: raw.cancel_scope } : {}),
        };
      }
      return {
        targetType: "deadline",
        operation: "update",
        targetId: raw.target_id!,
        payload: {
          ...(raw.title ? { title: raw.title } : {}),
          ...(raw.due_at ? { due_at: raw.due_at } : {}),
          ...(raw.priority ? { priority: raw.priority } : {}),
          ...estimateAndProgressFields(raw),
          // recurring null = leave the rule alone; true sets it; false clears it.
          ...(raw.recurring === false ? { recurrence_days: [], recurrence_end_date: null } : recurrenceFields(raw)),
        },
      };
    }
    case "task": {
      if (raw.operation === "create") {
        return {
          targetType: "task",
          operation: "create",
          payload: {
            title: raw.title!,
            due_at: raw.due_at,
            ...(raw.reminder_lead_minutes !== null ? { reminder_lead_minutes: raw.reminder_lead_minutes } : {}),
            // Same Medium default as a Deadline create -- but a Task's
            // due_at itself stays null when unspecified (an undated Task,
            // e.g. a shopping item, is a legitimate product state).
            priority: raw.priority ?? "Medium",
            ...estimateAndProgressFields(raw),
            ...(raw.list_id ? { list_id: raw.list_id } : {}),
          },
          ...(raw.triage_item_id ? { triageItemId: raw.triage_item_id } : {}),
        };
      }
      if (raw.operation === "delete") {
        return { targetType: "task", operation: "delete", targetId: raw.target_id! };
      }
      if (raw.operation === "duplicate") {
        // due_at here is the NEW card's due date (the copy never inherits the original's).
        return { targetType: "task", operation: "duplicate", targetId: raw.target_id!, ...(raw.due_at ? { dueAt: raw.due_at } : {}) };
      }
      if (raw.operation === "transition") {
        return { targetType: "task", operation: "transition", targetId: raw.target_id!, event: raw.event! };
      }
      return {
        targetType: "task",
        operation: "update",
        targetId: raw.target_id!,
        payload: {
          ...(raw.title ? { title: raw.title } : {}),
          ...(raw.due_at !== null ? { due_at: raw.due_at } : {}),
          ...(raw.reminder_lead_minutes !== null ? { reminder_lead_minutes: raw.reminder_lead_minutes } : {}),
          ...(raw.priority ? { priority: raw.priority } : {}),
          ...estimateAndProgressFields(raw),
          // Same omission-tolerant convention as priority above (list_id
          // also defaults to null when the model omits it) — a mentioned
          // list_id moves the Task into it; unmentioned leaves it
          // unchanged. Voice has no way to explicitly move a Task back to
          // Miscellaneous via update; only the create path sets it to "none".
          ...(raw.list_id ? { list_id: raw.list_id } : {}),
        },
      };
    }
    case "note": {
      if (raw.operation === "create") {
        return { targetType: "note", operation: "create", payload: { body: raw.body! } };
      }
      if (raw.operation === "delete") {
        return { targetType: "note", operation: "delete", targetId: raw.target_id! };
      }
      return { targetType: "note", operation: "update", targetId: raw.target_id!, payload: { ...(raw.body ? { body: raw.body } : {}) } };
    }
    case "reminder":
      return {
        targetType: "reminder",
        operation: "acknowledge",
        targetId: raw.target_id,
        event: raw.event,
        snoozeUntil: raw.snooze_until ?? undefined,
      };
    case "session": {
      if (raw.operation === "create") {
        return {
          targetType: "session",
          operation: "create",
          payload: {
            deadline_id: raw.deadline_id!,
            title: raw.title!,
            date: raw.date!,
            ...(raw.time ? { time: raw.time } : {}),
            ...(raw.duration_minutes !== null ? { duration_minutes: raw.duration_minutes } : {}),
          },
        };
      }
      if (raw.operation === "delete") {
        return { targetType: "session", operation: "delete", targetId: raw.target_id! };
      }
      if (raw.operation === "update") {
        // Estimate (duration_minutes) and progress only -- see the session branch of mutationSchemaBase.
        return {
          targetType: "session",
          operation: "update",
          targetId: raw.target_id!,
          payload: {
            ...(raw.duration_minutes !== null ? { duration_minutes: raw.duration_minutes } : {}),
            ...(raw.progress_percent !== null ? { progress_percent: raw.progress_percent } : {}),
            ...(raw.progress_note ? { progress_note: raw.progress_note } : {}),
          },
        };
      }
      return { targetType: "session", operation: "transition", targetId: raw.target_id!, event: raw.event! };
    }
    case "event": {
      if (raw.operation === "create") {
        return {
          targetType: "event",
          operation: "create",
          payload: {
            title: raw.title!,
            date: raw.date!,
            time: raw.time!,
            duration_minutes: raw.duration_minutes!,
            ...(raw.location ? { location: raw.location } : {}),
          },
          ...(raw.triage_item_id ? { triageItemId: raw.triage_item_id } : {}),
        };
      }
      if (raw.operation === "delete") {
        return { targetType: "event", operation: "delete", targetId: raw.target_id! };
      }
      if (raw.operation === "transition") {
        return { targetType: "event", operation: "transition", targetId: raw.target_id!, event: raw.event! };
      }
      return {
        targetType: "event",
        operation: "update",
        targetId: raw.target_id!,
        payload: {
          ...(raw.title ? { title: raw.title } : {}),
          ...(raw.date ? { date: raw.date } : {}),
          ...(raw.time ? { time: raw.time } : {}),
          ...(raw.duration_minutes !== null ? { duration_minutes: raw.duration_minutes } : {}),
          ...(raw.location ? { location: raw.location } : {}),
        },
      };
    }
    case "todo_list": {
      if (raw.operation === "create") {
        return {
          targetType: "todo_list",
          operation: "create",
          payload: { name: raw.name!, ...(raw.course_id ? { course_id: raw.course_id } : {}) },
        };
      }
      if (raw.operation === "delete") {
        return { targetType: "todo_list", operation: "delete", targetId: raw.target_id! };
      }
      return {
        targetType: "todo_list",
        operation: "update",
        targetId: raw.target_id!,
        payload: {
          ...(raw.name ? { name: raw.name } : {}),
          ...(raw.course_id ? { course_id: raw.course_id } : {}),
        },
      };
    }
  }
}
