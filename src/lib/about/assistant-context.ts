import type { SupabaseClient } from "@supabase/supabase-js";
import { measureAboutContext, type AboutContextEntry } from "@/lib/about/context-budget";
import { listAboutEntries } from "@/lib/about/server";
import type { AboutEntry } from "@/lib/about/types";
import type { Database } from "@/lib/supabase/types";

/**
 * What the assistant is told about the user's own life. The one rule that
 * matters: an entry that is deleted or switched off never leaves the server
 * for a model.
 */

export { ABOUT_CONTEXT_MAX_CHARS, fitToBudget, toContextEntry, type AboutContextEntry } from "@/lib/about/context-budget";

/** The entries the assistant may see at all. */
export async function loadVisibleAboutEntries(supabase: SupabaseClient<Database>, userId: string): Promise<AboutEntry[]> {
  return (await listAboutEntries(supabase, userId)).filter((entry) => entry.use_in_assistant);
}

/** Current and planned entries for a turn. A failed read costs the facts, never the turn. */
export async function loadAboutContext(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ entries: AboutContextEntry[]; truncated: boolean }> {
  try {
    const { entries, truncated } = measureAboutContext(await loadVisibleAboutEntries(supabase, userId));
    return { entries, truncated };
  } catch (error) {
    console.error("about entries could not be read for the assistant:", error instanceof Error ? error.message : error);
    return { entries: [], truncated: false };
  }
}
