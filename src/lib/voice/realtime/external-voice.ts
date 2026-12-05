/**
 * Arthur's voice, on calls and push-to-talk replies alike: ElevenLabs when the
 * server has REALTIME_JARVIS_VOICE=elevenlabs and a key, otherwise (and when
 * ElevenLabs fails) the OpenAI backup below.
 */

/** ElevenLabs' stock British voice "George". */
export const JARVIS_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";
export const JARVIS_ELEVENLABS_MODEL = "eleven_flash_v2_5";
export const JARVIS_ELEVENLABS_VOICE_SETTINGS = { stability: 0.6, similarityBoost: 0.8, speed: 0.95 };
export const JARVIS_BACKUP_VOICE = "cedar";
export const JARVIS_BACKUP_INSTRUCTIONS = "A composed British butler: calm, precise and understated.";
/** Sample rate of the raw 16-bit mono audio the speech route returns. */
export const CALL_SPEECH_SAMPLE_RATE = 24000;
export const CALL_SPEECH_MAX_CHARS = 600;

/** Added to the instructions when the reply is text that another engine reads aloud. */
export const SPOKEN_TEXT_STYLE = "Your reply text is read aloud by a speech engine: write only plain spoken sentences, with no markdown, lists, emoji, headings or stage directions.";

export function usesExternalVoice(personaId: string, env: Record<string, string | undefined> = process.env): boolean {
  return personaId === "jarvis" && env.REALTIME_JARVIS_VOICE === "elevenlabs" && Boolean(env.ELEVENLABS_API_KEY);
}
