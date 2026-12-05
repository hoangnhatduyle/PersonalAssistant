import type { SupabaseClient } from "@supabase/supabase-js";
import { fitToBudget, loadVisibleAboutEntries, toContextEntry, type AboutContextEntry } from "@/lib/about/assistant-context";
import type { AboutCategory } from "@/lib/about/constants";
import type { Database } from "@/lib/supabase/types";

/** A deliberate lookup may bring back more than rides along with every turn. */
export const ABOUT_LOOKUP_MAX_CHARS = 8000;
const COURSE_LOOKUP_LIMIT = 100;

export interface AboutCourse {
  code: string | null;
  name: string;
  term: string | null;
  recurrence_start_date: string | null;
  recurrence_end_date: string | null;
  grade: string | null;
  reflection: string | null;
}

export interface AboutLookupResult {
  entries: AboutContextEntry[];
  courses: AboutCourse[];
  truncated: boolean;
}

/** get_about: the user's history as well as the present, plus how each of their own courses went. */
export async function runAboutLookup(supabase: SupabaseClient<Database>, userId: string, category: AboutCategory | null): Promise<AboutLookupResult> {
  const [visible, { data: courses, error }] = await Promise.all([
    loadVisibleAboutEntries(supabase, userId),
    supabase
      .from("courses")
      .select("code, name, term, recurrence_start_date, recurrence_end_date, grade, reflection")
      .eq("user_id", userId)
      .is("person_id", null)
      .is("deleted_at", null)
      .order("recurrence_start_date", { ascending: false, nullsFirst: false })
      .limit(COURSE_LOOKUP_LIMIT),
  ]);
  if (error) throw error;

  const matching = category ? visible.filter((entry) => entry.category === category) : visible;
  const { entries, truncated } = fitToBudget(matching.map(toContextEntry), ABOUT_LOOKUP_MAX_CHARS);
  return { entries, courses: courses ?? [], truncated };
}
