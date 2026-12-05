import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse } from "@/lib/api/response";
import { lastBackupVoiceAt, listActivity } from "@/lib/assistant/activity";
import { ACTIVITY_PAGE_SIZE, type ActivityResponse } from "@/lib/assistant/activity-types";

const MAX_PAGE = 1000;

/** GET /api/arthur/activity?page= — the caller's own record of what Arthur did, newest first. */
export async function GET(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const asked = Number(new URL(request.url).searchParams.get("page") ?? 1);
  const page = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), MAX_PAGE) : 1;

  try {
    const [{ rows, total }, backupVoiceAt] = await Promise.all([listActivity(supabase, user.id, page, ACTIVITY_PAGE_SIZE), lastBackupVoiceAt(supabase, user.id)]);
    return successResponse<ActivityResponse>({ rows, total, backupVoiceAt: backupVoiceAt ?? null });
  } catch (error) {
    return serverErrorResponse("arthur activity list failed", error);
  }
}
