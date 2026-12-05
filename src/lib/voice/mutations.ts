import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import type { AboutPendingMutation } from "@/lib/about/mutation-schema";
import type { FollowUpPendingMutation } from "@/lib/about/followup-mutation-schema";
import { executeFollowUpMutation } from "@/lib/about/followups";
import { executeAboutMutation, withAppendedReflection } from "@/lib/about/mutations";
import type {
  AppointmentPatch,
  AppointmentPayload,
  CoursePatch,
  CoursePayload,
  DeadlinePatch,
  DeadlinePayload,
  NotePatch,
  NotePayload,
  TaskPatch,
  TaskPayload,
  TodoListPatch,
  TodoListPayload,
} from "@/lib/api/schemas";
import { syncReminderForTarget } from "@/lib/api/reminders";
import { cancelDeadlineSeries } from "@/lib/api/deadline-recurrence";
import { cascadeDeleteCourse, cascadeDeleteTask, cascadeDeleteTodoList } from "@/lib/api/cascade";
import { applyRecurringEventTransition } from "@/lib/api/appointment-occurrence-transition";
import type { MeetingBlock } from "@/lib/calendar/recurrence";
import { getRelevantOccurrenceKey } from "@/lib/appointments/occurrence-status";
import { OCCURRENCE_OVERRIDES_EMBED } from "@/lib/api/occurrence-overrides";
import type { OccurrenceOverrideRow } from "@/lib/api/entity-types";
import {
  resolveDeadlineTransition,
  resolveEventTransition,
  resolveReminderTransition,
  resolveSessionTransition,
  resolveTaskTransition,
  type DeadlineTransitionEvent,
  type EventTransitionEvent,
  type ReminderTransitionEvent,
  type SessionTransitionEvent,
  type TaskTransitionEvent,
  type DeadlineCancelScope,
} from "@/lib/api/transitions";

/** A Deadline Session create's fields — deadline_id is always required and non-null here, unlike AppointmentPayload's own optional/nullable field (a session always links to the deadline it was created for). */
export interface SessionCreatePayload {
  deadline_id: string;
  title: string;
  date: string;
  time?: string;
  duration_minutes?: number;
}

/** The only fields voice may change on an existing Deadline Session. */
export interface SessionUpdatePayload {
  duration_minutes?: number;
  progress_percent?: number;
  progress_note?: string;
}

/**
 * SPEC-VOICE-005 shared_schemas' pending_mutation: the parsed target entity
 * type/id, operation, and payload persisted verbatim at AwaitingConfirmation
 * time (SPEC-API-005 AC-3) and executed unchanged on user_confirms (AC-6) —
 * never re-derived from a fresh intent-resolution pass. Must stay JSON-safe
 * (stored in voice_sessions.pending_mutation jsonb).
 */
