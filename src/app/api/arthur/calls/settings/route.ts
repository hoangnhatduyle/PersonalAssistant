import { requireAuthenticatedContext } from "@/lib/api/auth";
import { serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { callSettingsSchema, resolveCallSettings, type CallSettings } from "@/lib/arthur-calls/settings";

/** GET /api/arthur/calls/settings -- the caller's choices, defaults filled in. */
export async function GET() {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;

  try {
    const { data, error } = await ctx.supabase.from("user_preferences").select("arthur_calls").eq("user_id", ctx.user.id).maybeSingle();
    if (error) throw error;
    return successResponse<CallSettings>(resolveCallSettings(data?.arthur_calls));
  } catch (error) {
    return serverErrorResponse("call settings get failed", error);
  }
}

/** PUT /api/arthur/calls/settings -- saves the whole set. */
export async function PUT(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;

  const parsed = callSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse("Those call settings are not valid. Calls must start before they stop.");

  try {
    const { error } = await ctx.supabase.from("user_preferences").upsert({ user_id: ctx.user.id, arthur_calls: parsed.data }, { onConflict: "user_id" });
    if (error) throw error;
    return successResponse<CallSettings>(parsed.data);
  } catch (error) {
    return serverErrorResponse("call settings update failed", error);
  }
}
