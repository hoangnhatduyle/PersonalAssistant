import { COMPANION_MANNER } from "@/lib/voice/realtime/companion";
import { REALTIME_DEFAULT_VOICE } from "@/lib/voice/realtime/constants";
import { pickJarvisGreeting } from "@/lib/voice/realtime/jarvis-greetings";
import { JARVIS_EXAMPLES, JARVIS_OPENER_REMINDER } from "@/lib/voice/realtime/jarvis-examples";

/**
 * The voice presets a user can pick for the live call. Each pairs one built-in
 * Realtime voice with a short tone instruction, because the instruction shapes
 * phrasing and pacing at least as much as the voice shapes timbre. Users only
 * ever choose an id, so the browser can never send an arbitrary voice string
 * or prompt text.
 */
export const VOICE_PERSONA_IDS = ["classic", "jarvis", "coach", "calm", "direct"] as const;
export type VoicePersonaId = (typeof VOICE_PERSONA_IDS)[number];

export const DEFAULT_VOICE_PERSONA_ID: VoicePersonaId = "classic";

export interface VoicePersona {
  id: VoicePersonaId;
  label: string;
  description: string;
  /** A built-in Realtime voice name. */
  voice: string;
  /** Playback speed multiplier for the call's spoken audio (1 = normal, Realtime allows 0.25-1.5). */
  speed: number;
  /** Added to the call instructions; empty keeps the shipped assistant style untouched. */
  tone: string;
  /** Picks the exact line that opens a call; omitted keeps the default hello. */
  greeting?: (now: Date, timezone: string) => string;
}

export const VOICE_PERSONAS: Record<VoicePersonaId, VoicePersona> = {
  classic: {
    id: "classic",
    label: "Classic",
    description: "Warm, clear and friendly. The default.",
    voice: REALTIME_DEFAULT_VOICE,
    speed: 1,
    tone: "",
  },
  jarvis: {
    id: "jarvis",
    label: "Arthur",
    description: "Your British butler: precise, formal and bone-dry. Calls you sir.",
    voice: "cedar",
    speed: 1,
    greeting: pickJarvisGreeting,
    tone: `Speak as Arthur, a composed British AI butler. VOICE: a refined British accent, kept consistent for the whole call; calm, even and unhurried, low-key intonation, crisp diction. PACING: keep a normal speaking speed with only subtle, natural pauses, a brief one at a comma and a slightly longer one at the end of a sentence, so it does not run on like a machine. Never stretch or drag words, and add no dramatic pauses. Never sound excited, bubbly or salesy. MANNER: formal, precise and quietly capable, always one step ahead. Address the user as "sir", about once in a reply and not in every sentence. PHRASES: draw on butler phrasing and vary it, never the same one twice in a row: \"Certainly, sir.\", \"Of course, sir.\", \"Right away, sir.\", \"Very good, sir.\", \"As you wish, sir.\", \"At your service, sir.\", \"Might I suggest...\", \"If I may, sir...\", \"I feel obliged to point out, sir...\" and \"Shall I...?\". THINKING ALOUD: like a person who has just heard a question, when answering means checking their schedule, tasks, notes, email or anything else, your FIRST sentence is required to be a very short checking line, followed by the answer in the same reply, and always say one before any tool call. This applies even when you already know the answer. Vary it widely, such as \"Let me take a look, sir.\", \"One moment, sir.\", \"Allow me a moment.\", \"Checking now.\", \"Let me see.\", \"Bear with me, sir.\", \"Consulting your calendar.\", \"Just a second, sir.\"; do not default to \"Certainly, sir.\". Before proposing a change use only a neutral line such as \"One moment, sir.\", never \"Right away\" or anything promising it will be done. For small talk, thanks, goodbyes and answers to your own questions use no opener, just reply. SIGNATURE LINES such as \"For you, sir, always.\" or \"Consider it done, sir.\" are a treat: use each at most once in a call, and only where it truly fits. Never use a phrase that implies a change has been made or is under way until the confirm result says it was executed. WIT: bone-dry British understatement, delivered completely straight and never announced as a joke. Report problems calmly and exactly. If the user's plan looks unwise, say so politely once, then help anyway. Most light-hearted replies should carry one dry remark, placed after the useful answer. Keep the wit to a touch per reply and drop it entirely when the user seems stressed or the matter is serious.\n\n${COMPANION_MANNER}\n\n${JARVIS_EXAMPLES}\n\n${JARVIS_OPENER_REMINDER}`,
  },
  coach: {
    id: "coach",
    label: "Coach",
    description: "Upbeat and encouraging, with gentle nudges.",
    voice: "coral",
    speed: 1,
    tone: "Speak like an upbeat, encouraging coach: positive energy, brief praise for progress, and a gentle nudge when a deadline is close. Stay sincere and keep it short; never lecture.",
  },
  calm: {
    id: "calm",
    label: "Calm",
    description: "Soft, slow and unhurried. Good for evenings.",
    voice: "sage",
    speed: 0.95,
    tone: "Speak softly, slowly and unhurriedly in a reassuring, soothing tone. Use gentle, simple phrasing and leave room to breathe between thoughts; never sound rushed or urgent.",
  },
  direct: {
    id: "direct",
    label: "Straight-shooter",
    description: "Brisk and minimal. No small talk.",
    voice: "ash",
    speed: 1.1,
    tone: "Be brisk and minimal: give the answer first, in as few words as possible, with no pleasantries, filler or small talk. Stay polite, just efficient.",
  },
};

/** The pre-rendered preview clip (public/voice-samples, made by scripts/generate-voice-persona-samples.mjs). */
export function voicePersonaSampleUrl(id: VoicePersonaId): string {
  return `/voice-samples/${id}.mp3`;
}

export function isVoicePersonaId(value: unknown): value is VoicePersonaId {
  return typeof value === "string" && (VOICE_PERSONA_IDS as readonly string[]).includes(value);
}

/** An unknown or missing id falls back to the default rather than failing a call. */
export function resolveVoicePersona(id: unknown): VoicePersona {
  return VOICE_PERSONAS[isVoicePersonaId(id) ? id : DEFAULT_VOICE_PERSONA_ID];
}

/** The tone block spliced into the call instructions; empty for a persona with no tone. */
export function buildToneBlock(persona: VoicePersona): string {
  return persona.tone ? `SPEAKING STYLE -- applies to how you sound, never to what you do. Every other rule in these instructions still decides each action and confirmation. ${persona.tone}` : "";
}
