import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/types";

/** The call screen shows a call's reason for a day. */
const SHOWN_MS = 24 * 60 * 60_000;
/** He only opens with it while it is still likely to be true. */
export const SPOKEN_MS = 30 * 60_000;

export interface PlacedCall {
  kind: string;
  reason: string;
  openingLine: string;
}

/** The caller's own recent call, or null. The browser only ever sends the id. */
export async function findPlacedCall(supabase: SupabaseClient<Database>, userId: string, id: unknown, maxAgeMs: number = SHOWN_MS): Promise<PlacedCall | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { data, error } = await supabase
    .from("arthur_calls")
    .select("kind, reason, opening_line")
    .eq("id", id as string)
    .eq("user_id", userId)
    .gte("created_at", new Date(Date.now() - maxAgeMs).toISOString())
    .maybeSingle();
  // A call that cannot be read must still be answerable, just without its reason.
  if (error) console.error("placed call could not be read:", error.message);
  return data ? { kind: data.kind, reason: data.reason, openingLine: data.opening_line } : null;
}
