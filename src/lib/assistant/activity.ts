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
    .select("id, kind, summary, created_at", { count: "exact" })
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(error.message);
  return { rows: (data ?? []) as ActivityRow[], total: count ?? 0 };
}
