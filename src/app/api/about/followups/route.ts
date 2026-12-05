import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse } from "@/lib/api/response";
import { listFollowUps } from "@/lib/about/followups";

/** GET /api/about/followups — the caller's own, waiting ones first. They are created only through Arthur, after a yes. */
export async function GET() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  try {
    return successResponse(await listFollowUps(supabase, user.id));
  } catch (error) {
    return serverErrorResponse("follow-up list failed", error);
  }
}
