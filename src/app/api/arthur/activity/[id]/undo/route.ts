import { z } from "zod";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, successResponse } from "@/lib/api/response";
import { undoBooking } from "@/lib/assistant/activity";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** POST /api/arthur/activity/[id]/undo — takes back a booking Arthur made. Sessions already done or changed stay. */
export async function POST(_request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return notFoundResponse();

  try {
    const removed = await undoBooking(supabase, user.id, id);
    return removed === null ? notFoundResponse() : successResponse({ removed });
  } catch (error) {
    return serverErrorResponse("arthur booking undo failed", error);
  }
}
