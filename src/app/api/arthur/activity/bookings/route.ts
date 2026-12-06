import { z } from "zod";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { recordBooking } from "@/lib/assistant/activity";
import { canPropose } from "@/lib/assistant/access";
import { loadArthurAccess } from "@/lib/assistant/access-server";

const MAX_BOOKED_AT_ONCE = 10;
const bodySchema = z.object({ appointment_ids: z.array(z.uuid()).min(1).max(MAX_BOOKED_AT_ONCE) });

/** POST /api/arthur/activity/bookings — notes study sessions the user just had Arthur book, so they can be taken back. */
export async function POST(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  try {
    if (!canPropose(await loadArthurAccess(supabase, user.id), "schedule")) return notFoundResponse();
    const id = await recordBooking(supabase, user.id, parsed.data.appointment_ids);
    return id ? successResponse({ id }) : notFoundResponse();
  } catch (error) {
    return serverErrorResponse("arthur booking record failed", error);
  }
}
