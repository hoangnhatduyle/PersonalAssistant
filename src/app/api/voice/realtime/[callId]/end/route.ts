import type { SupabaseClient } from "@supabase/supabase-js";
import { recordActivity } from "@/lib/assistant/activity";
import type { Database } from "@/lib/supabase/types";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { endRequestSchema } from "@/lib/voice/realtime/schemas";
import { z } from "zod";

/** A line for the activity list: how long the call ran, on the server's own times. */
async function recordCall(supabase: SupabaseClient<Database>, userId: string, callId: string, endedAt: string): Promise<void> {
  const { data } = await supabase.from("voice_realtime_calls").select("started_at").eq("id", callId).eq("user_id", userId).maybeSingle();
  if (!data) return;
  const minutes = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(data.started_at)) / 60_000));
  await recordActivity(supabase, userId, "call", `A voice call of about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`);
}

interface RouteParams {
  params: Promise<{ callId: string }>;
}

/**
 * POST /api/voice/realtime/[callId]/end -- records the end of a call.
 *
 * The recorded end time is the SERVER's clock, capped at the call limit, by
 * end_voice_realtime_call (0058): the client only says that the call is over
 * and why, so it can neither lengthen nor shorten what the call counts as.
 *
 * Also the target of navigator.sendBeacon when the page is hidden or closed,
 * which posts a string body with a text/plain content type -- so the body is
 * read as text and parsed here rather than trusted to be application/json, and
 * a missing or unreadable body just means the default reason.
 */
export async function POST(request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const { callId } = await params;
  if (!z.uuid().safeParse(callId).success) return validationErrorResponse("Invalid call id");

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    body = {};
  }
  const parsed = endRequestSchema.safeParse(body);
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  const { data, error } = await supabase.rpc("end_voice_realtime_call", { p_call_id: callId, p_reason: parsed.data.reason });
  if (error) return serverErrorResponse("realtime call end failed", error);

  if (data !== null) await recordCall(supabase, user.id, callId, data);

  // null means there was nothing open to end (already ended, unknown, or not theirs): a repeat is harmless.
  return successResponse({ ended: data !== null });
}
