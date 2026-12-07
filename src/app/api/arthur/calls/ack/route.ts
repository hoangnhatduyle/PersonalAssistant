import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse } from "@/lib/api/response";
import { PICKED_UP_SUMMARY, wasPickedUp } from "@/lib/arthur-calls/picked-up";
import { recordActivity } from "@/lib/assistant/activity";

/** One record covers the alerts of a single call. */
const SAME_CALL_MS = 20_000;

/** POST /api/arthur/calls/ack -- the call screen opened, so stop ringing. */
export async function POST() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  try {
    if (!(await wasPickedUp(supabase, user.id, new Date(Date.now() - SAME_CALL_MS)))) {
      await recordActivity(supabase, user.id, "call", PICKED_UP_SUMMARY);
    }
    return successResponse({ stopped: true });
  } catch (error) {
    return serverErrorResponse("call acknowledgement failed", error);
  }
}
