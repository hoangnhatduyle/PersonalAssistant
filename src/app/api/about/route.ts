import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { aboutEntryPayloadSchema } from "@/lib/about/schemas";
import { createAboutEntry, listAboutEntries } from "@/lib/about/server";

/** GET /api/about — the caller's live "About me" entries, newest first, with linked tasks. */
export async function GET() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  try {
    return successResponse(await listAboutEntries(supabase, user.id));
  } catch (error) {
    return serverErrorResponse("about entries list failed", error);
  }
}

/** POST /api/about — 201 with the entry. Entries made here are always the user's own writing (source "manual"). */
export async function POST(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const parsed = aboutEntryPayloadSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  try {
    const result = await createAboutEntry(supabase, user.id, parsed.data);
    if (result.ok) return successResponse(result.entry, { status: 201 });
    return validationErrorResponse(result.reason === "unknown_task" ? "A linked task was not found" : "That entry is not valid");
  } catch (error) {
    return serverErrorResponse("about entry create failed", error);
  }
}
