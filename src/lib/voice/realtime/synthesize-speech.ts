import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import OpenAI from "openai";
import { requireEnv } from "@/lib/env";
import {
  CALL_SPEECH_SAMPLE_RATE,
  JARVIS_BACKUP_INSTRUCTIONS,
  JARVIS_BACKUP_VOICE,
  JARVIS_ELEVENLABS_MODEL,
  JARVIS_ELEVENLABS_VOICE_ID,
  JARVIS_ELEVENLABS_VOICE_SETTINGS,
} from "@/lib/voice/realtime/external-voice";

export interface CallSpeech {
  /** Raw 16-bit little-endian mono PCM at CALL_SPEECH_SAMPLE_RATE. */
  audio: Buffer;
  provider: "elevenlabs" | "openai";
}

async function withElevenLabs(text: string): Promise<Buffer> {
  const client = new ElevenLabsClient({ apiKey: requireEnv("ELEVENLABS_API_KEY") });
  const stream = await client.textToSpeech.convert(JARVIS_ELEVENLABS_VOICE_ID, {
    text,
    modelId: JARVIS_ELEVENLABS_MODEL,
    outputFormat: `pcm_${CALL_SPEECH_SAMPLE_RATE}`,
    voiceSettings: JARVIS_ELEVENLABS_VOICE_SETTINGS,
  });
  return Buffer.from(await new Response(stream).arrayBuffer());
}

/** The backup when ElevenLabs fails (out of credits, outage): Arthur's OpenAI voice, so the call keeps talking. */
async function withOpenAI(text: string): Promise<Buffer> {
  const openai = new OpenAI({ apiKey: requireEnv("OPENAI_API_KEY") });
  const response = await openai.audio.speech.create({ model: "gpt-4o-mini-tts", voice: JARVIS_BACKUP_VOICE, input: text, instructions: JARVIS_BACKUP_INSTRUCTIONS, response_format: "pcm" });
  return Buffer.from(await response.arrayBuffer());
}

export async function synthesizeCallSpeech(text: string): Promise<CallSpeech> {
  try {
    return { audio: await withElevenLabs(text), provider: "elevenlabs" };
  } catch (error) {
    console.error("ElevenLabs call speech failed, falling back to OpenAI:", error instanceof Error ? error.message : error);
    return { audio: await withOpenAI(text), provider: "openai" };
  }
}