export type PendingMutation =
  | AboutPendingMutation
  | FollowUpPendingMutation
  | { targetType: "course"; operation: "create"; payload: CoursePayload }
  | { targetType: "course"; operation: "update"; targetId: string; payload: CoursePatch }
  | { targetType: "course"; operation: "delete"; targetId: string }
  // triageItemId (Deadline/Task/Event create only): the email-triage item this was proposed from -- marked "acted" by confirmVoiceSession once the create succeeds (src/lib/email-triage/store.ts).
  | { targetType: "deadline"; operation: "create"; payload: DeadlinePayload; triageItemId?: string }
  | { targetType: "deadline"; operation: "update"; targetId: string; payload: DeadlinePatch }
  | { targetType: "deadline"; operation: "delete"; targetId: string }
  // cancelScope only matters for user_cancels on a recurring deadline (default: just this occurrence) -- see cancel_deadline_series, 0042_deadline_series.sql.
  | { targetType: "deadline"; operation: "transition"; targetId: string; event: DeadlineTransitionEvent; cancelScope?: DeadlineCancelScope }
  | { targetType: "task"; operation: "create"; payload: TaskPayload; triageItemId?: string }
  | { targetType: "task"; operation: "update"; targetId: string; payload: TaskPatch }
  | { targetType: "task"; operation: "delete"; targetId: string }
  | { targetType: "task"; operation: "transition"; targetId: string; event: TaskTransitionEvent }
  // Reopens a Done card by copying it into a fresh Open one (duplicate_task, 0052_duplicate_task.sql); dueAt is the copy's own new due date.
  | { targetType: "task"; operation: "duplicate"; targetId: string; dueAt?: string }
  | { targetType: "note"; operation: "create"; payload: NotePayload }
  | { targetType: "note"; operation: "update"; targetId: string; payload: NotePatch }
  | { targetType: "note"; operation: "delete"; targetId: string }
  | { targetType: "reminder"; operation: "acknowledge"; targetId: string; event: ReminderTransitionEvent; snoozeUntil?: string }
  | { targetType: "session"; operation: "create"; payload: SessionCreatePayload }
  // Narrow on purpose: a session's estimate (duration_minutes) and its hand-set progress/note only -- its title/date/time stay unchangeable by voice.
  | { targetType: "session"; operation: "update"; targetId: string; payload: SessionUpdatePayload }
  | { targetType: "session"; operation: "delete"; targetId: string }
  | { targetType: "session"; operation: "transition"; targetId: string; event: SessionTransitionEvent }
  | { targetType: "todo_list"; operation: "create"; payload: TodoListPayload }
  | { targetType: "todo_list"; operation: "update"; targetId: string; payload: TodoListPatch }
  | { targetType: "todo_list"; operation: "delete"; targetId: string }
  | { targetType: "event"; operation: "create"; payload: AppointmentPayload; triageItemId?: string }
  | { targetType: "event"; operation: "update"; targetId: string; payload: AppointmentPatch }
  | { targetType: "event"; operation: "delete"; targetId: string }
  | { targetType: "event"; operation: "transition"; targetId: string; event: EventTransitionEvent };

export interface MutationExecutionResult {
  summary: string;
  data: unknown;
  cascade?: { deadlinesDeleted: number; remindersDismissed: number; notesUnlinked: number; todoItemsDeleted?: number };
}

/** Thrown when a pending_mutation's target no longer exists/is owned by the caller at execution time. */
export class MutationTargetNotFoundError extends Error {}

/** "Session marked done." — but a transition back to planned is a reopen, which reads better as "Session reopened.". */
function statusChangeSummary(label: "Session" | "Appointment", status: string): string {
  return status === "planned" ? `${label} reopened.` : `${label} marked ${status}.`;
}

/**
 * soft_delete_course_cascade/soft_delete_task_cascade (supabase/migrations/
 * 0002_delete_cascade.sql) silently return all-zero counts for a
 * non-existent/foreign/already-deleted target rather than raising — the
 * existing REST routes (src/app/api/courses/[id]/route.ts, .../tasks/[id]/
 * route.ts) mask this by doing their own existence+ownership check first.
 * Architect-review finding: this path skipped that check, so a stale/
 * hallucinated/already-deleted target id would report "Deleted the course"
 * with executed:true despite nothing having happened — the same class of
 * false-success Item 4 was rejected over. Reproduce the REST routes' guard.
 */
async function assertLiveAndOwned(supabase: SupabaseClient<Database>, table: "courses" | "tasks", id: string, userId: string): Promise<void> {
  const { data, error } = await supabase.from(table).select("id").eq("id", id).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new MutationTargetNotFoundError(`${table} ${id} not found or already deleted`);
}

/** Mirrors POST /api/tasks' list_id ownership check — defense in depth alongside the guard_task_list_ownership DB trigger. */
async function assertLiveAndOwnedTodoList(supabase: SupabaseClient<Database>, listId: string, userId: string): Promise<void> {
  const { data, error } = await supabase.from("todo_lists").select("id").eq("id", listId).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new MutationTargetNotFoundError(`todo list ${listId} not found`);
}

/**
 * SPEC-API-005 AC-6: executes exactly the pending_mutation persisted when
 * AwaitingConfirmation began, not a freshly re-parsed one — this function's
 * only inputs are that persisted object and the authenticated caller's own
 * user_id, never the original transcript.
 */
