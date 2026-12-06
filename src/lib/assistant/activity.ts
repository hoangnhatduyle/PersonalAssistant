import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVITY_SUMMARY_MAX_CHARS, type ActivityKind, type ActivityRow } from "@/lib/assistant/activity-types";
import type { Database } from "@/lib/supabase/types";

/**
 * Arthur's record of what he did. Written only after something succeeded, one
 * short line, never a transcript. Writing it must never fail the thing it records.
 */

type Client = SupabaseClient<Database>;

const BACKUP_VOICE_QUIET_MS = 60 * 60_000;
const BACKUP_VOICE_RECENT_MS = 7 * 24 * 60 * 60_000;

export async function recordActivity(supabase: Client, userId: string, kind: ActivityKind, summary: string): Promise<void> {
  try {
    const { error } = await supabase.from("arthur_activity").insert({ user_id: userId, kind, summary: summary.slice(0, ACTIVITY_SUMMARY_MAX_CHARS) });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error(`activity (${kind}) could not be recorded:`, error instanceof Error ? error.message : error);
  }
}

async function latestBackupVoice(supabase: Client, userId: string, sinceMs: number): Promise<string | null> {
  const { data, error } = await supabase
    .from("arthur_activity")
    .select("created_at")
    .eq("user_id", userId)
    .eq("kind", "voice_fallback")
    .gte("created_at", new Date(Date.now() - sinceMs).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.created_at ?? null;
}

/** A call speaks sentence by sentence, so one line an hour is enough. */
export async function recordBackupVoice(supabase: Client, userId: string): Promise<void> {
  try {
    if (await latestBackupVoice(supabase, userId, BACKUP_VOICE_QUIET_MS)) return;
  } catch (error) {
    console.error("backup voice history could not be read:", error instanceof Error ? error.message : error);
    return;
  }
  await recordActivity(supabase, userId, "voice_fallback", "My usual voice was unavailable, so I used the backup.");
}

export function lastBackupVoiceAt(supabase: Client, userId: string): Promise<string | null> {
  return latestBackupVoice(supabase, userId, BACKUP_VOICE_RECENT_MS);
}

export async function listActivity(supabase: Client, userId: string, page: number, pageSize: number): Promise<{ rows: ActivityRow[]; total: number }> {
  const from = (page - 1) * pageSize;
  const { data, error, count } = await supabase
    .from("arthur_activity")
    .select("id, kind, summary, created_at, undo_appointment_ids, undone_at", { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map(({ undo_appointment_ids, undone_at, ...row }) => ({
    ...(row as Omit<ActivityRow, "undoable" | "undone">),
    undoable: undo_appointment_ids !== null && undone_at === null,
    undone: undone_at !== null,
  }));
  return { rows, total: count ?? 0 };
}

/** The user's own study sessions that Arthur just booked, as one line they can take back. Null if there is nothing to record. */
export async function recordBooking(supabase: Client, userId: string, appointmentIds: string[]): Promise<string | null> {
  const { data: sessions, error: readError } = await supabase
    .from("appointments")
    .select("id, title, date, time")
    .eq("user_id", userId)
    .eq("category", "Session")
    .is("deleted_at", null)
    .in("id", appointmentIds)
    .order("date")
    .order("time");
  if (readError) throw new Error(readError.message);
  if (!sessions || sessions.length === 0) return null;
  const when = sessions.map((session) => `${session.title} on ${session.date}${session.time ? ` at ${session.time}` : ""}`).join("; ");
  const summary = `Booked ${sessions.length === 1 ? "a study session" : `${sessions.length} study sessions`}: ${when}.`;
  const { data, error } = await supabase
    .from("arthur_activity")
    .insert({ user_id: userId, kind: "change", summary: summary.slice(0, ACTIVITY_SUMMARY_MAX_CHARS), undo_appointment_ids: sessions.map((session) => session.id) })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

/** Takes a booking back: the sessions it made that are still planned are deleted. Returns how many were removed, or null if it cannot be undone. */
export async function undoBooking(supabase: Client, userId: string, activityId: string): Promise<number | null> {
  const { data: row, error } = await supabase
    .from("arthur_activity")
    .select("undo_appointment_ids, undone_at")
    .eq("id", activityId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row || !row.undo_appointment_ids || row.undone_at) return null;

  const { data: removed, error: deleteError } = await supabase
    .from("appointments")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("category", "Session")
    .eq("session_status", "planned")
    .is("deleted_at", null)
    .in("id", row.undo_appointment_ids)
    .select("id");
  if (deleteError) throw new Error(deleteError.message);

  const { error: markError } = await supabase.from("arthur_activity").update({ undone_at: new Date().toISOString() }).eq("id", activityId).eq("user_id", userId);
  if (markError) throw new Error(markError.message);
  return removed?.length ?? 0;
}
