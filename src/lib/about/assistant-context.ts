import type { SupabaseClient } from "@supabase/supabase-js";
import type { AboutCategory, AboutStatus } from "@/lib/about/constants";
import { listAboutEntries } from "@/lib/about/server";
import type { AboutEntry } from "@/lib/about/types";
import type { Database } from "@/lib/supabase/types";

/**
 * What the assistant is told about the user's own life. The one rule that
 * matters: an entry that is deleted or switched off never leaves this file.
 */

/** Room for the entries that ride along with every turn and call; the rest is looked up on demand. */
export const ABOUT_CONTEXT_MAX_CHARS = 4000;

export interface AboutContextEntry {
  id: string;
  category: AboutCategory;
  status: AboutStatus;
  title: string;
  details?: string;
  start_date?: string;
  /** The target date of a plan, or when something ended. */
  end_date?: string;
  gpa?: number;
  tasks?: string[];
}

export function toContextEntry(entry: AboutEntry): AboutContextEntry {
  return {
    id: entry.id,
    category: entry.category,
    status: entry.status,
    title: entry.title,
    ...(entry.details ? { details: entry.details } : {}),
    ...(entry.start_date ? { start_date: entry.start_date } : {}),
    ...(entry.end_date ? { end_date: entry.end_date } : {}),
    ...(entry.gpa !== null ? { gpa: entry.gpa } : {}),
    ...(entry.tasks.length > 0 ? { tasks: entry.tasks.map((task) => `${task.title} (${task.status})`) } : {}),
  };
}

/** The entries the assistant may see at all. */
export async function loadVisibleAboutEntries(supabase: SupabaseClient<Database>, userId: string): Promise<AboutEntry[]> {
  return (await listAboutEntries(supabase, userId)).filter((entry) => entry.use_in_assistant);
}

/** Entries in order while they fit; one that does not is tried without its details before being left out. */
export function fitToBudget(entries: readonly AboutContextEntry[], maxChars: number): { entries: AboutContextEntry[]; truncated: boolean } {
  let kept: AboutContextEntry[] = [];
  let truncated = false;
  for (const entry of entries) {
    const brief: AboutContextEntry = { id: entry.id, category: entry.category, status: entry.status, title: entry.title };
    const fitting = [entry, brief].find((candidate) => JSON.stringify([...kept, candidate]).length <= maxChars);
    if (fitting !== entry) truncated = true;
    if (fitting) kept = [...kept, fitting];
  }
  return { entries: kept, truncated };
}

/** How the user likes to be spoken to comes first, then what is true now, then plans. */
const rank = (entry: AboutEntry) => (entry.category === "preference" ? 0 : entry.status === "current" ? 1 : 2);

/** Current and planned entries for a turn. A failed read costs the facts, never the turn. */
export async function loadAboutContext(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ entries: AboutContextEntry[]; truncated: boolean }> {
  try {
    const live = (await loadVisibleAboutEntries(supabase, userId)).filter((entry) => entry.status !== "past");
    return fitToBudget([...live].sort((a, b) => rank(a) - rank(b)).map(toContextEntry), ABOUT_CONTEXT_MAX_CHARS);
  } catch (error) {
    console.error("about entries could not be read for the assistant:", error instanceof Error ? error.message : error);
    return { entries: [], truncated: false };
  }
}