export async function executePendingMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: PendingMutation,
): Promise<MutationExecutionResult> {
  switch (mutation.targetType) {
    case "follow_up":
      return executeFollowUpMutation(supabase, userId, mutation);
    case "about_entry":
      return executeAboutMutation(supabase, userId, mutation);

    case "course":
      return executeCourseMutation(supabase, userId, mutation);

    case "deadline":
      return executeDeadlineMutation(supabase, userId, mutation);

    case "task":
      return executeTaskMutation(supabase, userId, mutation);

    case "note":
      return executeNoteMutation(supabase, userId, mutation);

    case "reminder":
      return executeReminderAck(supabase, userId, mutation);

    case "session":
      return executeSessionMutation(supabase, userId, mutation);

    case "todo_list":
      return executeTodoListMutation(supabase, userId, mutation);

    case "event":
      return executeEventMutation(supabase, userId, mutation);
  }
}

async function executeCourseMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "course" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    await assertLiveAndOwned(supabase, "courses", mutation.targetId, userId);
    const cascade = await cascadeDeleteCourse(supabase, mutation.targetId);
    return {
      summary: `Deleted the course and ${cascade.deadlinesAffected} deadline(s).`,
      data: { id: mutation.targetId },
      cascade: {
        deadlinesDeleted: cascade.deadlinesAffected,
        remindersDismissed: cascade.remindersDismissed,
        notesUnlinked: cascade.notesUnlinked,
        todoItemsDeleted: cascade.boardCardsAffected,
      },
    };
  }

  if (mutation.operation === "create") {
    const { data: course, error } = await supabase
      .from("courses")
      .insert({ user_id: userId, ...mutation.payload })
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Created course "${course.name}".`, data: course };
  }

  // update
  const { data: updated, error } = await supabase
    .from("courses")
    .update(await withAppendedReflection(supabase, userId, mutation.targetId, mutation.payload))
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!updated) throw new MutationTargetNotFoundError(`course ${mutation.targetId} not found or already deleted`);
  return { summary: `Updated course "${updated.name}".`, data: updated };
}

async function executeDeadlineMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "deadline" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    // .select().maybeSingle() rather than a bare update: a target that
    // doesn't exist/isn't owned by the caller must fail loudly, not
    // silently affect 0 rows and still report "Deadline deleted." (per an
    // architect-review finding on this same false-success class of bug).
    const { data, error } = await supabase
      .from("deadlines")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MutationTargetNotFoundError(`deadline ${mutation.targetId} not found or already deleted`);
    return { summary: "Deadline deleted.", data: { id: mutation.targetId } };
  }

  if (mutation.operation === "transition") {
    // NC-API-002: mirrors POST /api/deadlines/[id]/transition exactly.
    const { data: existing, error: fetchError } = await supabase
      .from("deadlines")
      .select("id, status, recurrence_series_id")
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!existing) throw new MutationTargetNotFoundError(`deadline ${mutation.targetId} not found or already deleted`);

    const nextStatus = resolveDeadlineTransition(mutation.event, existing.status);
    if (!nextStatus) throw new Error(`Cannot apply "${mutation.event}" from status "${existing.status}"`);

    if (mutation.event === "user_cancels" && mutation.cancelScope === "series" && existing.recurrence_series_id) {
      const cancelled = await cancelDeadlineSeries(supabase, mutation.targetId);
      return { summary: "Cancelled the whole series.", data: cancelled };
    }

    const { data: updated, error } = await supabase
      .from("deadlines")
      .update({ status: nextStatus })
      .eq("id", mutation.targetId)
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Deadline marked ${nextStatus}.`, data: updated };
  }

  if (mutation.operation === "create") {
    const { data: course, error: courseError } = await supabase
      .from("courses")
      .select("id, reminders_enabled, reminder_lead_minutes")
      .eq("id", mutation.payload.course_id)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .single();
    if (courseError) throw courseError;

    const { data: deadline, error } = await supabase
      .from("deadlines")
      .insert({ user_id: userId, ...mutation.payload })
      .select("*")
      .single();
    if (error) throw error;

    await syncReminderForTarget(supabase, {
      userId,
      targetType: "deadline",
      targetId: deadline.id,
      dueAt: deadline.due_at,
      remindersEnabled: course.reminders_enabled,
      reminderLeadMinutes: course.reminder_lead_minutes,
    });
    return { summary: `Created deadline "${deadline.title}".`, data: deadline };
  }

  // update
  const { data: existing, error: fetchError } = await supabase
    .from("deadlines")
    .select("id, course_id")
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .single();
  if (fetchError) throw fetchError;

  const { data: updated, error } = await supabase
    .from("deadlines")
    .update(mutation.payload)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) throw error;

  if (mutation.payload.due_at !== undefined) {
    const { data: course, error: courseError } = await supabase
      .from("courses")
      .select("reminders_enabled, reminder_lead_minutes")
      .eq("id", existing.course_id)
      .single();
    if (courseError) throw courseError;

    await syncReminderForTarget(supabase, {
      userId,
      targetType: "deadline",
      targetId: mutation.targetId,
      dueAt: updated.due_at,
      remindersEnabled: course.reminders_enabled,
      reminderLeadMinutes: course.reminder_lead_minutes,
    });
  }
  return { summary: `Updated deadline "${updated.title}".`, data: updated };
}

