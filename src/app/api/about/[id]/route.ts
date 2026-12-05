import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { aboutEntryPatchSchema } from "@/lib/about/schemas";
import { getAboutEntry, softDeleteAboutEntry, updateAboutEntry } from "@/lib/about/server";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** GET /api/about/[id] — another user's or a deleted entry is not found. */
export async function GET(_request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;
  const { id } = await params;

  try {
    const entry = await getAboutEntry(supabase, user.id, id);
    return entry ? successResponse(entry) : notFoundResponse();
  } catch (error) {
    return serverErrorResponse("about entry get failed", error);
  }
}

/** PATCH /api/about/[id] — `task_ids`, when sent, replaces the linked tasks. */
export async function PATCH(request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;
  const { id } = await params;

  const parsed = aboutEntryPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);
  if (Object.keys(parsed.data).length === 0) return validationErrorResponse("No valid fields to update");

  try {
    const result = await updateAboutEntry(supabase, user.id, id, parsed.data);
    if (result.ok) return successResponse(result.entry);
    if (result.reason === "not_found") return notFoundResponse();
    return validationErrorResponse(result.reason === "unknown_task" ? "A linked task was not found" : "That change is not valid");
  } catch (error) {
    return serverErrorResponse("about entry update failed", error);
  }
}

/** DELETE /api/about/[id] — soft delete; the entry is never sent to the assistant again. */
export async function DELETE(_request: Request, { params }: RouteParams) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;
  const { id } = await params;

  try {
    return (await softDeleteAboutEntry(supabase, user.id, id)) ? successResponse({ id }) : notFoundResponse();
  } catch (error) {
    return serverErrorResponse("about entry delete failed", error);
  }
}
