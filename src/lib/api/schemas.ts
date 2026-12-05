import { z } from "zod";
import { COURSE_GRADES, COURSE_REFLECTION_MAX_CHARS } from "@/lib/about/constants";
import { KNOWLEDGE_MAX_PASTED_TEXT_CHARS, KNOWLEDGE_MAX_TITLE_CHARS } from "@/lib/knowledge/constants";
import { MAX_SPEAK_TEXT_CHARS } from "@/lib/voice/constants";
import { VOICE_PERSONA_IDS } from "@/lib/voice/realtime/personas";
import { LABEL_COLOR_TOKENS } from "@/lib/label-colors";
import { MAX_REMINDER_LEAD_MINUTES } from "@/lib/reminders/lead-time";
import { MAX_APPOINTMENT_DURATION_MINUTES } from "@/lib/appointments/types";

// Shared payload shapes from SPEC-API-004's shared_schemas. `xPatchSchema` is
// the same shape with every field optional — used by the id-addressed PATCH
// routes, which must never accept a `status` field (NC-API-002: state fields
// only change through the explicit transition action route).

// A structured replacement for the old free-text meeting_pattern column:
// which days a block meets (0=Sun..6=Sat, matches Date.getDay()) and its
// start/end time window in minutes-since-midnight. Structured data can't
// fail to parse the way the old regex grammar could.
const meetingBlockSchema = z
  .object({
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, "Duplicate day in a single block"),
    startMinutes: z.number().int().min(0).max(1439),
    endMinutes: z.number().int().min(0).max(1439),
  })
  .refine((block) => block.endMinutes > block.startMinutes, {
    message: "End time must be after start time",
    path: ["endMinutes"],
  });