async function executeTaskMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "task" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    await assertLiveAndOwned(supabase, "tasks", mutation.targetId, userId);
    const cascade = await cascadeDeleteTask(supabase, mutation.targetId);
    return { summary: "Task deleted.", data: { id: mutation.targetId, notesUnlinked: cascade.notesUnlinked } };
  }

  if (mutation.operation === "transition") {
    // NC-API-002: mirrors POST /api/tasks/[id]/transition exactly.
    const { data: existing, error: fetchError } = await supabase
      .from("tasks")
      .select("id, status")
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!existing) throw new MutationTargetNotFoundError(`task ${mutation.targetId} not found or already deleted`);

    const nextStatus = resolveTaskTransition(mutation.event, existing.status);
    if (!nextStatus) throw new Error(`Cannot apply "${mutation.event}" from status "${existing.status}"`);

    const { data: updated, error } = await supabase
      .from("tasks")
      .update({ status: nextStatus })
      .eq("id", mutation.targetId)
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Task marked ${nextStatus}.`, data: updated };
  }

  if (mutation.operation === "duplicate") {
    // Mirrors POST /api/tasks/[id]/duplicate: only a Done card can be reopened.
    const { data: source, error: sourceError } = await supabase
      .from("tasks")
      .select("id, status")
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (sourceError) throw sourceError;
    if (!source) throw new MutationTargetNotFoundError(`task ${mutation.targetId} not found or already deleted`);
    if (source.status !== "Done") throw new Error(`Only a Done card can be reopened, got status "${source.status}"`);

    const { data: newId, error: duplicateError } = await supabase.rpc("duplicate_task", { p_task_id: mutation.targetId });
    if (duplicateError || !newId) throw duplicateError ?? new Error("duplicate_task returned no id");

    // The copy starts with no due date; apply the one the user gave, and let
    // its reminder follow (reminder settings were copied from the original).
    const { data: copy, error: copyError } = mutation.dueAt
      ? await supabase.from("tasks").update({ due_at: mutation.dueAt }).eq("id", newId).select("*").single()
      : await supabase.from("tasks").select("*").eq("id", newId).single();
    if (copyError) throw copyError;
    if (mutation.dueAt) {
      await syncReminderForTarget(supabase, {
        userId,
        targetType: "task",
        targetId: copy.id,
        dueAt: copy.due_at,
        remindersEnabled: copy.reminders_enabled,
        reminderLeadMinutes: copy.reminder_lead_minutes,
      });
    }
    return { summary: `Reopened "${copy.title}" as a new card.`, data: copy };
  }

  if (mutation.operation === "create") {
    if (mutation.payload.list_id) {
      await assertLiveAndOwnedTodoList(supabase, mutation.payload.list_id, userId);
    }

    // label_ids (Phase 3: Labels) isn't a `tasks` column — voice-driven
    // label assignment isn't a supported mutation yet, same as it never was.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { label_ids: _labelIds, ...taskPayload } = mutation.payload;
    const { data: task, error } = await supabase
      .from("tasks")
      .insert({ user_id: userId, ...taskPayload })
      .select("*")
      .single();
    if (error) throw error;

    await syncReminderForTarget(supabase, {
      userId,
      targetType: "task",
      targetId: task.id,
      dueAt: task.due_at,
      remindersEnabled: task.reminders_enabled,
      reminderLeadMinutes: task.reminder_lead_minutes,
    });
    return { summary: `Created task "${task.title}".`, data: task };
  }

  // update
  if (mutation.payload.list_id) {
    await assertLiveAndOwnedTodoList(supabase, mutation.payload.list_id, userId);
  }

  // label_ids (Phase 3: Labels) isn't a `tasks` column — voice-driven label
  // assignment isn't a supported mutation yet, same as it never was.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { label_ids: _labelIds, ...taskPatch } = mutation.payload;
  const { data: updated, error } = await supabase
    .from("tasks")
    .update(taskPatch)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) throw error;

  const governanceTouched =
    mutation.payload.due_at !== undefined ||
    mutation.payload.reminders_enabled !== undefined ||
    mutation.payload.reminder_lead_minutes !== undefined;
  if (governanceTouched) {
    await syncReminderForTarget(supabase, {
      userId,
      targetType: "task",
      targetId: mutation.targetId,
      dueAt: updated.due_at,
      remindersEnabled: updated.reminders_enabled,
      reminderLeadMinutes: updated.reminder_lead_minutes,
    });
  }
  return { summary: `Updated task "${updated.title}".`, data: updated };
}

async function executeNoteMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "note" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    const { data, error } = await supabase
      .from("notes")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MutationTargetNotFoundError(`note ${mutation.targetId} not found or already deleted`);
    return { summary: "Note deleted.", data: { id: mutation.targetId } };
  }

  if (mutation.operation === "create") {
    const { data: note, error } = await supabase
      .from("notes")
      .insert({ user_id: userId, ...mutation.payload })
      .select("*")
      .single();
    if (error) throw error;
    return { summary: "Note created.", data: note };
  }

  const { data: updated, error } = await supabase
    .from("notes")
    .update(mutation.payload)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .select("*")
    .single();
  if (error) throw error;
  return { summary: "Note updated.", data: updated };
}

async function executeReminderAck(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "reminder" }>,
): Promise<MutationExecutionResult> {
  // Mirrors src/app/api/reminders/[id]/ack/route.ts's own explicit guard —
  // intent.ts's schema already enforces this at resolution time, but this
  // is the actual execution boundary, so it gets the same defense in depth
  // every other branch here applies rather than trusting the caller.
  if (mutation.event === "user_snoozes" && !mutation.snoozeUntil) {
    throw new Error("snooze_until is required for user_snoozes");
  }

  const { data: existing, error: fetchError } = await supabase
    .from("reminders")
    .select("id, acknowledgment_state")
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .single();
  if (fetchError) throw fetchError;

  const nextState = resolveReminderTransition(mutation.event, existing.acknowledgment_state);
  if (!nextState) {
    throw new Error(`Cannot apply "${mutation.event}" from state "${existing.acknowledgment_state}"`);
  }

  const update =
    mutation.event === "user_snoozes"
      ? { acknowledgment_state: nextState, snooze_until: mutation.snoozeUntil }
      : { acknowledgment_state: nextState };

  const { data: updated, error } = await supabase
    .from("reminders")
    .update(update)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .eq("acknowledgment_state", existing.acknowledgment_state)
    .select("*")
    .single();
  if (error) throw error;
  return { summary: `Reminder ${nextState.toLowerCase()}.`, data: updated };
}

async function executeSessionMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "session" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    const { data, error } = await supabase
      .from("appointments")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MutationTargetNotFoundError(`session ${mutation.targetId} not found or already deleted`);
    return { summary: "Session deleted.", data: { id: mutation.targetId } };
  }

  if (mutation.operation === "update") {
    // Scoped to this user's live Deadline Sessions: a general Event shares the table but is not editable here.
    const { data: updated, error } = await supabase
      .from("appointments")
      .update(mutation.payload)
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .eq("category", "Session")
      .is("deleted_at", null)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new MutationTargetNotFoundError(`session ${mutation.targetId} not found or already deleted`);
    return { summary: `Updated session "${updated.title}".`, data: updated };
  }

  if (mutation.operation === "create") {
    // Mirrors POST /api/appointments' deadline-ownership check and its
    // server-forced category/session_status for a Deadline Session — never
    // client-set, same invariant as that route's own comment explains.
    const { data: deadline, error: deadlineError } = await supabase
      .from("deadlines")
      .select("id")
      .eq("id", mutation.payload.deadline_id)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .maybeSingle();
    if (deadlineError) throw deadlineError;
    if (!deadline) throw new MutationTargetNotFoundError(`deadline ${mutation.payload.deadline_id} not found`);

    const { data: session, error } = await supabase
      .from("appointments")
      .insert({ user_id: userId, ...mutation.payload, category: "Session", session_status: "planned" })
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Created session "${session.title}".`, data: session };
  }

  // transition — NC-API-002: mirrors POST /api/appointments/[id]/transition exactly.
  const { data: existing, error: fetchError } = await supabase
    .from("appointments")
    .select("id, session_status")
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (fetchError) throw fetchError;
  if (!existing) throw new MutationTargetNotFoundError(`session ${mutation.targetId} not found or already deleted`);
  if (existing.session_status === null) throw new Error("This appointment is not a session");

  const nextStatus = resolveSessionTransition(mutation.event, existing.session_status);
  if (!nextStatus) throw new Error(`Cannot apply "${mutation.event}" from status "${existing.session_status}"`);

  const { data: updated, error } = await supabase
    .from("appointments")
    .update({ session_status: nextStatus })
    .eq("id", mutation.targetId)
    .select("*")
    .single();
  if (error) throw error;
  return { summary: statusChangeSummary("Session", nextStatus), data: updated };
}

