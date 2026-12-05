import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadConversationHistory, loadDraftMutation, resolveActiveConversation } from "@/lib/voice/conversation-memory";
import { loadEntityContext, loadUserTimezone } from "@/lib/voice/intent";
import type { PageContext } from "@/lib/assistant/page-context";
import { describePage } from "@/lib/voice/page-line";
import { draftForArthur, scheduleForArthur } from "@/lib/voice/access-gate";
import { loadSchedule, toScheduleToolPayload } from "@/lib/voice/schedule-loader";
import { SPOKEN_TEXT_STYLE, usesExternalVoice } from "@/lib/voice/realtime/external-voice";
import { buildRealtimeInstructions } from "@/lib/voice/realtime/instructions";
import { ARTHUR_PERSONA, buildToneBlock } from "@/lib/voice/realtime/personas";

/**
 * Everything a call's instructions are built from, loaded the same way a
 * press-to-talk turn loads it (entity context, today's schedule, timezone,
 * open draft, recent history). Used at call start, and again when a confirmed
 * change makes the model's snapshot of the user's data stale.
 */
export async function buildCallInstructions(
  supabase: SupabaseClient<Database>,
  userId: string,
  now: Date = new Date(),
  /** A specific conversation to build for. Defaults to the user's active one; the eval passes its own so concurrent cases stay isolated. */
  conversationId?: string,
  page?: PageContext | null,
): Promise<{ instructions: string; timezone: string; voice: string; speed: number; externalSpeech: boolean; greeting: string }> {
  const conversation = { conversationId: conversationId ?? (await resolveActiveConversation(supabase, userId, now)).conversationId };
  const persona = ARTHUR_PERSONA;
  const [timezone, context, todaySchedule, draft, history] = await Promise.all([
    loadUserTimezone(supabase, userId),
    loadEntityContext(supabase, userId),
    loadSchedule(supabase, userId, "today", now),
    loadDraftMutation(supabase, userId, conversation.conversationId),
    loadConversationHistory(supabase, userId, conversation.conversationId),
  ]);
  const externalSpeech = usesExternalVoice(persona.id);
  return {
    externalSpeech,
    greeting: persona.greeting(now, timezone),
    timezone,
    // The voice cannot change once a call is under way, but the tone rides in the instructions, which a mid-call refresh rebuilds -- so it must be included here, not only at call start.
    voice: persona.voice,
    speed: persona.speed,
    instructions: buildRealtimeInstructions({
      now,
      timezone,
      context,
      todaySchedule: scheduleForArthur(context.access, toScheduleToolPayload(todaySchedule)),
      draft: draftForArthur(context.access, draft),
      history,
      pageLine: describePage(page, context),
      toneBlock: [buildToneBlock(persona), externalSpeech ? SPOKEN_TEXT_STYLE : ""].filter(Boolean).join(" "),
    }),
  };
}
