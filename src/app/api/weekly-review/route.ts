import { requireAuthenticatedContext } from "@/lib/api/auth";
import { successResponse, serverErrorResponse, forbiddenResponse } from "@/lib/api/response";
import { recordActivity } from "@/lib/assistant/activity";
import { canRead } from "@/lib/assistant/access";
import { loadArthurAccess } from "@/lib/assistant/access-server";
import { computeWeeklyReview } from "@/lib/weekly-review/compute-weekly-review";
import { generateNarrative } from "@/lib/weekly-review/generate-narrative";
import type { WeeklyReviewResponse } from "@/lib/weekly-review/types";

export async function POST() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  try {
    const access = await loadArthurAccess(supabase, user.id);
    if (!canRead(access, "schedule")) return forbiddenResponse("Arthur has no access to your schedule");

    const now = new Date();
    const { data, recommendations } = await computeWeeklyReview(supabase, user.id, now, { includeEmails: canRead(access, "email") });
    const narrative = await generateNarrative(data);

    await recordActivity(supabase, user.id, "weekly_review", "Prepared your weekly review.");

    return successResponse<WeeklyReviewResponse>({
      generatedAt: now.toISOString(),
      weekKey: data.weekKey,
      data,
      narrative,
      recommendations,
    });
  } catch (error) {
    return serverErrorResponse("weekly review generation failed", error);
  }
}
