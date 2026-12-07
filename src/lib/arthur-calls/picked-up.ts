import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";

/** Kept in Activity: it is both the record and how a ringing call learns to stop. */
export const PICKED_UP_SUMMARY = "You picked up my call.";

/** Unknown counts as not picked up: ringing on is better than going silent by mistake. */
export async function wasPickedUp(supabase: SupabaseClient<Database>, userId: string, since: Date): Promise<boolean> {
  const { count, error } = await supabase
    .from("arthur_activity")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("summary", PICKED_UP_SUMMARY)
    .gte("created_at", since.toISOString());
  if (error) console.error("call state could not be read:", error.message);
  return (count ?? 0) > 0;
}