/** Mirrors POST /api/todo-lists' + PATCH /api/todo-lists/[id]'s course-ownership + no-assigned-Person check. */
async function assertOwnedUnassignedCourse(supabase: SupabaseClient<Database>, courseId: string, userId: string): Promise<void> {
  const { data: course, error } = await supabase
    .from("courses")
    .select("id")
    .eq("id", courseId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .is("person_id", null)
    .maybeSingle();
  if (error) throw error;
  if (!course) throw new MutationTargetNotFoundError(`course ${courseId} not found`);
}

/**
 * General Appointments/Events (appointments rows with deadline_id null,
 * category != "Session" -- the other branch of the same table executeSessionMutation
 * covers). No cascade on delete, matching both Sessions' own precedent and
 * POST/DELETE /api/appointments having none either. No reminder sync -- voice
 * doesn't expose reminders_enabled for an Event, matching Notes/Sessions.
 */
async function executeEventMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "event" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    const { data, error } = await supabase
      .from("appointments")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new MutationTargetNotFoundError(`event ${mutation.targetId} not found or already deleted`);
    return { summary: "Appointment deleted.", data: { id: mutation.targetId } };
  }

  if (mutation.operation === "create") {
    // Mirrors POST /api/appointments' server-forced event_status for a
    // general Event -- never client-set, same invariant as that route.
    const { data: event, error } = await supabase
      .from("appointments")
      .insert({ user_id: userId, ...mutation.payload, event_status: "planned" })
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Created appointment "${event.title}".`, data: event };
  }

  if (mutation.operation === "update") {
    const { data: updated, error } = await supabase
      .from("appointments")
      .update(mutation.payload)
      .eq("id", mutation.targetId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new MutationTargetNotFoundError(`event ${mutation.targetId} not found or already deleted`);
    return { summary: `Updated appointment "${updated.title}".`, data: updated };
  }

  // transition -- NC-API-002: mirrors POST /api/appointments/[id]/transition exactly.
  const { data: existing, error: fetchError } = await supabase
    .from("appointments")
    .select(`id, event_status, meeting_blocks, recurrence_start_date, recurrence_end_date, ${OCCURRENCE_OVERRIDES_EMBED}`)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (fetchError) throw fetchError;
  if (!existing) throw new MutationTargetNotFoundError(`event ${mutation.targetId} not found or already deleted`);
  if (existing.event_status === null) throw new Error("This appointment is not an event");

  // meeting_blocks is typed generically (Json) by the Supabase generator,
  // same widening convention as schedule-loader.ts's own cast.
  const meetingBlocks = (existing.meeting_blocks ?? []) as unknown as MeetingBlock[];

  if (meetingBlocks.length > 0) {
    // Recurring: per the decided behavior, applies to whatever occurrence
    // getRelevantOccurrenceDateKey resolves as current at call time -- no
    // explicit refusal or "which occurrence did you mean" turn, unlike the
    // calendar UI which already has a specific occurrence on screen to act
    // on. Never touches this row's own event_status column (frozen at
    // 'planned' for a recurring row) -- appointment_occurrence_status is the
    // authoritative store instead (0049_appointment_occurrence_status.sql).
    // Honours per-date exceptions and answers with the SERIES date, the key the status is filed under.
    const occurrenceDate = getRelevantOccurrenceKey(
      {
        id: mutation.targetId,
        event_status: existing.event_status,
        meeting_blocks: meetingBlocks,
        recurrence_start_date: existing.recurrence_start_date,
        recurrence_end_date: existing.recurrence_end_date,
        occurrence_overrides: existing.occurrence_overrides as OccurrenceOverrideRow[] | undefined,
      },
      new Date(),
    );
    if (!occurrenceDate) throw new Error("This recurring appointment has no more occurrences");

    const outcome = await applyRecurringEventTransition(supabase, mutation.targetId, occurrenceDate, mutation.event);
    if (!outcome.applied) throw new Error(`Cannot apply "${mutation.event}" from status "${outcome.currentStatus}"`);

    const { data: appointment, error } = await supabase.from("appointments").select("*").eq("id", mutation.targetId).single();
    if (error) throw error;
    return { summary: statusChangeSummary("Appointment", outcome.status), data: appointment };
  }

  const nextStatus = resolveEventTransition(mutation.event, existing.event_status);
  if (!nextStatus) throw new Error(`Cannot apply "${mutation.event}" from status "${existing.event_status}"`);

  const { data: updated, error } = await supabase
    .from("appointments")
    .update({ event_status: nextStatus })
    .eq("id", mutation.targetId)
    .select("*")
    .single();
  if (error) throw error;
  return { summary: statusChangeSummary("Appointment", nextStatus), data: updated };
}

async function executeTodoListMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: Extract<PendingMutation, { targetType: "todo_list" }>,
): Promise<MutationExecutionResult> {
  if (mutation.operation === "delete") {
    await assertLiveAndOwnedTodoList(supabase, mutation.targetId, userId);
    const cascade = await cascadeDeleteTodoList(supabase, mutation.targetId);
    return {
      summary: `Deleted the board list and ${cascade.itemsAffected} card(s).`,
      data: { id: mutation.targetId },
      cascade: { deadlinesDeleted: 0, remindersDismissed: 0, notesUnlinked: 0, todoItemsDeleted: cascade.itemsAffected },
    };
  }

  if (mutation.operation === "create") {
    if (mutation.payload.course_id) await assertOwnedUnassignedCourse(supabase, mutation.payload.course_id, userId);

    const { data: list, error } = await supabase
      .from("todo_lists")
      .insert({ user_id: userId, ...mutation.payload })
      .select("*")
      .single();
    if (error) throw error;
    return { summary: `Created board list "${list.name}".`, data: list };
  }

  // update (rename and/or relink course_id)
  if (mutation.payload.course_id) await assertOwnedUnassignedCourse(supabase, mutation.payload.course_id, userId);

  const { data: updated, error } = await supabase
    .from("todo_lists")
    .update(mutation.payload)
    .eq("id", mutation.targetId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!updated) throw new MutationTargetNotFoundError(`todo list ${mutation.targetId} not found or already deleted`);
  return { summary: `Updated board list "${updated.name}".`, data: updated };
}
