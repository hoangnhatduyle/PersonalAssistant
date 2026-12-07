import type { SupabaseClient } from "@supabase/supabase-js";
import { dueFollowUp } from "@/lib/about/followups";
import { OCCURRENCE_OVERRIDES_EMBED } from "@/lib/api/occurrence-overrides";
import type { AppointmentRow, CourseRow } from "@/lib/api/entity-types";
import type { CallSources } from "@/lib/arthur-calls/candidates";
import { canRead, type ArthurAccess } from "@/lib/assistant/access";
import { todayInZone } from "@/lib/format/zoned-datetime";
import type { Database } from "@/lib/supabase/types";

const INTERVIEW_HORIZON_MS = 48 * 60 * 60_000;

function rows<T>(result: { data: T[] | null; error: { message: string } | null }, what: string): T[] {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data ?? [];
}

/**
 * One user's data for the call rules. The caller holds a service-role client,
 * so every query here names the user itself.
 */
export async function loadCallSources(
  supabase: SupabaseClient<Database>,
  userId: string,
  access: ArthurAccess,
  includeInterviews: boolean,
  timeZone: string,
  now: Date,
): Promise<CallSources> {
  const schedule = async () => {
    if (!canRead(access, "schedule")) return { courses: [], deadlines: [], tasks: [], appointments: [] };
    const [courses, deadlines, tasks, appointments] = await Promise.all([
      supabase.from("courses").select(`*, ${OCCURRENCE_OVERRIDES_EMBED}`).eq("user_id", userId).is("deleted_at", null),
      supabase.from("deadlines").select("*").eq("user_id", userId).is("deleted_at", null),
      supabase.from("tasks").select("*").eq("user_id", userId).eq("status", "Open").is("deleted_at", null),
      supabase.from("appointments").select(`*, ${OCCURRENCE_OVERRIDES_EMBED}`).eq("user_id", userId).is("deleted_at", null),
    ]);
    return {
      courses: rows(courses, "courses") as unknown as CourseRow[],
      deadlines: rows(deadlines, "deadlines"),
      tasks: rows(tasks, "tasks"),
      appointments: rows(appointments, "appointments") as unknown as AppointmentRow[],
    };
  };

  // Time, round and employer name only: nothing else about an application is read.
  const interviews = async (): Promise<CallSources["interviews"]> => {
    if (!includeInterviews) return [];
    const found = await supabase
      .from("library_interviews")
      .select("id, round_label, scheduled_at, application:library_applications!inner(deleted_at, employer:library_employers!inner(name, deleted_at))")
      .eq("user_id", userId)
      .eq("outcome", "pending")
      .is("deleted_at", null)
      .gte("scheduled_at", now.toISOString())
      .lte("scheduled_at", new Date(now.getTime() + INTERVIEW_HORIZON_MS).toISOString());
    type Joined = { id: string; round_label: string; scheduled_at: string; application: { deleted_at: string | null; employer: { name: string; deleted_at: string | null } } };
    return (rows(found, "interviews") as unknown as Joined[])
      .filter(({ application }) => !application.deleted_at && !application.employer.deleted_at)
      .map(({ id, round_label, scheduled_at, application }) => ({ id, roundLabel: round_label, scheduledAt: scheduled_at, employerName: application.employer.name }));
  };

  const [own, pendingInterviews, followUp] = await Promise.all([
    schedule(),
    interviews(),
    canRead(access, "about") ? dueFollowUp(supabase, userId, todayInZone(timeZone, now)) : null,
  ]);
  return { ...own, interviews: pendingInterviews, followUp };
}
