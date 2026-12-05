import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" }, requireEnv: (name: string) => `fake-${name}` }));

const loaded = vi.hoisted(() => ({ persona: "jarvis" as string | null }));
vi.mock("@/lib/voice/conversation-memory", () => ({
  resolveActiveConversation: async () => ({ conversationId: "c-1" }),
  loadDraftMutation: async () => null,
  loadConversationHistory: async () => [],
}));
vi.mock("@/lib/voice/intent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/voice/intent")>()),
  loadUserTimezone: async () => "UTC",
  loadEntityContext: async () => ({ courses: [], deadlines: [], tasks: [], todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [] }),
}));
vi.mock("@/lib/voice/schedule-loader", () => ({
  loadSchedule: async () => ({}),
  toScheduleToolPayload: () => ({ overdueItems: [], rankedSchedule: [] }),
}));

const { buildCallInstructions } = await import("../session-state");
const { ARTHUR_PERSONA } = await import("../personas");

const supabaseWithPersona = () =>
  ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: loaded.persona ? { voice_persona: loaded.persona } : null }) }) }) }),
  }) as never;

describe("buildCallInstructions", () => {
  it.each(["jarvis", "classic", "coach", null])("always speaks as Arthur, whatever voice was saved before (%s)", async (persona) => {
    loaded.persona = persona;
    const { voice, instructions, greeting } = await buildCallInstructions(supabaseWithPersona(), "u-1");
    expect(voice).toBe(ARTHUR_PERSONA.voice);
    expect(instructions).toContain(ARTHUR_PERSONA.tone);
    expect(greeting).toMatch(/sir/i);
  });
});
