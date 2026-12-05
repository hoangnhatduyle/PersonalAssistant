import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadUserTimezone } from "@/lib/voice/intent";
import { buildWeeklyReview } from "@/lib/weekly-review/build-weekly-review";
import { loadWeeklyReviewRows } from "@/lib/weekly-review/load-weekly-review-data";
import { buildRecommendations } from "@/lib/weekly-review/recommendations";
import { resolveWeeklyReviewWindow } from "@/lib/weekly-review/week-window";
import type { WeeklyReviewData } from "@/lib/weekly-review/types";

export interface WeeklyReviewOptions {
  /** False leaves email results out, when the user has not shared them with Arthur. */
  includeEmails?: boolean;
}

/** The one entry point both the dashboard route and the voice tool use, so their numbers never diverge. */
export async function computeWeeklyReview(
  supabase: SupabaseClient<Database>,
  userId: string,
  now: Date = new Date(),
  { includeEmails = true }: WeeklyReviewOptions = {},
): Promise<{ data: WeeklyReviewData; recommendations: string[] }> {
  const timezone = await loadUserTimezone(supabase, userId);
  const window = resolveWeeklyReviewWindow(now, timezone);
  const rows = await loadWeeklyReviewRows(supabase, userId, window, now, includeEmails);
  const data = buildWeeklyReview(rows, window, now);
  return { data, recommendations: buildRecommendations(data) };
}
