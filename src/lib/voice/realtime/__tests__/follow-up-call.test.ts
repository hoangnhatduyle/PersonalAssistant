import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" }, requireEnv: (name: string) => `fake-${name}` }));

const state = vi.hoisted(() => ({ about: "propose", due: vi.fn() }));
vi.mock("@/lib/about/followups", () => ({ dueFollowUp: state.due, markDueFollowUpAsked: vi.fn() }));
vi.mock("@/lib/voice/conversation-memory", () => ({
  resolveActiveConversation: async () => ({ conversationId: "c-1" }),
  loadDraftMutation: async () => null,
  loadConversationHistory: async () => [],
}));
vi.mock("@/lib/voice/intent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/voice/intent")>()),
  loadUserTimezone: async () => "Pacific/Auckland",
  loadEntityContext: async () => ({
    courses: [], deadlines: [], tasks: [], todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [],
    access: { schedule: "propose", about: state.about, email: "propose", people: "read", knowledge: "read" },
  }),
}));
vi.mock("@/lib/voice/schedule-loader", () => ({ loadSchedule: async () => ({}), toScheduleToolPayload: () => ({ overdueItems: [], rankedSchedule: [] }) }));

const { buildCallInstructions } = await import("../session-state");
const { buildRealtimeTools } = await import("../tools");
const { executeCallTool } = await import("../tool-executor");
const { CONVERSATION_TOOLS } = await import("@/lib/voice/tools");

const NOW = new Date("2026-06-15T20:00:00.000Z");
const ID = "aaaaaaaa-1111-4111-8111-111111111111";
const start = (raise = true) => buildCallInstructions({} as never, "u-1", NOW, undefined, null, { raiseFollowUp: raise });

beforeEach(() => {
  state.about = "propose";
  state.due.mockReset().mockResolvedValue({ id: ID, question: "How did the interview go?" });
});

describe("raising a follow-up on a call", () => {
  it("gives him the one due today in the user's zone, to raise after the greeting unless something is urgent", async () => {
    const { instructions } = await start();
    expect(state.due).toHaveBeenCalledWith(expect.anything(), "u-1", "2026-06-16");
    expect(instructions).toContain("How did the interview go?");
    expect(instructions).toContain(ID);
    expect(instructions).toMatch(/urgent/);
    expect(instructions).toContain("mark_follow_up_asked");
  });

  it("never adds one on a mid-call refresh", async () => {
    const { instructions } = await start(false);
    expect(state.due).not.toHaveBeenCalled();
    expect(instructions).not.toContain("How did the interview go?");
  });

  it("raises nothing, and offers none, with About me off", async () => {
    state.about = "off";
    const { instructions } = await start();
    expect(state.due).not.toHaveBeenCalled();
    expect(instructions).not.toContain('target_type "follow_up"');
    expect(instructions).not.toContain("mark_follow_up_asked");
  });

  it("only offers to note one when he may propose it", async () => {
    expect((await start()).instructions).toContain("Shall I ask you how it goes");
    state.about = "read";
    expect((await start()).instructions).not.toContain("Shall I ask you how it goes");
  });

  it("still starts the call if follow-ups cannot be read", async () => {
    state.due.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(start()).resolves.toMatchObject({ instructions: expect.any(String) });
  });
});

describe("follow-up abilities exist on calls only", () => {
  const properties = (parameters: unknown) => (parameters as { properties: Record<string, { enum?: string[] }> }).properties;

  it("lets a call propose one, which push-to-talk's tools do not offer", () => {
    const onCall = properties(buildRealtimeTools().find((tool) => tool.name === "propose_mutation")!.parameters);
    const typedOrSpoken = properties(CONVERSATION_TOOLS.find((tool) => tool.name === "propose_mutation")!.parameters);
    expect(onCall.target_type.enum).toContain("follow_up");
    expect(typedOrSpoken.target_type.enum).not.toContain("follow_up");
    for (const field of ["follow_up_question", "ask_after", "about_entry_id"]) {
      expect(onCall).toHaveProperty(field);
      expect(typedOrSpoken).not.toHaveProperty(field);
    }
    expect(buildRealtimeTools().map((tool) => tool.name)).toContain("mark_follow_up_asked");
  });

  const run = (about: string, marked: boolean, args = JSON.stringify({ follow_up_id: ID })) => {
    const markAsked = vi.fn(async () => marked);
    const ports = { loadState: async () => ({ context: { access: { about } }, timezone: "UTC", conversationId: "c-1" }), markFollowUpAsked: markAsked } as never;
    return { markAsked, result: executeCallTool(ports, { name: "mark_follow_up_asked", arguments: args, lastUserTranscript: "fine", batch: ["mark_follow_up_asked"] }, NOW) };
  };

  it("ticks off the one he asked, without a yes", async () => {
    const { markAsked, result } = run("read", true);
    await expect(result).resolves.toMatchObject({ output: { status: "noted" } });
    expect(markAsked).toHaveBeenCalledWith(ID, "UTC", NOW);
  });

  it("says so when there was nothing to tick off, or the arguments are bad", async () => {
    await expect(run("read", false).result).resolves.toMatchObject({ output: { status: "not_found" } });
    await expect(run("read", true, "{}").result).resolves.toHaveProperty("output.error");
    const off = run("off", true);
    await expect(off.result).resolves.toHaveProperty("output.error");
    expect(off.markAsked).not.toHaveBeenCalled();
  });
});
