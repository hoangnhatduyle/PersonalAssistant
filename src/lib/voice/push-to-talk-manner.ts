import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { resolveVoicePersona } from "@/lib/voice/realtime/personas";

/**
 * Push-to-talk and typed turns stay quick errands. With the Arthur voice
 * chosen they borrow his polite wording only -- not the call's companion
 * manner, and not his spoken voice.
 */
export const PUSH_TO_TALK_BUTLER_MANNER = `WORDING: you are a composed British butler in your phrasing. Be polite and brief, address the user as "sir" about once in a reply, and use plain, precise sentences. This changes only how you word an answer, never what you do or what needs confirming. Do not start small talk or add remarks the request did not call for.`;

/** The extra wording instruction for this user's turn, or an empty string. Never fails a turn over a preference. */
export async function loadPushToTalkManner(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  try {
    const { data, error } = await supabase.from("user_preferences").select("voice_persona").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return resolveVoicePersona(data?.voice_persona).id === "jarvis" ? PUSH_TO_TALK_BUTLER_MANNER : "";
  } catch (error) {
    console.error("push-to-talk wording preference could not be read:", error instanceof Error ? error.message : error);
    return "";
  }
}
