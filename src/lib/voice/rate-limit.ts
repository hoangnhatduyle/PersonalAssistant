import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import {
  SPEAK_RATE_LIMIT_MAX,
  SPEAK_RATE_LIMIT_WINDOW_MINUTES,
  VOICE_TURN_RATE_LIMIT_MAX,
  VOICE_TURN_RATE_LIMIT_WINDOW_MINUTES,
} from "@/lib/voice/constants";

async function countAndRecord(
  supabase: SupabaseClient<Database>,
  userId: string,
  table: "voice_speak_requests" | "voice_turn_requests",
  max: number,
  windowMinutes: number,
): Promise<{ allowed: boolean }> {
  const windowStart = new Date(Date.now() - windowMinutes * 60_000).toISOString();

  const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", windowStart);
  if (error) throw error;

  if ((count ?? 0) >= max) return { allowed: false };

  const { error: insertError } = await supabase.from(table).insert({ user_id: userId });
  if (insertError) throw insertError;

  return { allowed: true };
}

/**
 * SPEC-API-010 NC-API-SPEAK-003: per-user cap on POST /api/voice/speak.
 *
 * Security/architect-review finding: an earlier version of this counted
 * voice_sessions rows (mirroring src/lib/knowledge/rate-limit.ts's
 * checkCreateRateLimit) — but that only works for the knowledge route
 * because POST /api/knowledge inserts the very row being counted, so every
 * allowed request advances its own counter. POST /api/voice/speak never
 * writes to voice_sessions, so that version left the limit entirely
 * decoupled from calls to this route: a caller could invoke it an
 * unbounded number of times (each a paid ElevenLabs/OpenAI call) as long
 * as they'd made at least one real voice turn recently.
 *
 * This version restores the self-referential property directly: it counts
 * (and inserts into) 0011_voice_speak_rate_limit.sql's
 * voice_speak_requests table, a row this function itself writes on every
 * allowed call. Still a plain check-then-insert (not a single atomic
 * statement), so two concurrent requests can theoretically both read the
 * same under-limit count before either inserts — the same non-atomicity
 * checkCreateRateLimit already accepts; not upgraded to a stricter
 * primitive here for the same reason.
 */
export function checkSpeakRateLimit(supabase: SupabaseClient<Database>, userId: string): Promise<{ allowed: boolean }> {
  return countAndRecord(supabase, userId, "voice_speak_requests", SPEAK_RATE_LIMIT_MAX, SPEAK_RATE_LIMIT_WINDOW_MINUTES);
}

/** Per-user cap on POST /api/voice (0069_voice_turn_rate_limit.sql), counted the same way. */
export function checkVoiceTurnRateLimit(supabase: SupabaseClient<Database>, userId: string): Promise<{ allowed: boolean }> {
  return countAndRecord(supabase, userId, "voice_turn_requests", VOICE_TURN_RATE_LIMIT_MAX, VOICE_TURN_RATE_LIMIT_WINDOW_MINUTES);
}
