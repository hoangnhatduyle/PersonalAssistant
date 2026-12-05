import type { AboutContextEntry } from "@/lib/about/context-budget";
import { canPropose, canRead, type AccessArea, type ArthurAccess } from "@/lib/assistant/access";
import type { DraftMutationRecord } from "@/lib/voice/conversation-memory";
import type { AboutLookupResult } from "@/lib/voice/about-lookup";
import type { EntityContext } from "@/lib/voice/intent";
import type { PendingMutation } from "@/lib/voice/mutations";
import type { ScheduleToolPayload } from "@/lib/voice/schedule-loader";
import type { ToolName } from "@/lib/voice/tools";

/**
 * How the user's access choices apply to everything the assistant is told or
 * asks for, on push-to-talk and calls alike. Absent access means the default.
 */

const AREA_LABEL: Record<AccessArea, string> = {
  schedule: "the user's schedule (deadlines, tasks, courses, events, sessions, notes and reminders)",
  about: "what the user wrote about themselves, including course grades",
  email: "the user's email results",
  people: "tracked people's classes and tasks",
  knowledge: "the user's saved knowledge",
};

/** Tools that read an area. The rest either finish a turn or are gated as changes. */
const TOOL_AREA: Partial<Record<ToolName, AccessArea>> = {
  get_schedule: "schedule",
  get_deadline_progress: "schedule",
  get_weekly_review: "schedule",
  get_personalization_suggestions: "schedule",
  get_about: "about",
  triage_email: "email",
  get_email_triage: "email",
  get_person_schedule: "people",
  lookup_knowledge: "knowledge",
};

export const NO_ACCESS_CHANGE_MESSAGE = "You have not given me access to make that change, sir. You can change that on my page, under Access.";

const notShared = (area: AccessArea) =>
  `The user has not given you access to ${AREA_LABEL[area]}. Say so plainly; they can change it on your page, under Access.`;

export function refuseTool(name: string, access: ArthurAccess | undefined): { error: "not_shared"; message: string } | null {
  const area = TOOL_AREA[name as ToolName];
  return area && !canRead(access, area) ? { error: "not_shared", message: notShared(area) } : null;
}

/**
 * The areas a change touches: About me for something to remember, the schedule
 * for everything else, both for a grade or reflection (a course's, but part of
 * About me), and email when it was taken from a message.
 */
function areasToChange(targetType: string, recordsGrade: boolean, fromEmail: boolean): AccessArea[] {
  if (targetType === "about_entry" || targetType === "follow_up") return ["about"];
  return ["schedule", ...(recordsGrade ? (["about"] as const) : []), ...(fromEmail ? (["email"] as const) : [])];
}

function areasFor(mutation: PendingMutation): AccessArea[] {
  const recordsGrade = mutation.targetType === "course" && mutation.operation === "update" && Boolean(mutation.payload.grade || mutation.payload.reflection);
  return areasToChange(mutation.targetType, recordsGrade, "triageItemId" in mutation && Boolean(mutation.triageItemId));
}

export function mayProposeAll(access: ArthurAccess, mutations: readonly PendingMutation[]): boolean {
  return mutations.every((mutation) => areasFor(mutation).every((area) => canPropose(access, area)));
}

function describeLimits(access: ArthurAccess): string | null {
  const areas = Object.keys(AREA_LABEL) as AccessArea[];
  const off = areas.filter((area) => !canRead(access, area));
  const readOnly = (["schedule", "about", "email"] as const).filter((area) => canRead(access, area) && !canPropose(access, area));
  if (off.length === 0 && readOnly.length === 0) return null;
  return [
    "The user has limited your access.",
    off.length > 0 ? `Not shared with you: ${off.map((area) => AREA_LABEL[area]).join("; ")}.` : "",
    readOnly.length > 0 ? `You may read but not change: ${readOnly.map((area) => AREA_LABEL[area]).join("; ")}.` : "",
    "Never treat missing data as there being nothing: say you have not been given access, and that they can change it on your page, under Access.",
  ]
    .filter(Boolean)
    .join(" ");
}

function withoutGrade({ grade, reflection, ...course }: EntityContext["courses"][number]): EntityContext["courses"][number] {
  void grade;
  void reflection;
  return course;
}

/** Tasks linked to an About entry are part of the schedule. */
function withoutLinkedTasks({ tasks, ...entry }: AboutContextEntry): AboutContextEntry {
  void tasks;
  return entry;
}

/** A get_about result as it may be shared: courses and linked tasks only with the schedule. */
export function aboutResultForArthur(access: ArthurAccess | undefined, result: AboutLookupResult): AboutLookupResult {
  if (canRead(access, "schedule")) return result;
  return { ...result, entries: result.entries.map(withoutLinkedTasks), courses: [] };
}

export function applyAccessToContext(context: EntityContext, access: ArthurAccess): EntityContext {
  const limits = describeLimits(access);
  if (!limits) return context;
  const { aboutEntries, aboutTruncated, ...rest } = context;
  const schedule = canRead(access, "schedule");
  const about = canRead(access, "about");
  return {
    ...rest,
    courses: !schedule ? [] : about ? context.courses : context.courses.map(withoutGrade),
    deadlines: schedule ? context.deadlines : [],
    tasks: schedule ? context.tasks : [],
    todoLists: schedule ? context.todoLists : [],
    sessions: schedule ? context.sessions : [],
    appointments: schedule ? context.appointments : [],
    knowledgeSources: canRead(access, "knowledge") ? context.knowledgeSources : [],
    people: canRead(access, "people") ? context.people : [],
    ...(about && aboutEntries ? { aboutEntries: schedule ? aboutEntries : aboutEntries.map(withoutLinkedTasks) } : {}),
    ...(about && aboutTruncated ? { aboutTruncated } : {}),
    access,
    accessLimits: limits,
  };
}

/** Today's schedule as it may be put in a prompt. */
export function scheduleForArthur(access: ArthurAccess | undefined, payload: ScheduleToolPayload): ScheduleToolPayload {
  if (canRead(access, "schedule")) return payload;
  return { overdueItems: [], rankedSchedule: [], notShared: "The user has not given you access to their schedule, so this is blank, not empty." };
}

/** An unfinished change is only carried forward while he may still propose it. */
export function draftForArthur(access: ArthurAccess | undefined, draft: DraftMutationRecord | null): DraftMutationRecord | null {
  if (!draft) return null;
  const { mutation } = draft;
  const recordsGrade = mutation.target_type === "course" && Boolean(mutation.grade || mutation.reflection);
  const fromEmail = "triage_item_id" in mutation && Boolean(mutation.triage_item_id);
  return areasToChange(mutation.target_type, recordsGrade, fromEmail).every((area) => canPropose(access, area)) ? draft : null;
}