const RECURRENCE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Shared across Deadlines and Tasks (which also cover what used to be a
// separate Course To-Do item before the board merge — see
// supabase/migrations/0021_item_priority.sql's item_priority enum).
// nullable (not just optional): a client must be able to explicitly clear a
// previously-set priority back to unset via `null` over JSON, which a plain
// .optional() enum can't express (undefined can't be sent over the wire).
const itemPrioritySchema = z.enum(["Low", "Medium", "High", "Urgent"]).nullable().optional();

// Estimate + hand-set progress (supabase/migrations/0063_estimate_and_progress.sql).
// All nullable for the same reason as itemPrioritySchema: `null` over JSON clears
// a previously-set value. A null progress_percent means "derive it" (see
// src/lib/progress/resolve-progress.ts), so 0 is a real, deliberate value.
export const MAX_ESTIMATED_HOURS = 9999;
export const MAX_PROGRESS_NOTE_LENGTH = 1000;
const estimatedHoursSchema = z.number().positive().max(MAX_ESTIMATED_HOURS).nullable().optional();
const progressPercentSchema = z.number().int().min(0).max(100).nullable().optional();
const progressNoteSchema = z.string().trim().max(MAX_PROGRESS_NOTE_LENGTH).nullable().optional();

// person_id: nullable/optional on Courses and Tasks -- null/omitted means
// "the account owner's own item", a non-null value must reference a People
// row the caller owns (verified by the route, and backstopped by the
// guard_course_person_ownership/guard_task_person_ownership DB triggers in
// supabase/migrations/0013_people.sql). Deadlines deliberately have no
// person_id field here: a deadline's owner is always inherited from its
// (required) course, never client-set -- see POST /api/deadlines.
//
// meeting_blocks/recurrence_start_date/recurrence_end_date replace the old
// free-text meeting_pattern (supabase/migrations/0014_course_recurrence.sql).
// Timezone is deliberately not a course field — it's read from the caller's
// user_preferences.timezone at render time instead.
//
// Base object kept separate from its .refine() below (same reason
// userPreferencesPatchSchema applies .partial() before .superRefine()):
// .refine() returns a ZodEffects, which has no .partial() method, so the
// PATCH schema must branch off the plain object, not the refined payload one.
// (A generic `withRecurrenceDateOrderCheck<T>(schema)` helper was tried here
// but breaks zodResolver's type inference — react-hook-form needs each
// schema's concrete literal type, not one erased through a generic
// ZodType<T> parameter — so the refine is duplicated inline on each instead.)
const courseBaseSchema = z.object({
  code: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  term: z.string().trim().min(1).optional(),
  meeting_blocks: z.array(meetingBlockSchema).max(10).optional(),
  recurrence_start_date: z.string().regex(RECURRENCE_DATE_REGEX, "Expected YYYY-MM-DD").nullable().optional(),
  recurrence_end_date: z.string().regex(RECURRENCE_DATE_REGEX, "Expected YYYY-MM-DD").nullable().optional(),
  location: z.string().trim().min(1).optional(),
  instructor: z.string().trim().min(1).optional(),
  reminders_enabled: z.boolean().optional(),
  reminder_lead_minutes: z.number().int().nonnegative().max(MAX_REMINDER_LEAD_MINUTES).optional(),
  person_id: z.uuid().nullable().optional(),
  // How the course went (0067): null clears it.
  grade: z.enum(COURSE_GRADES).nullable().optional(),
  reflection: z.string().trim().max(COURSE_REFLECTION_MAX_CHARS).nullable().optional(),
});

const RECURRENCE_DATE_ORDER_CHECK = {
  message: "recurrence_start_date must be on or before recurrence_end_date",
  path: ["recurrence_end_date"],
};

// Shared by Courses and Appointments' own base+refine pairs below (see the
// comment on courseBaseSchema for why each refine call is duplicated inline
// rather than wrapped in a single generic helper -- only the boolean
// predicate itself is safe to share, not the whole schema).
interface RecurrenceDateRange {
  recurrence_start_date?: string | null;
  recurrence_end_date?: string | null;
}
function isRecurrenceDateOrderValid(value: RecurrenceDateRange): boolean {
  return !value.recurrence_start_date || !value.recurrence_end_date || value.recurrence_start_date <= value.recurrence_end_date;
}

export const coursePayloadSchema = courseBaseSchema.refine(isRecurrenceDateOrderValid, RECURRENCE_DATE_ORDER_CHECK);
export type CoursePayload = z.infer<typeof coursePayloadSchema>;
export const coursePatchSchema = courseBaseSchema.partial().refine(isRecurrenceDateOrderValid, RECURRENCE_DATE_ORDER_CHECK);
export type CoursePatch = z.infer<typeof coursePatchSchema>;

// recurrence_days/recurrence_end_date (supabase/migrations/0041_deadline_recurrence.sql,
// 0042_deadline_series.sql): weekly recurrence where every occurrence is its own
// deadline and the database creates the next when one is completed, cancelled,
// or comes due. Empty/omitted days = one-off.
// Time of day comes from due_at itself, so there are no time fields here.
const deadlineBaseSchema = z.object({
  course_id: z.uuid(),
  title: z.string().trim().min(1),
  due_at: z.iso.datetime({ offset: true }),
  priority: itemPrioritySchema,
  estimated_hours: estimatedHoursSchema,
  progress_percent: progressPercentSchema,
  progress_note: progressNoteSchema,
  recurrence_days: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .refine((days) => new Set(days).size === days.length, "Duplicate days")
    .optional(),
  recurrence_end_date: z.string().regex(RECURRENCE_DATE_REGEX, "Expected YYYY-MM-DD").nullable().optional(),
});

export const deadlinePayloadSchema = deadlineBaseSchema;
export type DeadlinePayload = z.infer<typeof deadlinePayloadSchema>;
export const deadlinePatchSchema = deadlineBaseSchema.omit({ course_id: true }).partial();
export type DeadlinePatch = z.infer<typeof deadlinePatchSchema>;

/** "All occurrences" on a recurring deadline: where the dragged occurrence now sits; the series follows (shift_deadline_series, 0062). */
export const deadlineSeriesShiftSchema = z.object({ due_at: z.iso.datetime({ offset: true }) });

// Board List: a per-course or freestanding grouping of Task rows ("Board
// Cards" — board merge, supabase/migrations/0029_board_merge.sql, building
// on the original todo_lists table from 0015_course_todos.sql). course_id
// null means a freestanding custom list ("Misc", "Project: X").
export const todoListPayloadSchema = z.object({
  course_id: z.uuid().nullable().optional(),
  name: z.string().trim().min(1),
});
export type TodoListPayload = z.infer<typeof todoListPayloadSchema>;
export const todoListPatchSchema = todoListPayloadSchema.partial();
export type TodoListPatch = z.infer<typeof todoListPatchSchema>;

// meeting_blocks/recurrence_start_date/recurrence_end_date (Course-style
// recurrence, supabase/migrations/0035_appointment_recurrence.sql): an
// appointment may optionally recur the same way a course does, reusing the
// identical MeetingBlock shape/field names so every existing recurrence
// utility (getNextOccurrence, expandBlockInWeek, formatBlocksSummary) and the
// RecurrencePicker/RecurrencePreview UI work unchanged. date/time/
// duration_minutes stay as-is (still required for a non-recurring, non-
// Session appointment, enforced in the POST route, not here) — a recurring
// appointment's client fills `date` with recurrence_start_date (or today) as
// a stand-in so unrelated readers of appointments.date keep working.
const appointmentBaseSchema = z.object({
  title: z.string().trim().min(1),
  date: z.iso.date(),
  category: z.string().trim().min(1).optional(),
  time: z.string().trim().min(1).nullable().optional(),
  location: z.string().trim().min(1).nullable().optional(),
  notes: z.array(z.string()).optional(),
  reminders_enabled: z.boolean().optional(),
  reminder_lead_minutes: z.number().int().nonnegative().max(MAX_REMINDER_LEAD_MINUTES).optional(),
  // Deadline Sessions (supabase/migrations/0025_deadline_sessions.sql):
  // deadline_id links this appointment to a Deadline as a planned work
  // session. Immutable after insert (NC-API-002-adjacent) — omitted from
  // appointmentPatchSchema below, same pattern as deadlinePatchSchema
  // omitting course_id.
  deadline_id: z.uuid().nullable().optional(),
  duration_minutes: z
    .number()
    .int()
    .positive()
    .max(MAX_APPOINTMENT_DURATION_MINUTES, "duration_minutes cannot exceed 1440 (24 hours) — use one appointment per day, or a recurring appointment, for anything spanning multiple days")
    .nullable()
    .optional(),
  // A Session's estimate is duration_minutes above; these two record how far along it is.
  progress_percent: progressPercentSchema,
  progress_note: progressNoteSchema,
  meeting_blocks: z.array(meetingBlockSchema).max(10).optional(),
  recurrence_start_date: z.string().regex(RECURRENCE_DATE_REGEX, "Expected YYYY-MM-DD").nullable().optional(),
  recurrence_end_date: z.string().regex(RECURRENCE_DATE_REGEX, "Expected YYYY-MM-DD").nullable().optional(),
});

export const appointmentPayloadSchema = appointmentBaseSchema.refine(isRecurrenceDateOrderValid, RECURRENCE_DATE_ORDER_CHECK);
export type AppointmentPayload = z.infer<typeof appointmentPayloadSchema>;
export const appointmentPatchSchema = appointmentBaseSchema
  .omit({ deadline_id: true })
  .partial()
  .refine(isRecurrenceDateOrderValid, RECURRENCE_DATE_ORDER_CHECK);
export type AppointmentPatch = z.infer<typeof appointmentPatchSchema>;
// session_status/event_status are never in either schema above — both only
// change through the dedicated transition route (NC-API-002), like
// deadlines.status and tasks.status.

// Per-occurrence exception to a recurring course/appointment
// (supabase/migrations/0061_occurrence_overrides.sql): the occurrence the
// weekly series puts at (original_date, original_start_minutes) is either
// cancelled or moved/resized to new_date + new_start/end. Mirrors the table's
// CHECK constraints so a bad payload is a 400 here, not a database error.
// A block never crosses midnight, so neither can an override.
const occurrenceOverrideBaseSchema = z.object({
  original_date: z.iso.date(),
  original_start_minutes: z.number().int().min(0).max(1439),
  is_cancelled: z.boolean().optional().default(false),
  new_date: z.iso.date().nullable().optional(),
  new_start_minutes: z.number().int().min(0).max(1438).nullable().optional(),
  new_end_minutes: z.number().int().min(1).max(1439).nullable().optional(),
});

export const occurrenceOverridePayloadSchema = occurrenceOverrideBaseSchema
  .superRefine((value, ctx) => {
    const { new_date: newDate, new_start_minutes: start, new_end_minutes: end } = value;
    if (value.is_cancelled) {
      if (newDate != null || start != null || end != null) {
        ctx.addIssue({ code: "custom", message: "A cancelled occurrence has no new date or time" });
      }
      return;
    }
    if (newDate == null) ctx.addIssue({ code: "custom", message: "new_date is required to move an occurrence", path: ["new_date"] });
    if (start == null) ctx.addIssue({ code: "custom", message: "new_start_minutes is required to move an occurrence", path: ["new_start_minutes"] });
    if (end == null) ctx.addIssue({ code: "custom", message: "new_end_minutes is required to move an occurrence", path: ["new_end_minutes"] });
    if (start != null && end != null && end <= start) {
      ctx.addIssue({ code: "custom", message: "End time must be after start time", path: ["new_end_minutes"] });
    }
  })
  // Normalize so a cancelled occurrence always stores explicit nulls (an upsert would otherwise leave an older move's times behind).
  .transform((value) =>
    value.is_cancelled
      ? { ...value, new_date: null, new_start_minutes: null, new_end_minutes: null }
      : { ...value, new_date: value.new_date ?? null, new_start_minutes: value.new_start_minutes ?? null, new_end_minutes: value.new_end_minutes ?? null },
  );
export type OccurrenceOverridePayload = z.output<typeof occurrenceOverridePayloadSchema>;

/** Identifies one occurrence — the query string of DELETE (revert to the series). */
export const occurrenceOverrideKeySchema = z.object({
  original_date: z.iso.date(),
  original_start_minutes: z.coerce.number().int().min(0).max(1439),
});

const taskBaseSchema = z.object({
  title: z.string().trim().min(1),
  due_at: z.iso.datetime({ offset: true }).nullable().optional(),
  // Long-term task (supabase/migrations/0056_long_term_tasks.sql): an open-ended
  // task with no due date that stays on Today's Long-term tasks card instead of
  // the due-date-driven widgets. Mutually exclusive with a due_at -- see
  // isLongTermDueAtValid below for the payload-level check, and
  // normalize_task_long_term for how a single-field PATCH is resolved.
  is_long_term: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  reminders_enabled: z.boolean().optional(),
  reminder_lead_minutes: z.number().int().nonnegative().max(MAX_REMINDER_LEAD_MINUTES).optional(),
  person_id: z.uuid().nullable().optional(),
  priority: itemPrioritySchema,
  estimated_hours: estimatedHoursSchema,
  progress_percent: progressPercentSchema,
  progress_note: progressNoteSchema,
  // Board merge (supabase/migrations/0029_board_merge.sql): a Task is now
  // also a Board Card. list_id null means "Miscellaneous" (not a DB row) — see
  // guard_task_list_ownership for the DB-side enforcement this mirrors.
  list_id: z.uuid().nullable().optional(),
  position: z.number().int().optional(),
  // Labels (Phase 3 of the Trello-style card-detail modal): omitted means
  // "don't touch this card's labels"; present (including []) replaces the
  // full set via sync_task_labels — see POST/PATCH /api/tasks. Mirrors how
  // `tags` already worked (the full set is resubmitted every time), not a
  // separate attach/detach endpoint.
  label_ids: z.array(z.uuid()).optional(),
});

// A payload that sets is_long_term together with a real due_at contradicts
// itself. Either field alone is fine -- the DB trigger lets the last-touched
// one win (due_at set -> no longer long-term; long-term set -> due_at cleared).
const LONG_TERM_DUE_AT_CHECK = {
  message: "A long-term task cannot have a due date",
  path: ["due_at"],
};

function isLongTermDueAtValid(value: { is_long_term?: boolean; due_at?: string | null }): boolean {
  return !(value.is_long_term === true && typeof value.due_at === "string");
}

export const taskPayloadSchema = taskBaseSchema.refine(isLongTermDueAtValid, LONG_TERM_DUE_AT_CHECK);
export type TaskPayload = z.infer<typeof taskPayloadSchema>;
export const taskPatchSchema = taskBaseSchema.partial().refine(isLongTermDueAtValid, LONG_TERM_DUE_AT_CHECK);
export type TaskPatch = z.infer<typeof taskPatchSchema>;

// Checklists (Phase 2 of the Trello-style card-detail modal,
// supabase/migrations/0030_checklist_items.sql): an ordered sub-item list on
// a Task/Board Card. task_id is omitted from the patch schema (immutable
// after insert, same pattern as deadlinePayloadSchema omitting course_id) —
// moving a checklist item to a different card isn't a v1 feature.
export const checklistItemPayloadSchema = z.object({
  task_id: z.uuid(),
  label: z.string().trim().min(1),
  is_done: z.boolean().optional(),
  position: z.number().int().optional(),
});
export type ChecklistItemPayload = z.infer<typeof checklistItemPayloadSchema>;
export const checklistItemPatchSchema = checklistItemPayloadSchema.omit({ task_id: true }).partial();
export type ChecklistItemPatch = z.infer<typeof checklistItemPatchSchema>;

// Labels (Phase 3 of the Trello-style card-detail modal,
// supabase/migrations/0031_labels.sql): fully replace tasks' old free-text
// tags. color is a fixed 30-token palette (LABEL_COLOR_TOKENS), not
// arbitrary hex like people.color — nullable/optional so "Remove color"
// (LabelEditor.tsx) can explicitly clear a previously-set color back to
// null, the same nullable-over-optional reasoning as itemPrioritySchema.
const labelColorTokenSchema = z.enum(LABEL_COLOR_TOKENS);

export const labelPayloadSchema = z.object({
  name: z.string().trim().min(1),
  color: labelColorTokenSchema.nullable().optional(),
});
export type LabelPayload = z.infer<typeof labelPayloadSchema>;
export const labelPatchSchema = labelPayloadSchema.partial();
export type LabelPatch = z.infer<typeof labelPatchSchema>;

// Attachments (Phase 4 of the Trello-style card-detail modal,
// supabase/migrations/0032_task_attachments.sql). Validates the non-file
// fields; a kind="file" request's actual file is parsed out of multipart
// FormData and validated separately by
// src/lib/attachments/upload-guard.ts (same split as
// knowledgeSourceCreateFieldsSchema/validateUpload). storage_object_path/
// file_size_bytes/mime_type are never accepted from the client — the route
// derives them after upload, same as knowledge_sources.
export const attachmentPayloadSchema = z
  .object({
    task_id: z.uuid(),
    kind: z.enum(["link", "file"]),
    title: z.string().trim().min(1),
    url: z.url().optional(),
  })
  .refine((value) => value.kind !== "link" || Boolean(value.url), {
    message: "url is required when kind is \"link\"",
    path: ["url"],
  });
export type AttachmentPayload = z.infer<typeof attachmentPayloadSchema>;

// PATCH only ever edits the title (AttachmentsSection.tsx's ghost edit
// button) — kind/url/storage fields are immutable after create, same
// pattern as deadlinePatchSchema omitting course_id.
export const attachmentPatchSchema = z.object({
  title: z.string().trim().min(1),
});
export type AttachmentPatch = z.infer<typeof attachmentPatchSchema>;

// SPEC-CALENDAR-001-ish People: a Person tracked under the account owner's
// own account (e.g. a family member whose schedule they maintain for
// coordination) -- not a real second app user. color must be #RRGGBB,
// matching the DB CHECK constraint on people.color.
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const personPayloadSchema = z.object({
  name: z.string().trim().min(1),
  color: z.string().regex(HEX_COLOR_REGEX, "Expected #RRGGBB hex color").optional(),
  // Free-text relationship to the account owner (e.g. "sister", "roommate")
  // -- max length mirrors the DB check constraint in 0024_people_relationship.sql.
  // Empty-string submits (an untouched form field) normalize to null here so
  // PersonForm.tsx needs no extra logic beyond registering the input.
  relationship: z
    .string()
    .trim()
    .max(60)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null)),
});
export type PersonPayload = z.infer<typeof personPayloadSchema>;
export const personPatchSchema = personPayloadSchema.partial();
export type PersonPatch = z.infer<typeof personPatchSchema>;

