import { z } from "zod";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { createServiceRoleClient } from "@/lib/supabase/service";

const bodySchema = z.object({ status: z.enum(["answered", "declined"]) }).strict();

/**
 * PATCH /api/arthur/calls/[id] -- how the user dealt with a call. Users cannot
 * write arthur_calls themselves, so this uses the service role, changes only
 * the status, and only on a row that is the caller's own.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !parsed.success) return validationErrorResponse("status must be answered or declined");

  try {
    const { data, error } = await createServiceRoleClient().from("arthur_calls").update({ status: parsed.data.status }).eq("id", id).eq("user_id", ctx.user.id).select("id");
    if (error) throw error;
    return data.length ? successResponse({ id }) : notFoundResponse();
  } catch (error) {
    return serverErrorResponse("call status update failed", error);
  }
}
