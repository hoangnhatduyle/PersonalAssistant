import { z } from "zod";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { dismissFollowUp } from "@/lib/about/followups";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const patchSchema = z.strictObject({ status: z.literal("dismissed") });

/** PATCH /api/about/followups/[id] — the one thing the user can do to a waiting question: dismiss it. */
export async function PATCH(request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return notFoundResponse();

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  try {
    return (await dismissFollowUp(supabase, user.id, id)) ? successResponse({ id }) : notFoundResponse();
  } catch (error) {
    return serverErrorResponse("follow-up dismiss failed", error);
  }
}