export const reminderAckSchema = z.object({
  event: z.enum(["user_acknowledges", "user_dismisses", "user_snoozes"]),
  // Must be future-dated: a past value would have the very next dispatch
  // tick re-deliver immediately, making the Snoozed state a no-op.
  snooze_until: z.iso
    .datetime({ offset: true })
    .refine((value) => new Date(value).getTime() > Date.now(), "snooze_until must be in the future")
    .optional(),
});
export type ReminderAckPayload = z.infer<typeof reminderAckSchema>;

export const notePayloadSchema = z.object({
  body: z.string().trim().min(1),
  linked_course_id: z.uuid().nullable().optional(),
  linked_task_id: z.uuid().nullable().optional(),
  linked_deadline_id: z.uuid().nullable().optional(),
  linked_date: z.iso.date().nullable().optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
});
export type NotePayload = z.infer<typeof notePayloadSchema>;
export const notePatchSchema = notePayloadSchema.partial();
export type NotePatch = z.infer<typeof notePatchSchema>;

// SPEC-API-008 KnowledgeSourcePayload. Validates the non-file fields parsed
// out of the create route's multipart FormData; file presence/absence and
// its own validation (magic bytes, size) is handled separately by
// src/lib/knowledge/upload-guard.ts, since a File isn't representable in a
// plain zod object the same way a JSON field is. No patch schema: v1 is
// delete-and-reimport only, no edit route (SPEC-CORE-008 out_of_scope).
export const knowledgeSourceCreateFieldsSchema = z
  .object({
    source_type: z.enum(["url", "pasted_text", "image", "video", "audio"]),
    // Security-review finding: neither field had an upper bound, so a
    // pasted-text/title field could be arbitrarily large within whatever
    // ceiling Next's formData() parsing itself enforces — KNOWLEDGE_MAX_*
    // caps (src/lib/knowledge/constants.ts) bound the worst case explicitly
    // rather than leaving it to an unrelated framework default.
    title: z.string().trim().min(1).max(KNOWLEDGE_MAX_TITLE_CHARS),
    url: z.string().trim().min(1).optional(),
    text: z.string().trim().min(1).max(KNOWLEDGE_MAX_PASTED_TEXT_CHARS).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.source_type === "url" && !value.url) {
      ctx.addIssue({ code: "custom", message: "url is required when source_type is \"url\"", path: ["url"] });
    }
    if (value.source_type === "pasted_text" && !value.text) {
      ctx.addIssue({ code: "custom", message: "text is required when source_type is \"pasted_text\"", path: ["text"] });
    }
  });
