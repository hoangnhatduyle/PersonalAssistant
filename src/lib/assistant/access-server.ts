import type { SupabaseClient } from "@supabase/supabase-js";
import { isLowering, resolveAccess, type ArthurAccess, type ArthurAccessPatch } from "@/lib/assistant/access";
import type { Database } from "@/lib/supabase/types";
import { endConversation, resolveActiveConversation } from "@/lib/voice/conversation-memory";

async function loadStored(supabase: SupabaseClient<Database>, userId: string): Promise<unknown> {
  const { data, error } = await supabase.from("user_preferences").select("arthur_access").eq("user_id", userId).maybeSingle();
  // Never guess on a failed read: guessing the default could share what was switched off.
  if (error) throw new Error(`Arthur's access could not be read: ${error.message}`);
  return data?.arthur_access ?? null;
}

export async function loadArthurAccess(supabase: SupabaseClient<Database>, userId: string): Promise<ArthurAccess> {
  return resolveAccess(await loadStored(supabase, userId));
}

/**
 * Saves one area's level; only chosen areas are stored. Taking something away
 * also ends the current conversation, whose earlier answers (and any open draft
 * or queued steps) may hold what is no longer shared.
 */
export async function saveArthurAccessLevel(supabase: SupabaseClient<Database>, userId: string, { area, level }: ArthurAccessPatch): Promise<ArthurAccess> {
  const stored = await loadStored(supabase, userId);
  const before = resolveAccess(stored);
  const next = { ...((stored ?? {}) as Record<string, string>), [area]: level };

  const { error } = await supabase.from("user_preferences").upsert({ user_id: userId, arthur_access: next }, { onConflict: "user_id" });
  if (error) throw new Error(`Arthur's access could not be saved: ${error.message}`);

  if (isLowering(before[area], level)) {
    const { conversationId } = await resolveActiveConversation(supabase, userId);
    await endConversation(supabase, userId, conversationId, "explicit");
  }
  return resolveAccess(next);
}
