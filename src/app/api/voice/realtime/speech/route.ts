import { recordBackupVoice } from "@/lib/assistant/activity";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { notFoundResponse, serverErrorResponse, validationErrorResponse } from "@/lib/api/response";
import { REALTIME_MAX_CALL_SECONDS } from "@/lib/voice/realtime/constants";
import { usesExternalVoice } from "@/lib/voice/realtime/external-voice";
import { speechRequestSchema } from "@/lib/voice/realtime/schemas";
import { synthesizeCallSpeech } from "@/lib/voice/realtime/synthesize-speech";

/**
 * POST /api/voice/realtime/speech -- one sentence of a live call's reply as
 * raw audio, for the trial external voice. The ElevenLabs key stays here. Only
 * the caller's own call that is still open and inside the time cap is served,
 * so this cannot be used as a general (paid) text-to-speech endpoint.
 */
export async function POST(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;
  if (!usesExternalVoice("jarvis")) return notFoundResponse();

  const parsed = speechRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse(parsed.error.message);

  try {
    const earliestStart = new Date(Date.now() - REALTIME_MAX_CALL_SECONDS * 1000).toISOString();
    const { data: call, error } = await supabase.from("voice_realtime_calls").select("id").eq("id", parsed.data.callId).is("ended_at", null).gte("started_at", earliestStart).maybeSingle();
    if (error) throw new Error(`call lookup failed: ${error.message}`);
    if (!call) return notFoundResponse();

    const { audio, provider } = await synthesizeCallSpeech(parsed.data.text);
    if (provider !== "elevenlabs") await recordBackupVoice(supabase, user.id);
    return new Response(new Uint8Array(audio), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-Speech-Provider": provider } });
  } catch (error) {
    return serverErrorResponse("call speech failed", error);
  }
}