export type KnowledgeSourceCreateFields = z.infer<typeof knowledgeSourceCreateFieldsSchema>;

// Manual knowledge-graph link. Undirected: the route normalizes the pair into
// canonical (source_a < source_b) order before insert.
export const knowledgeLinkCreateSchema = z
  .object({
    source_id: z.uuid(),
    target_id: z.uuid(),
  })
  .refine((value) => value.source_id !== value.target_id, {
    message: "A source cannot be linked to itself",
    path: ["target_id"],
  });
export type KnowledgeLinkCreate = z.infer<typeof knowledgeLinkCreateSchema>;

// SPEC-API-009 UserPreferencesResponse. A singleton-per-caller resource (no
// id-addressed route) — PATCH validates a partial payload and the route
// upserts by user_id. quiet_hours_start/quiet_hours_end must be provided
// together (NC-API-USERPREFS-001): the DB CHECK constraint
// (0010_user_preferences.sql) is the real backstop, but rejecting a
// half-set pair here gives the caller a specific 400 instead of a generic
// constraint-violation 500.
const QUIET_HOURS_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

// NC-API-USERPREFS-005: reject an unresolvable IANA zone name before it
// reaches the database — Intl.DateTimeFormat throws RangeError for one.
function isValidTimeZone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const userPreferencesPatchSchema = z
  .object({
    default_reminder_lead_minutes: z.number().int().min(0).max(MAX_REMINDER_LEAD_MINUTES),
    quiet_hours_start: z.string().regex(QUIET_HOURS_TIME_REGEX, "Expected HH:MM (24-hour)").nullable(),
    quiet_hours_end: z.string().regex(QUIET_HOURS_TIME_REGEX, "Expected HH:MM (24-hour)").nullable(),
    timezone: z.string().refine(isValidTimeZone, "Not a recognized IANA time zone name"),
    voice_capture_enabled: z.boolean(),
    email_reminders_enabled: z.boolean(),
    hands_free_voice_enabled: z.boolean(),
    speak_suggestions_aloud: z.boolean(),
    // null clears the owner's color back to the built-in per-type colors.
    owner_color: z.string().regex(HEX_COLOR_REGEX, "Expected #RRGGBB hex color").nullable(),
    voice_persona: z.enum(VOICE_PERSONA_IDS),
  })
  .partial()
  .superRefine((value, ctx) => {
    const touchesStart = "quiet_hours_start" in value;
    const touchesEnd = "quiet_hours_end" in value;
    if (touchesStart !== touchesEnd) {
      ctx.addIssue({
        code: "custom",
        message: "quiet_hours_start and quiet_hours_end must be provided together",
        path: [touchesStart ? "quiet_hours_end" : "quiet_hours_start"],
      });
      return;
    }
    if (touchesStart && (value.quiet_hours_start === null) !== (value.quiet_hours_end === null)) {
      ctx.addIssue({
        code: "custom",
        message: "quiet_hours_start and quiet_hours_end must both be set or both be null",
        path: ["quiet_hours_end"],
      });
    }
  });
export type UserPreferencesPatch = z.infer<typeof userPreferencesPatchSchema>;

// SPEC-API-010 NC-API-SPEAK-002: validated before synthesizeSpeech() (a
// paid ElevenLabs/OpenAI call) is ever invoked.
export const voiceSpeakSchema = z.object({
  text: z.string().trim().min(1).max(MAX_SPEAK_TEXT_CHARS),
  // When true, POST /api/voice/speak returns a raw streaming audio/mpeg
  // Response instead of the standard JSON envelope — see route.ts.
  stream: z.boolean().optional(),
});
export type VoiceSpeakPayload = z.infer<typeof voiceSpeakSchema>;

// Email-triage dashboard Phase 1 (read-only inbox viewer) — the only two
// connected-mailbox providers this app supports.
export const mailProviderSchema = z.enum(["google", "microsoft"]);
export type MailProviderParam = z.infer<typeof mailProviderSchema>;
