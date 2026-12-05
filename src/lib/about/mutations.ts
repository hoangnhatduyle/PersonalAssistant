import type { SupabaseClient } from "@supabase/supabase-js";
import { ABOUT_DETAILS_MAX_CHARS, COURSE_REFLECTION_MAX_CHARS } from "@/lib/about/constants";
import type { AboutPendingMutation } from "@/lib/about/mutation-schema";
import { createAboutEntry, getAboutEntry, updateAboutEntry } from "@/lib/about/server";
import type { CoursePatch } from "@/lib/api/schemas";
import type { Database } from "@/lib/supabase/types";

/** Carrying out an approved change to About me, or to how a course went. Called only after the user's yes. */

/** The entry or course is gone, someone else's, or switched off for the assistant. */
export class AboutTargetUnavailableError extends Error {}

/** Adding would pass the length limit. Nothing is cut to make room. */
export class AboutTextFullError extends Error {}

function appended(existing: string | null, addition: string, limit: number): string {
  const next = existing?.trim() ? `${existing.trimEnd()}\n${addition}` : addition;
  if (next.length > limit) throw new AboutTextFullError("That note is full, so I have left it as it was. You can trim it by hand.");
  return next;
}

export async function executeAboutMutation(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: AboutPendingMutation,
): Promise<{ summary: string; data: unknown }> {
  if (mutation.operation === "create") {
    const created = await createAboutEntry(supabase, userId, mutation.payload, "assistant");
    if (!created.ok) throw new Error(`about entry could not be saved: ${created.reason}`);
    return { summary: `Saved to About you: "${created.entry.title}".`, data: created.entry };
  }

  const entry = await getAboutEntry(supabase, userId, mutation.targetId);
  if (!entry || !entry.use_in_assistant) throw new AboutTargetUnavailableError(`about entry ${mutation.targetId} is not available`);
  const { add_details: addition, status } = mutation.payload;
  const updated = await updateAboutEntry(supabase, userId, entry.id, {
    ...(addition ? { details: appended(entry.details, addition, ABOUT_DETAILS_MAX_CHARS) } : {}),
    ...(status ? { status } : {}),
  });
  if (!updated.ok) throw new Error(`about entry could not be updated: ${updated.reason}`);
  return { summary: `Updated About you: "${updated.entry.title}".`, data: updated.entry };
}

/** "How it went" is the user's own writing: what Arthur records is added below it. */
export async function withAppendedReflection(supabase: SupabaseClient<Database>, userId: string, courseId: string, patch: CoursePatch): Promise<CoursePatch> {
  if (!patch.reflection) return patch;
  const { data, error } = await supabase.from("courses").select("reflection").eq("id", courseId).eq("user_id", userId).is("deleted_at", null).maybeSingle();
  if (error) throw error;
  if (!data) throw new AboutTargetUnavailableError(`course ${courseId} is not available`);
  return { ...patch, reflection: appended(data.reflection, patch.reflection, COURSE_REFLECTION_MAX_CHARS) };
}
