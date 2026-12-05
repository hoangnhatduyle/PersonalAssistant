import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { arthurAccessPatchSchema, type ArthurAccess } from "@/lib/assistant/access";
import { loadArthurAccess, saveArthurAccessLevel } from "@/lib/assistant/access-server";

/** GET /api/arthur/access — what the caller lets Arthur see and change, defaults filled in. */
export async function GET() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  try {
    return successResponse<ArthurAccess>(await loadArthurAccess(supabase, user.id));
  } catch (error) {
    return serverErrorResponse("arthur access get failed", error);
  }
}

/** PATCH /api/arthur/access — one area's level at a time. */
export async function PATCH(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const parsed = arthurAccessPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  try {
    return successResponse<ArthurAccess>(await saveArthurAccessLevel(supabase, user.id, parsed.data));
  } catch (error) {
    return serverErrorResponse("arthur access update failed", error);
  }
}
