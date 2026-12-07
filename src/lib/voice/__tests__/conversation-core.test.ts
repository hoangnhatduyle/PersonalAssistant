import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAccess } from "@/lib/assistant/access";
import { dispatchTool } from "@/lib/voice/conversation-core";
import { PUSH_TO_TALK_BUTLER_MANNER } from "@/lib/voice/push-to-talk-manner";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadSchedule } from "@/lib/voice/schedule-loader";

const mocks = vi.hoisted(() => ({
  responsesCreate: vi.fn(),
}));

vi.mock("openai", () => ({
  default: vi.fn().mockImplementation(function () {
    return { responses: { create: mocks.responsesCreate } };
  }),
}));

vi.mock("@/lib/voice/conversation-memory", () => ({
  loadConversationHistory: vi.fn().mockResolvedValue([]),
  endConversation: vi.fn(),
  resolveActiveConversation: vi.fn(),
  loadDraftMutation: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/voice/schedule-loader", () => ({
  loadSchedule: vi.fn().mockResolvedValue({ overdueItems: [], rankedSchedule: [], courses: [] }),
  // Mirrors the real implementation's model-facing shape: courses is
  // deliberately dropped here too (see schedule-loader.ts's doc comment on
  // toScheduleToolPayload -- a confirmed hallucination source, not just
  // dead weight) so a test asserting on this mock's output shape reflects
  // reality.
  toScheduleToolPayload: (result: { overdueItems: unknown; rankedSchedule: unknown }) => ({
    overdueItems: result.overdueItems,
    rankedSchedule: result.rankedSchedule,
  }),
}));

vi.mock("@/lib/voice/suggestions-lookup", () => ({
  runSuggestionsLookup: vi.fn().mockResolvedValue({ message: "No new suggestions right now." }),
}));

vi.mock("@/lib/voice/deadline-progress-lookup", () => ({
  runDeadlineProgressLookup: vi.fn().mockResolvedValue({ message: "2 of 3 sessions done." }),
}));

vi.mock("@/lib/voice/weekly-review-lookup", () => ({
  runWeeklyReviewLookup: vi.fn().mockResolvedValue({ message: "You completed 5 items. Next week is clear." }),
}));

vi.mock("@/lib/voice/email-triage-lookup", () => ({
  runEmailTriageLookup: vi.fn().mockResolvedValue({ message: "I checked 3 new emails in Gmail. 1 email needs action." }),
  runStoredEmailTriageLookup: vi.fn().mockResolvedValue({ message: "1 email needs action." }),
}));

// loadEntityContext/loadUserTimezone are the two DB-touching calls
// runConversationTurn makes unconditionally -- mocked so these tests never
// hit a real Supabase instance. mutationSchema/toPendingMutation are kept
// REAL (via importOriginal): the "schema-invalid payload throws" test below
// specifically exercises their actual validation logic, not a stand-in.
vi.mock("@/lib/voice/intent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/voice/intent")>();
  return {
    ...actual,
    loadEntityContext: vi
      .fn()
      .mockResolvedValue({ courses: [], deadlines: [], tasks: [], todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [] }),
    loadUserTimezone: vi.fn().mockResolvedValue("UTC"),
  };
});

import { loadDraftMutation } from "@/lib/voice/conversation-memory";
import { CANCEL_SCOPE_QUESTION, RECURRENCE_DAYS_QUESTION, RECURRENCE_QUESTION } from "@/lib/voice/deadline-recurrence-gate";
import { runSuggestionsLookup } from "@/lib/voice/suggestions-lookup";
import { runDeadlineProgressLookup } from "@/lib/voice/deadline-progress-lookup";
import { runWeeklyReviewLookup } from "@/lib/voice/weekly-review-lookup";
import { runEmailTriageLookup, runStoredEmailTriageLookup } from "@/lib/voice/email-triage-lookup";
import { loadEntityContext, loadUserTimezone, mutationDraftSchema, type EntityContext } from "@/lib/voice/intent";
import { getValidDeadlineEvents, getValidTaskEvents } from "@/lib/api/transitions";
import { buildTurnContext, CONVERSATION_SYSTEM_PROMPT, runConversationTurn } from "../conversation-core";

const VALID_TARGET_ID = "11111111-1111-4111-8111-111111111111";
const PERSON_ID = "22222222-2222-4222-8222-222222222222";
const UNKNOWN_PERSON_ID = "33333333-3333-4333-8333-333333333333";
const DEADLINE_ID = "44444444-4444-4444-8444-444444444444";
const fakeSupabase = {} as SupabaseClient<Database>;

/**
 * An entity-context deadline row. validEvents comes from the real transition
 * table rather than a literal, so a change to the state machine surfaces here
 * instead of leaving the fixture quietly describing a status that no longer
 * permits those events.
 */
function contextDeadline(
  overrides: Partial<EntityContext["deadlines"][number]> & { id: string },
): EntityContext["deadlines"][number] {
  const status = overrides.status ?? "Not Started";
  return {
    title: "Homework 1",
    course_id: "course-1",
    due_at: "2026-09-25T22:00:00.000Z",
    recurring: false,
    ...overrides,
    status,
    validEvents: getValidDeadlineEvents(status),
  };
}

interface FakeToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

// Each fake call is deliberately given a DIFFERENT `id` (the output item's
// own identity) and `call_id` (the correlation id the matching
// function_call_output must echo back) -- if these were left identical, a
// real bug in the code under test (reading `.id` instead of `.call_id`
// when pushing a tool result) would pass every test by coincidence.
function toolCallResponse(calls: FakeToolCall[]) {
  return {
    output: calls.map((call) => ({
      type: "function_call" as const,
      id: `fc_${call.id}`,
      call_id: call.id,
      name: call.name,
      arguments: JSON.stringify(call.arguments),
    })),
  };
}

const validProposeMutationArgs = {
  confidence: 0.97,
  summary: "Delete the task",
  target_type: "task",
  operation: "delete",
  target_id: VALID_TARGET_ID,
  course_id: null,
  title: null,
  due_at: null,
  body: null,
  priority: null,
  reminder_lead_minutes: null,
  event: null,
  snooze_until: null,
};

describe("runConversationTurn", () => {
  beforeEach(() => {
    vi.mocked(loadSchedule).mockClear();
    vi.mocked(runDeadlineProgressLookup).mockClear();
  });

  it("returns a mutation_proposal when propose_mutation is called alone", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate.mockResolvedValueOnce(
      toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: validProposeMutationArgs }]),
    );

    const result = await runConversationTurn(fakeSupabase, "user-1", "delete my task", "conv-1");

    expect(result).toEqual({
      kind: "mutation_proposal",
      confidence: 0.97,
      summary: "Delete the task",
      mutation: { targetType: "task", operation: "delete", targetId: VALID_TARGET_ID },
      conversationId: "conv-1",
      queuedSteps: [],
    });
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(1);
    expect(loadSchedule).toHaveBeenCalledWith(fakeSupabase, "user-1", "today", expect.any(Date));
  });

  // General multi-step command queue (Workstream C, swirling-beaming-
  // nautilus.md): propose_mutation's additional_steps array is mapped
  // through toPendingMutation exactly like the primary mutation, in order.
  it("maps propose_mutation's additional_steps into queuedSteps, each through the same toPendingMutation as the primary mutation", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate.mockResolvedValueOnce(
      toolCallResponse([
        {
          id: "call_1",
          name: "propose_mutation",
          arguments: {
            confidence: 0.97,
            summary: "Add blink Cincinnati for Thursday, October 8th.",
            target_type: "event",
            operation: "create",
            target_id: null,
            title: "blink Cincinnati",
            date: "2026-10-08",
            time: "7:00 PM",
            duration_minutes: 240,
            location: null,
            event: null,
            additional_steps: [
              {
                summary: "Also add blink Cincinnati for Friday, October 9th, 7 to 11 PM?",
                target_type: "event",
                operation: "create",
                target_id: null,
                title: "blink Cincinnati",
                date: "2026-10-09",
                time: "7:00 PM",
                duration_minutes: 240,
                location: null,
                event: null,
              },
              {
                summary: "Also add blink Cincinnati for Saturday, October 10th, 7 to 11 PM?",
                target_type: "event",
                operation: "create",
                target_id: null,
                title: "blink Cincinnati",
                date: "2026-10-10",
                time: "7:00 PM",
                duration_minutes: 240,
                location: null,
                event: null,
              },
            ],
          },
        },
      ]),
    );

    const result = await runConversationTurn(fakeSupabase, "user-1", "add my festival, every night this weekend", "conv-1");

    expect(result).toMatchObject({ kind: "mutation_proposal" });
    if (result.kind !== "mutation_proposal") throw new Error("expected a mutation_proposal");
    expect(result.mutation).toEqual({
      targetType: "event",
      operation: "create",
      payload: { title: "blink Cincinnati", date: "2026-10-08", time: "7:00 PM", duration_minutes: 240 },
    });
    expect(result.queuedSteps).toEqual([
      {
        summary: "Also add blink Cincinnati for Friday, October 9th, 7 to 11 PM?",
        mutation: {
          targetType: "event",
          operation: "create",
          payload: { title: "blink Cincinnati", date: "2026-10-09", time: "7:00 PM", duration_minutes: 240 },
        },
      },
      {
        summary: "Also add blink Cincinnati for Saturday, October 10th, 7 to 11 PM?",
        mutation: {
          targetType: "event",
          operation: "create",
          payload: { title: "blink Cincinnati", date: "2026-10-10", time: "7:00 PM", duration_minutes: 240 },
        },
      },
    ]);
  });

  // A step that fails its own target-type's required-field rule fails the
  // whole propose_mutation call, the same recoverable-ZodError path (one
  // retry, then a genuine failure) any other invalid proposal takes -- see
  // "throws when propose_mutation's arguments keep failing mutationSchema
  // validation" above. Resolving 2 of 3 steps and silently dropping the
  // third would leave the user with an incomplete plan they never agreed to.
  it("rejects the whole propose_mutation call when a queued step is itself invalid, after one recovery attempt", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate.mockResolvedValue(
      toolCallResponse([
        {
          id: "call_1",
          name: "propose_mutation",
          arguments: {
            ...validProposeMutationArgs,
            additional_steps: [{ summary: "Also add a task?", target_type: "task", operation: "create", target_id: null, title: null }],
          },
        },
      ]),
    );

    await expect(runConversationTurn(fakeSupabase, "user-1", "delete my task, and add another", "conv-1")).rejects.toThrow();
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(2);
  });

  // Mirrors the existing respond_to_user-bundling guard: a finalizing tool
  // call (respond_to_user OR propose_mutation) bundled with another tool
  // call in the same batch means the model committed to a final action
  // before seeing that other tool's result -- reject it and let the loop
  // continue once that result is in hand.
  it("rejects propose_mutation bundled with another tool call in the same batch, then continues once the data call resolves", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate
      .mockResolvedValueOnce(
        toolCallResponse([
          { id: "call_1", name: "get_schedule", arguments: { window: "date", date: "2026-09-05" } },
          { id: "call_2", name: "propose_mutation", arguments: validProposeMutationArgs },
        ]),
      )
      .mockResolvedValueOnce(toolCallResponse([{ id: "call_3", name: "respond_to_user", arguments: { message: "Done", needs_follow_up: false } }]));

    const result = await runConversationTurn(fakeSupabase, "user-1", "what's due, and delete my task", "conv-1");

    expect(result).toEqual({
      kind: "answer",
      message: "Done",
      needsFollowUp: false,
      conversationId: "conv-1",
    });
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(2);
    // 1 unconditional prefetch in setup + 1 real model-issued get_schedule
    // (window "date") call in the batch above -- the deliberate
    // graceful-fallback path, not a hard rejection, so it still dispatches
    // and costs a real DB round-trip.
    expect(loadSchedule).toHaveBeenCalledTimes(2);
  });

  // Production incident (2026-09-22): asked to create a 4-day multi-day
  // event, the model answered "Confirm: create four separate events...?" via
  // respond_to_user, then on the user's "yes" bundled respond_to_user AND
  // propose_mutation in the SAME batch. Only the tool call object `.find()`
  // happens to return gets the graceful "must be called alone" retry — any
  // OTHER finalizing call in the same batch used to fall through to
  // dispatchTool, which throws a raw, unrecoverable Error for a finalizing
  // tool name by design (see dispatchTool's switch). That crashed the whole
  // turn instead of asking the model to retry, which is what the user
  // experienced as the session going silent/erroring right after asking for
  // confirmation, never actually confirming.
  it("gracefully rejects EVERY finalizing tool call in a batch of 2+, not just the one found first", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate
      .mockResolvedValueOnce(
        toolCallResponse([
          { id: "call_1", name: "respond_to_user", arguments: { message: "Confirm: create it?", needs_follow_up: true } },
          { id: "call_2", name: "propose_mutation", arguments: validProposeMutationArgs },
        ]),
      )
      .mockResolvedValueOnce(toolCallResponse([{ id: "call_3", name: "propose_mutation", arguments: validProposeMutationArgs }]));

    const result = await runConversationTurn(fakeSupabase, "user-1", "yes", "conv-1");

    expect(result).toEqual({
      kind: "mutation_proposal",
      confidence: 0.97,
      summary: "Delete the task",
      mutation: { targetType: "task", operation: "delete", targetId: VALID_TARGET_ID },
      conversationId: "conv-1",
      queuedSteps: [],
    });
  });

  it("throws when propose_mutation's arguments keep failing mutationSchema validation (never invents an id past a bad one)", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate.mockResolvedValue(
      toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: { ...validProposeMutationArgs, target_id: "not-a-uuid" } }]),
    );

    await expect(runConversationTurn(fakeSupabase, "user-1", "delete my task", "conv-1")).rejects.toThrow();
    // One recovery attempt (see the test below), then the original error surfaces.
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(2);
  });

  // Production incident (2026-09-21): "add a deadline for PHYS 6540 tomorrow at 8" -- the model
  // proposed a deadline create it couldn't fully fill in (no title), the schema rejected it, and the
  // whole turn collapsed into the generic "Sorry, I had trouble processing that" with nothing kept, so
  // the user had to start over. A proposal missing required fields must instead go back to the model as
  // a recoverable tool error, so it can save what it knows as a draft and ask for exactly what's missing.
  describe("a propose_mutation missing required fields", () => {
    const incompleteDeadlineArgs = {
      ...validProposeMutationArgs,
      summary: "Create a deadline",
      target_type: "deadline",
      operation: "create",
      target_id: null,
      course_id: VALID_TARGET_ID,
      title: null,
      due_at: "2026-09-22T20:00:00-04:00",
    };

    it("is fed back to the model as a tool error and the turn continues, rather than failing the whole turn", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: incompleteDeadlineArgs }]))
        .mockResolvedValueOnce(
          toolCallResponse([
            {
              id: "call_2",
              name: "save_mutation_draft",
              arguments: { ...incompleteDeadlineArgs, question: "What should I call the deadline?" },
            },
          ]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "add a deadline for physics tomorrow at 8", "conv-1");

      expect(result).toMatchObject({
        kind: "answer",
        message: "What should I call the deadline?",
        needsFollowUp: true,
        conversationId: "conv-1",
        draftMutation: { question: "What should I call the deadline?" },
      });
      expect(mocks.responsesCreate).toHaveBeenCalledTimes(2);

      const secondCallInput = mocks.responsesCreate.mock.calls[1][0].input as Array<{ type: string; call_id?: string; output?: string }>;
      const toolError = secondCallInput.find((item) => item.type === "function_call_output" && item.call_id === "call_1");
      expect(toolError).toBeDefined();
      expect(toolError!.output).toMatch(/save_mutation_draft/);
      expect(toolError!.output).toMatch(/title/);
    });

    it("can still be completed on the recovery turn by a propose_mutation that now has every field", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: incompleteDeadlineArgs }]))
        .mockResolvedValueOnce(
          toolCallResponse([
            { id: "call_2", name: "propose_mutation", arguments: { ...incompleteDeadlineArgs, title: "Homework six", recurring: false } },
          ]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "add a deadline for physics tomorrow at 8", "conv-1");

      expect(result.kind).toBe("mutation_proposal");
    });
  });

  it("prefetches today's schedule unconditionally and answers a 'today' question in a single model call", async () => {
    mocks.responsesCreate.mockReset();
    vi.mocked(loadSchedule).mockResolvedValueOnce({
      scheduleItems: [],
      overdueItems: [],
      rankedSchedule: [{ date: "2026-09-03", items: [{ kind: "task", id: "t1", title: "Submit form", priority: "High", context: null }] }],
      courses: [],
    });
    mocks.responsesCreate.mockResolvedValueOnce(
      toolCallResponse([{ id: "call_1", name: "respond_to_user", arguments: { message: "Submit form is due today.", needs_follow_up: false } }]),
    );

    const result = await runConversationTurn(fakeSupabase, "user-1", "what's due today?", "conv-1");

    expect(loadSchedule).toHaveBeenCalledWith(fakeSupabase, "user-1", "today", expect.any(Date));
    const [firstCallArgs] = mocks.responsesCreate.mock.calls[0];
    expect(firstCallArgs.instructions).toBe(`${CONVERSATION_SYSTEM_PROMPT}\n\n${PUSH_TO_TALK_BUTLER_MANNER}`);
    expect(firstCallArgs.instructions).not.toContain("Current time:");
    expect(firstCallArgs.instructions).toContain("never call get_schedule for today again");
    expect(firstCallArgs.instructions).toContain("rank 1–3 items and say what has to slip");
    // Regression guard for a real observed hallucination: the model carried
    // a recurring class forward from an earlier turn's answer into a day it
    // didn't actually meet on. Just asserts the guarding instruction is
    // present in the built prompt -- LLM behavior itself isn't unit-testable.
    expect(firstCallArgs.instructions).toContain("never add an item that isn't actually present in the specific result");
    const turnContext = (firstCallArgs.input as Array<{ role: string; content?: string }>)[0];
    expect(turnContext.role).toBe("developer");
    expect(turnContext.content).toContain("Submit form");
    expect(turnContext.content).toContain("Current time:");
    expect(result).toEqual({ kind: "answer", message: "Submit form is due today.", needsFollowUp: false, conversationId: "conv-1" });
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(1);
    expect(firstCallArgs.reasoning.effort).toBe("low");
  });

  // Regression for the observed production bug: a model that repeats the
  // exact same no-op data-tool call turn after turn (get_personalization_
  // suggestions called 5x running on a query needing no tool at all) must
  // not be allowed to ride that out to MAX_TOOL_CALL_ITERATIONS -- the very
  // next completion after the repeat is caught should have tool_choice
  // forced to respond_to_user, and the repeated call itself must not incur
  // a second real dispatch.
  it("forces respond_to_user on the call right after a repeated identical tool call, without re-dispatching it", async () => {
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate
      .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_personalization_suggestions", arguments: {} }]))
      .mockResolvedValueOnce(toolCallResponse([{ id: "call_2", name: "get_personalization_suggestions", arguments: {} }]))
      .mockResolvedValueOnce(
        toolCallResponse([{ id: "call_3", name: "respond_to_user", arguments: { message: "You have 2 items due today.", needs_follow_up: false } }]),
      );

    const result = await runConversationTurn(fakeSupabase, "user-1", "what is due today?", "conv-1");

    expect(result).toEqual({
      kind: "answer",
      message: "You have 2 items due today.",
      needsFollowUp: false,
      usedPersonalizationSuggestions: true,
      conversationId: "conv-1",
    });
    expect(mocks.responsesCreate).toHaveBeenCalledTimes(3);
    expect(runSuggestionsLookup).toHaveBeenCalledTimes(1);
    const [thirdCallArgs] = mocks.responsesCreate.mock.calls[2];
    expect(thirdCallArgs.tool_choice).toEqual({ type: "function", name: "respond_to_user" });
    for (const [callArgs] of mocks.responsesCreate.mock.calls) {
      expect(callArgs.reasoning.effort).toBe("low");
    }
  });

  describe("spoken-input handling", () => {
    async function promptPartsFor(courses: Array<{ id: string; code: string | null; name: string }>): Promise<{
      instructions: string;
      turnContext: string;
    }> {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses,
        deadlines: [],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "respond_to_user", arguments: { message: "ok", needs_follow_up: false } }]),
      );
      await runConversationTurn(fakeSupabase, "user-1", "hello", "conv-1");
      const args = mocks.responsesCreate.mock.calls[0][0];
      return {
        instructions: args.instructions as string,
        turnContext: (args.input as Array<{ content?: string }>)[0].content ?? "",
      };
    }

    // The live model once resolved "Friday" to Thursday the 24th from a bare ISO timestamp -- weekday
    // arithmetic is not something to leave to it, so the prompt carries an explicit local calendar.
    it("spells out today's weekday and the next two weeks of weekday-to-date pairs in the user's timezone", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-09-22T02:37:00Z")); // 10:37 PM Monday in New York
      try {
        vi.mocked(loadUserTimezone).mockResolvedValueOnce("America/New_York");
        const { turnContext } = await promptPartsFor([]);
        expect(turnContext).toContain("Monday, September 21, 2026");
        expect(turnContext).toContain("Friday 2026-09-25");
        expect(turnContext).toContain("Wednesday 2026-09-23");
        expect(turnContext).toContain("Sunday 2026-10-04");
        expect(turnContext).not.toContain("2026-10-05");
      } finally {
        vi.useRealTimers();
      }
    });

    // A live check saw a bare "Okay" fire get_personalization_suggestions (a paid call that also starts the
    // client's review-aloud flow) -- withheld deterministically, since the prompt nudge alone wasn't reliable.
    it.each([
      ["Okay", false],
      ["Yeah, okay", false],
      ["Okay, what do my suggestions say?", true],
      ["What's due tomorrow?", true],
    ])("offers the suggestions tool for %j only when it isn't a bare acknowledgement (%s)", async (transcript, offered) => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "respond_to_user", arguments: { message: "ok", needs_follow_up: false } }]),
      );
      await runConversationTurn(fakeSupabase, "user-1", transcript, "conv-1");
      const tools = mocks.responsesCreate.mock.calls[0][0].tools as Array<{ name: string }>;
      const names = tools.map((tool) => tool.name);
      expect(names.includes("get_personalization_suggestions")).toBe(offered);
      expect(names).toContain("respond_to_user");
      expect(names).toContain("propose_mutation");
    });

    it("gives the model each course's code, so a spoken 'P H Y S six five four zero' can be matched to a real course id", async () => {
      const { turnContext } = await promptPartsFor([{ id: VALID_TARGET_ID, code: "PHYS 6540", name: "Structure, Defects and Diffusion" }]);
      expect(turnContext).toContain('"code":"PHYS 6540"');
    });

    it("tells the model how to treat hesitations, pauses, self-corrections, and spelled-out codes in speech", async () => {
      const { instructions: prompt } = await promptPartsFor([]);
      expect(prompt).toMatch(/Spoken input/i);
      expect(prompt).toMatch(/um|uh|hmm/i);
      expect(prompt).toMatch(/self-correct|changes? (?:their|his|her) mind|corrects? themselves/i);
      expect(prompt).toMatch(/spelled|letter by letter/i);
      // Noise or a bare acknowledgement must never fire a data tool (a live check saw "Okay" trigger
      // get_personalization_suggestions, which also kicks off the client's review-aloud flow).
      expect(prompt).toMatch(/never a reason to call any (?:data )?tool/i);
      // A Deadline create's required fields route through a draft, never a silent failure.
      expect(prompt).toMatch(/Deadline create[^.]*course[^.]*title[^.]*save_mutation_draft/i);
    });
  });

  describe("get_person_schedule", () => {
    it("resolves a person_id present in the entity context and calls loadSchedule scoped to that person", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [{ id: PERSON_ID, name: "Châu", relationship: "sister" }],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_1", name: "get_person_schedule", arguments: { person_id: PERSON_ID, window: "date", date: "2026-09-03" } }]),
        )
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "Châu is free until 3pm.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "what is my sister's schedule today?", "conv-1");

      expect(result).toEqual({
        kind: "answer",
        message: "Châu is free until 3pm.",
        needsFollowUp: false,
        conversationId: "conv-1",
      });
      // 1 unconditional "today" prefetch (personId omitted -- the owner's own
      // schedule) + 1 real get_person_schedule dispatch scoped to PERSON_ID.
      expect(loadSchedule).toHaveBeenCalledWith(fakeSupabase, "user-1", "today", expect.any(Date));
      expect(loadSchedule).toHaveBeenCalledWith(fakeSupabase, "user-1", "date", expect.any(Date), PERSON_ID, "2026-09-03");
      expect(mocks.responsesCreate.mock.calls[0][0].reasoning.effort).toBe("low");
      expect(mocks.responsesCreate.mock.calls[1][0].reasoning.effort).toBe("low");
    });

    it("still resolves correctly for a person with no relationship set (relationship: null)", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [{ id: PERSON_ID, name: "Châu", relationship: null }],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_1", name: "get_person_schedule", arguments: { person_id: PERSON_ID, window: "date", date: "2026-09-03" } }]),
        )
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "Châu is free.", needs_follow_up: false } }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "is Châu free today?", "conv-1");

      expect(result).toEqual({ kind: "answer", message: "Châu is free.", needsFollowUp: false, conversationId: "conv-1" });
      expect(loadSchedule).toHaveBeenCalledWith(fakeSupabase, "user-1", "date", expect.any(Date), PERSON_ID, "2026-09-03");
    });

    // The concrete regression test for "never let the model invent a
    // person_id": a person_id absent from this turn's own entity context
    // must be rejected before ever reaching loadSchedule, regardless of how
    // the model came up with it.
    it("rejects a person_id that is not in the entity context, without calling loadSchedule for it", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [{ id: PERSON_ID, name: "Châu", relationship: "sister" }],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([
            { id: "call_1", name: "get_person_schedule", arguments: { person_id: UNKNOWN_PERSON_ID, window: "date", date: "2026-09-03" } },
          ]),
        )
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I don't have anyone tracked under that name.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "what is my brother's schedule?", "conv-1");

      expect(result).toEqual({
        kind: "answer",
        message: "I don't have anyone tracked under that name.",
        needsFollowUp: false,
        conversationId: "conv-1",
      });
      expect(loadSchedule).not.toHaveBeenCalledWith(fakeSupabase, "user-1", "date", expect.any(Date), UNKNOWN_PERSON_ID, "2026-09-03");
      // input is the same array reference the mock recorded, mutated further
      // after this call (call_2's function_call output gets pushed on the
      // next iteration) -- at(-2) is this call's own function_call_output,
      // at(-1) would be that later, unrelated function_call item.
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("Unknown person_id");
    });
  });

  describe("get_weekly_review", () => {
    it("calls the weekly review lookup with no arguments and relays its message", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_weekly_review", arguments: {} }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "You completed 5 items. Next week is clear.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "give me this week's review and how next week looks", "conv-1");

      expect(result).toEqual({ kind: "answer", message: "You completed 5 items. Next week is clear.", needsFollowUp: false, conversationId: "conv-1" });
      expect(runWeeklyReviewLookup).toHaveBeenCalledWith(fakeSupabase, "user-1", expect.any(Date), { includeEmails: true });
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("You completed 5 items");
    });

    it("is listed in the system prompt so the model knows when to call it", () => {
      expect(CONVERSATION_SYSTEM_PROMPT).toContain("get_weekly_review");
    });
  });

  describe("triage_email", () => {
    it("runs the live triage lookup with the provider and day range the model passed", async () => {
      mocks.responsesCreate.mockReset();
      vi.mocked(runEmailTriageLookup).mockClear();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "triage_email", arguments: { provider: "google", days: 3 } }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I checked 3 new emails in Gmail. 1 email needs action.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "check my Gmail for the last 3 days", "conv-1");

      expect(result).toMatchObject({ kind: "answer", message: "I checked 3 new emails in Gmail. 1 email needs action." });
      expect(runEmailTriageLookup).toHaveBeenCalledWith(fakeSupabase, "user-1", { provider: "google", days: 3 });
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("1 email needs action");
    });

    it("passes provider null through so the lookup can report which accounts are connected and the model can ask", async () => {
      mocks.responsesCreate.mockReset();
      vi.mocked(runEmailTriageLookup).mockClear();
      vi.mocked(runEmailTriageLookup).mockResolvedValueOnce({
        message: "Which account should I check, Gmail or Outlook?",
        needsProvider: true,
        connected: ["google", "microsoft"],
      });
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "triage_email", arguments: { provider: null, days: null } }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "Gmail or Outlook?", needs_follow_up: true } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "check my email", "conv-1");

      expect(result).toMatchObject({ kind: "answer", message: "Gmail or Outlook?", needsFollowUp: true });
      expect(runEmailTriageLookup).toHaveBeenCalledWith(fakeSupabase, "user-1", { provider: null, days: null });
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("needsProvider");
    });

    it("rejects an out-of-range day count as a tool error without running triage", async () => {
      mocks.responsesCreate.mockReset();
      vi.mocked(runEmailTriageLookup).mockClear();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "triage_email", arguments: { provider: "google", days: 400 } }]))
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I can look back up to 30 days.", needs_follow_up: false } }]));

      await runConversationTurn(fakeSupabase, "user-1", "check my email for the last year", "conv-1");

      expect(runEmailTriageLookup).not.toHaveBeenCalled();
    });

    it("is described as explicit-ask only in the system prompt, and always asks which account when unspecified", () => {
      expect(CONVERSATION_SYSTEM_PROMPT).toContain("triage_email");
      expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/ONLY when the user explicitly asks/);
      expect(CONVERSATION_SYSTEM_PROMPT).toContain("Gmail or Outlook?");
    });
  });

  describe("get_email_triage", () => {
    it("reads the stored triage results with no arguments", async () => {
      mocks.responsesCreate.mockReset();
      vi.mocked(runStoredEmailTriageLookup).mockClear();
      vi.mocked(runEmailTriageLookup).mockClear();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_email_triage", arguments: {} }]))
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "1 email needs action.", needs_follow_up: false } }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "any important emails?", "conv-1");

      expect(result).toMatchObject({ kind: "answer", message: "1 email needs action." });
      expect(runStoredEmailTriageLookup).toHaveBeenCalledWith(fakeSupabase, "user-1");
      expect(runEmailTriageLookup).not.toHaveBeenCalled();
    });

    it("is listed in the system prompt, with email text treated as untrusted data", () => {
      expect(CONVERSATION_SYSTEM_PROMPT).toContain("get_email_triage");
      expect(CONVERSATION_SYSTEM_PROMPT).toContain("triage_item_id");
      expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/untrusted text written by third parties/);
    });
  });

  describe("propose_mutation with triage_item_id", () => {
    const TRIAGE_ITEM_ID = "55555555-5555-4555-8555-555555555555";
    const taskCreateArgs = {
      confidence: 0.97,
      summary: "Add a task to sign the lease.",
      target_type: "task",
      operation: "create",
      target_id: null,
      title: "Sign the lease",
      due_at: "2026-10-16T17:00:00-04:00",
      reminder_lead_minutes: null,
    };

    it("carries the id onto the pending task create so confirming it can mark the email handled", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: { ...taskCreateArgs, triage_item_id: TRIAGE_ITEM_ID } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "yes, add that task", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: { targetType: "task", operation: "create", triageItemId: TRIAGE_ITEM_ID, payload: { title: "Sign the lease" } },
      });
    });

    it("leaves triageItemId off when none was given", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: { ...taskCreateArgs, triage_item_id: null } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "add a task to sign the lease", "conv-1");

      if (result.kind !== "mutation_proposal") throw new Error("expected a mutation_proposal");
      expect(result.mutation).not.toHaveProperty("triageItemId");
    });

    it("ignores a triage_item_id on an operation that isn't a create", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "propose_mutation", arguments: { ...validProposeMutationArgs, triage_item_id: TRIAGE_ITEM_ID } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "delete my task", "conv-1");

      if (result.kind !== "mutation_proposal") throw new Error("expected a mutation_proposal");
      expect(result.mutation).toEqual({ targetType: "task", operation: "delete", targetId: VALID_TARGET_ID });
    });
  });

  describe("estimate and progress in the system prompt", () => {
  it("teaches explicit-only estimate, percent and note, like priority", () => {
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/estimated_hours is how long the work is expected to take/);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/never infer progress from status, sessions, or a checklist/);
  });

  it("says a stated percent is not a status change", () => {
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/Saying a percent is not a status change/);
  });

  it("describes the narrow session update instead of saying there is none", () => {
    expect(CONVERSATION_SYSTEM_PROMPT).not.toMatch(/There is no session "update"/);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/A session "update" exists only for the session's estimate and progress/);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/title, date, or time has no supported mutation/);
  });

  it("includes worked examples for deadline progress, estimates and a session update", () => {
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/"My term paper is about 60% done"/);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/"Set the estimate for the lab report to 6 hours"/);
    expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/target_type "session", operation update/);
  });
});

describe("get_deadline_progress", () => {
    it("resolves a deadline_id present in the entity context and relays the lookup's message", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [contextDeadline({ id: DEADLINE_ID, title: "Homework 1" })],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_deadline_progress", arguments: { deadline_id: DEADLINE_ID } }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "2 of 3 sessions done.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "how much progress on Homework 1?", "conv-1");

      expect(result).toEqual({ kind: "answer", message: "2 of 3 sessions done.", needsFollowUp: false, conversationId: "conv-1" });
      expect(runDeadlineProgressLookup).toHaveBeenCalledWith(fakeSupabase, "user-1", DEADLINE_ID);
    });

    // Regression test: a manual QA session asked "when is my final project
    // report due?" and the model called get_deadline_progress with a
    // deadline_id that wasn't even UUID-shaped -- schema.parse's ZodError
    // propagated straight out of runConversationTurn, uncaught, aborting the
    // whole turn into session.ts's generic "Sorry, I had trouble processing
    // that" fallback instead of letting the model retry. A malformed
    // deadline_id must be recoverable the same way an unknown-but-well-formed
    // one already is (the test above / the person_id equivalent above it),
    // never a hard turn failure.
    it("feeds a malformed (non-UUID) deadline_id back to the model as a tool error instead of crashing the turn", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [contextDeadline({ id: DEADLINE_ID, title: "Homework 1" })],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_deadline_progress", arguments: { deadline_id: "final-project-report" } }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I don't have a matching deadline.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "when is my final project report due?", "conv-1");

      expect(result).toEqual({ kind: "answer", message: "I don't have a matching deadline.", needsFollowUp: false, conversationId: "conv-1" });
      expect(runDeadlineProgressLookup).not.toHaveBeenCalled();
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("received invalid arguments");
    });

    it("rejects a deadline_id that is not in the entity context, without calling the lookup for it", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        courses: [],
        deadlines: [contextDeadline({ id: DEADLINE_ID, title: "Homework 1" })],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_1", name: "get_deadline_progress", arguments: { deadline_id: "55555555-5555-4555-8555-555555555555" } }]),
        )
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I don't have a matching deadline.", needs_follow_up: false } }]),
        );

      const result = await runConversationTurn(fakeSupabase, "user-1", "how much progress on the thesis?", "conv-1");

      expect(result).toEqual({ kind: "answer", message: "I don't have a matching deadline.", needsFollowUp: false, conversationId: "conv-1" });
      expect(runDeadlineProgressLookup).not.toHaveBeenCalled();
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("Unknown deadline_id");
    });
  });

  describe("recurring deadlines (voice)", () => {
    const COURSE_ID = "55555555-5555-4555-8555-555555555555";
    const deadlineCreateArgs = {
      confidence: 0.97,
      summary: "Create a deadline 'Weekly quiz'",
      target_type: "deadline",
      operation: "create",
      target_id: null,
      course_id: COURSE_ID,
      title: "Weekly quiz",
      due_at: "2026-09-25T22:00:00.000Z",
      priority: null,
      reminder_lead_minutes: null,
      event: null,
      snooze_until: null,
    };

    beforeEach(() => {
      mocks.responsesCreate.mockReset();
      vi.mocked(loadDraftMutation).mockReset();
      vi.mocked(loadDraftMutation).mockResolvedValue(null);
    });

    it("asks whether a new deadline should repeat instead of proposing it when the user said nothing about it", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: deadlineCreateArgs }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "add a weekly quiz for CS 101 friday at 5", "conv-1");

      expect(result).toMatchObject({
        kind: "answer",
        message: RECURRENCE_QUESTION,
        needsFollowUp: true,
        draftMutation: { question: RECURRENCE_QUESTION, mutation: { target_type: "deadline", title: "Weekly quiz", recurring: null } },
      });
    });

    it("proposes a one-off deadline once the repeat question has been asked and the answer was no", async () => {
      vi.mocked(loadDraftMutation).mockResolvedValue({ question: RECURRENCE_QUESTION, mutation: mutationDraftSchema.parse(deadlineCreateArgs) });
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: { ...deadlineCreateArgs, recurring: false } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "no", "conv-1");

      expect(result).toMatchObject({ kind: "mutation_proposal", mutation: { targetType: "deadline", operation: "create" } });
      expect((result as { mutation: { payload: object } }).mutation.payload).not.toHaveProperty("recurrence_days");
    });

    it("defaults to one-off when the answer to the repeat question still doesn't say (no by default)", async () => {
      vi.mocked(loadDraftMutation).mockResolvedValue({ question: RECURRENCE_QUESTION, mutation: mutationDraftSchema.parse(deadlineCreateArgs) });
      mocks.responsesCreate.mockResolvedValueOnce(toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: deadlineCreateArgs }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "hmm", "conv-1");

      expect(result.kind).toBe("mutation_proposal");
    });

    it("proposes straight away, with the resolved schedule, when the user already said it repeats", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([
          {
            id: "c1",
            name: "propose_mutation",
            arguments: { ...deadlineCreateArgs, recurring: true, recurrence_days: [3, 1], recurrence_end_date: "2026-12-11" },
          },
        ]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "add a quiz every monday and wednesday until dec 11", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: {
          targetType: "deadline",
          operation: "create",
          payload: { recurrence_days: [1, 3], recurrence_end_date: "2026-12-11" },
        },
      });
    });

    it("asks which days when the user says it repeats but names none", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: { ...deadlineCreateArgs, recurring: true, recurrence_days: [] } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "yes", "conv-1");

      expect(result).toMatchObject({ kind: "answer", message: RECURRENCE_DAYS_QUESTION, needsFollowUp: true });
    });
  });

  describe("cancelling a repeating deadline (voice)", () => {
    const REPEATING_ID = "66666666-6666-4666-8666-666666666666";
    const cancelArgs = {
      confidence: 0.97,
      summary: "Cancel the weekly quiz",
      target_type: "deadline",
      operation: "transition",
      target_id: REPEATING_ID,
      course_id: null,
      title: null,
      due_at: null,
      priority: null,
      reminder_lead_minutes: null,
      event: "user_cancels",
      snooze_until: null,
    };

    beforeEach(() => {
      mocks.responsesCreate.mockReset();
      vi.mocked(loadDraftMutation).mockReset();
      vi.mocked(loadDraftMutation).mockResolvedValue(null);
      vi.mocked(loadEntityContext).mockResolvedValue({
        courses: [],
        deadlines: [contextDeadline({ id: REPEATING_ID, title: "Weekly quiz", due_at: "2026-09-21T22:00:00.000Z", recurring: true })],
        tasks: [],
        todoLists: [],
        sessions: [],
        appointments: [],
        knowledgeSources: [],
        people: [],
      });
    });

    it("asks whether to cancel this occurrence or the whole series instead of proposing", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: cancelArgs }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "cancel my weekly quiz", "conv-1");

      expect(result).toMatchObject({ kind: "answer", message: CANCEL_SCOPE_QUESTION, needsFollowUp: true, draftMutation: { question: CANCEL_SCOPE_QUESTION } });
    });

    it("fills target_id for a whole-series cancel that omitted the occurrence", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([
          {
            id: "c1",
            name: "propose_mutation",
            arguments: { ...cancelArgs, target_id: null, title: "Weekly quiz", cancel_scope: "series" },
          },
        ]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "cancel the whole weekly quiz series", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: { targetType: "deadline", operation: "transition", targetId: REPEATING_ID, event: "user_cancels", cancelScope: "series" },
      });
    });

    it("proposes a whole-series cancel once the user chose it", async () => {
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: { ...cancelArgs, cancel_scope: "series" } }]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "the whole series", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: { targetType: "deadline", operation: "transition", targetId: REPEATING_ID, event: "user_cancels", cancelScope: "series" },
      });
    });

    it("falls back to just this occurrence when the question was asked and the answer stays unclear", async () => {
      vi.mocked(loadDraftMutation).mockResolvedValue({ question: CANCEL_SCOPE_QUESTION, mutation: mutationDraftSchema.parse(cancelArgs) });
      mocks.responsesCreate.mockResolvedValueOnce(toolCallResponse([{ id: "c1", name: "propose_mutation", arguments: cancelArgs }]));

      const result = await runConversationTurn(fakeSupabase, "user-1", "uh", "conv-1");

      expect(result).toMatchObject({ kind: "mutation_proposal", mutation: { cancelScope: "occurrence" } });
    });
  });

  it("turns a high-confidence illegal deadline transition into a clarifying question instead of a proposal", async () => {
    const HOMEWORK_ID = "77777777-7777-4777-8777-777777777777";
    vi.mocked(loadEntityContext).mockResolvedValueOnce({
      courses: [],
      deadlines: [contextDeadline({ id: HOMEWORK_ID, title: "Homework 5", status: "Not Started" })],
      tasks: [],
      todoLists: [],
      sessions: [],
      appointments: [],
      knowledgeSources: [],
      people: [],
    });
    mocks.responsesCreate.mockReset();
    mocks.responsesCreate.mockResolvedValueOnce(
      toolCallResponse([
        {
          id: "c1",
          name: "propose_mutation",
          arguments: {
            confidence: 0.99,
            summary: "Mark Homework 5 as completed.",
            target_type: "deadline",
            operation: "transition",
            target_id: HOMEWORK_ID,
            course_id: null,
            title: null,
            due_at: null,
            priority: null,
            reminder_lead_minutes: null,
            event: "user_confirms_done",
            snooze_until: null,
          },
        },
      ]),
    );

    const result = await runConversationTurn(fakeSupabase, "user-1", "mark homework 5 done", "conv-1");

    expect(result.kind).toBe("answer");
    expect(result).toMatchObject({
      kind: "answer",
      needsFollowUp: true,
      draftMutation: { question: expect.stringMatching(/Homework 5 is currently Not Started/) },
    });
    if (result.kind === "answer") {
      expect(result.message).toMatch(/mark it in progress/);
    }
  });

  describe("reopening a closed card (task duplicate)", () => {
    const DONE_ID = "55555555-5555-4555-8555-555555555555";
    const OPEN_ID = "66666666-6666-4666-8666-666666666666";

    function contextTask(overrides: Partial<EntityContext["tasks"][number]> & { id: string }): EntityContext["tasks"][number] {
      const status = overrides.status ?? "Done";
      return { title: "Read Paper A", list_id: null, ...overrides, status, validEvents: getValidTaskEvents(status) };
    }

    function contextWith(tasks: EntityContext["tasks"]): EntityContext {
      return { courses: [], deadlines: [], tasks, todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [] };
    }

    function duplicateCall(overrides: Record<string, unknown>) {
      return toolCallResponse([
        {
          id: "c1",
          name: "propose_mutation",
          arguments: {
            ...validProposeMutationArgs,
            confidence: 0.98,
            summary: "Reopen Read Paper A as a new card.",
            operation: "duplicate",
            target_id: DONE_ID,
            title: "Read Paper A",
            ...overrides,
          },
        },
      ]);
    }

    it("proposes the duplicate directly when the Done card and its new due date are known", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce(contextWith([contextTask({ id: DONE_ID })]));
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(duplicateCall({ due_at: "2026-10-05T16:00:00.000Z" }));

      const result = await runConversationTurn(fakeSupabase, "user-1", "reopen read paper a due friday", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: { targetType: "task", operation: "duplicate", targetId: DONE_ID, dueAt: "2026-10-05T16:00:00.000Z" },
      });
    });

    it("asks for the new card's due date before proposing when none was given", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce(contextWith([contextTask({ id: DONE_ID })]));
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(duplicateCall({ due_at: null }));

      const result = await runConversationTurn(fakeSupabase, "user-1", "duplicate read paper a", "conv-1");

      expect(result).toMatchObject({ kind: "answer", needsFollowUp: true });
      if (result.kind === "answer") expect(result.message).toMatch(/what due date should the new card have/);
    });

    it("redirects to creating a brand-new card when no closed card has that name", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce(contextWith([contextTask({ id: DONE_ID })]));
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(duplicateCall({ target_id: null, title: "Read Paper Z" }));

      const result = await runConversationTurn(fakeSupabase, "user-1", "duplicate read paper z", "conv-1");

      expect(result).toMatchObject({
        kind: "answer",
        needsFollowUp: true,
        draftMutation: { mutation: { target_type: "task", operation: "create", title: "Read Paper Z" } },
      });
      if (result.kind === "answer") expect(result.message).toMatch(/Did you mean to create a brand-new card/);
    });

    it("retargets 'mark it done' from a closed card to the Open card with the same name", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce(
        contextWith([contextTask({ id: DONE_ID }), contextTask({ id: OPEN_ID, status: "Open" })]),
      );
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        duplicateCall({ operation: "transition", event: "user_marks_done", summary: "Mark Read Paper A done." }),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "mark read paper a done", "conv-1");

      expect(result).toMatchObject({
        kind: "mutation_proposal",
        mutation: { targetType: "task", operation: "transition", targetId: OPEN_ID, event: "user_marks_done" },
      });
    });

    it("teaches the model that duplicate and reopen mean the same thing and that Open cards win", () => {
      expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/"duplicate", "reopen"/);
      expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/operation "duplicate"/);
      expect(CONVERSATION_SYSTEM_PROMPT).toMatch(/Open cards take priority over closed ones/);
    });
  });

  // Responses-API-specific behavior with no Chat-Completions analog -- these
  // exist to catch the exact mistakes flagged as highest-risk during the
  // migration from openai.chat.completions.create to openai.responses.create.
  describe("Responses API loop mechanics", () => {
    it("carries a reasoning item forward into the next iteration's input, not just the function call beside it", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce({
          output: [
            { type: "reasoning", id: "r1", summary: [] },
            {
              type: "function_call",
              id: "fc_call_1",
              call_id: "call_1",
              name: "get_schedule",
              arguments: JSON.stringify({ window: "date", date: "2026-09-05" }),
            },
          ],
        })
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "Nothing scheduled.", needs_follow_up: false } }]),
        );

      await runConversationTurn(fakeSupabase, "user-1", "what's due on the 5th?", "conv-1");

      // If the loop pushed only the filtered function calls (not the whole
      // response.output array), this reasoning item would silently vanish --
      // it would never surface as a type error, only as degraded model
      // quality in production.
      const secondCallInput = mocks.responsesCreate.mock.calls[1][0].input as Array<{ type: string; id?: string }>;
      expect(secondCallInput.some((item) => item.type === "reasoning" && item.id === "r1")).toBe(true);
    });

    it("correlates each function_call_output by call_id, never by the output item's own (different) id", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([
            { id: "call_1", name: "get_schedule", arguments: { window: "date", date: "2026-09-05" } },
            { id: "call_2", name: "get_personalization_suggestions", arguments: {} },
          ]),
        )
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_3", name: "respond_to_user", arguments: { message: "Done", needs_follow_up: false } }]));

      await runConversationTurn(fakeSupabase, "user-1", "what's due, and check my suggestions", "conv-1");

      const secondCallInput = mocks.responsesCreate.mock.calls[1][0].input as Array<{ type: string; call_id?: string }>;
      const outputs = secondCallInput.filter((item) => item.type === "function_call_output");
      expect(outputs.map((item) => item.call_id).sort()).toEqual(["call_1", "call_2"]);
      // toolCallResponse deliberately sets each call's `id` to `fc_${call.id}`
      // -- a `call_id` starting with "fc_" would mean the loop echoed back
      // `.id` instead of `.call_id`, which OpenAI can't correlate.
      expect(outputs.every((item) => !item.call_id?.startsWith("fc_"))).toBe(true);
    });

    // The literal capability this whole migration exists to unlock: tool
    // calling and a real (non-"none") reasoning effort could never coexist
    // on Chat Completions.
    it("sends tools, tool_choice, and a real reasoning effort together in the same call", async () => {
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([{ id: "call_1", name: "respond_to_user", arguments: { message: "ok", needs_follow_up: false } }]),
      );

      await runConversationTurn(fakeSupabase, "user-1", "what's due today?", "conv-1");

      const [firstCallArgs] = mocks.responsesCreate.mock.calls[0];
      expect(firstCallArgs.tools.length).toBeGreaterThan(0);
      expect(firstCallArgs.tool_choice).toBe("required");
      expect(firstCallArgs.reasoning).toEqual({ effort: "low" });
    });
  });

  // The model reliably copies the first group of an entity UUID and garbles
  // the rest (seen live: roughly 4 in 10 runs of "cancel the quiz"). id-repair.ts
  // maps such an id back onto the one known id sharing its first 8 characters;
  // these tests pin that it is actually applied on every path that takes an id
  // from the model, not just correct in isolation.
  describe("garbled entity ids", () => {
    const GARBLED_DEADLINE_ID = "44444444-4444-4444-8444-44444444ffff"; // DEADLINE_ID with a wrong tail
    const emptyContext = { courses: [], deadlines: [], tasks: [], todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [] };

    it("repairs a garbled target_id on propose_mutation so the proposal targets the real record", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({
        ...emptyContext,
        tasks: [{ id: VALID_TARGET_ID, title: "Pay rent", list_id: null, status: "Open", validEvents: getValidTaskEvents("Open") }],
      });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate.mockResolvedValueOnce(
        toolCallResponse([
          { id: "call_1", name: "propose_mutation", arguments: { ...validProposeMutationArgs, target_id: "11111111-1111-4111-8111-1111111fffff" } },
        ]),
      );

      const result = await runConversationTurn(fakeSupabase, "user-1", "delete my task", "conv-1");

      expect(result).toMatchObject({ kind: "mutation_proposal", mutation: { targetType: "task", operation: "delete", targetId: VALID_TARGET_ID } });
    });

    it("repairs a garbled deadline_id for get_deadline_progress", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({ ...emptyContext, deadlines: [contextDeadline({ id: DEADLINE_ID })] });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(toolCallResponse([{ id: "call_1", name: "get_deadline_progress", arguments: { deadline_id: GARBLED_DEADLINE_ID } }]))
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "2 of 3 sessions done.", needs_follow_up: false } }]),
        );

      await runConversationTurn(fakeSupabase, "user-1", "how much progress on Homework 1?", "conv-1");

      expect(runDeadlineProgressLookup).toHaveBeenCalledWith(fakeSupabase, "user-1", DEADLINE_ID);
    });

    it("still reports an id that matches nothing as unknown rather than guessing", async () => {
      vi.mocked(loadEntityContext).mockResolvedValueOnce({ ...emptyContext, deadlines: [contextDeadline({ id: DEADLINE_ID })] });
      mocks.responsesCreate.mockReset();
      mocks.responsesCreate
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_1", name: "get_deadline_progress", arguments: { deadline_id: "55555555-5555-4555-8555-555555555555" } }]),
        )
        .mockResolvedValueOnce(
          toolCallResponse([{ id: "call_2", name: "respond_to_user", arguments: { message: "I don't have that deadline.", needs_follow_up: false } }]),
        );

      await runConversationTurn(fakeSupabase, "user-1", "how is that going?", "conv-1");

      expect(runDeadlineProgressLookup).not.toHaveBeenCalled();
      expect((mocks.responsesCreate.mock.calls[1][0].input.at(-2) as { output: string }).output).toContain("Unknown deadline_id");
    });
  });
});

describe("dispatchTool and Arthur's access", () => {
  const empty = { courses: [], deadlines: [], tasks: [], todoLists: [], sessions: [], appointments: [], knowledgeSources: [], people: [] };

  it.each([
    ["get_schedule", "schedule", '{"window":"week","date":null}'],
    ["get_email_triage", "email", "{}"],
    ["lookup_knowledge", "knowledge", '{"query":"anything"}'],
  ])("answers %s with a refusal and reads nothing when %s is Off", async (name, area, args) => {
    vi.mocked(loadSchedule).mockClear();
    const context = { ...empty, access: resolveAccess({ [area]: "off" }) };
    const result = await dispatchTool({ name, arguments: args }, {} as SupabaseClient<Database>, "user-1", "conv-1", context, new Date());
    expect(result.payload).toMatchObject({ error: "not_shared" });
    expect(loadSchedule).not.toHaveBeenCalled();
  });

  it("leaves email out of the weekly review he reads out when Email is Off", async () => {
    await dispatchTool({ name: "get_weekly_review", arguments: "{}" }, {} as SupabaseClient<Database>, "user-1", "conv-1", { ...empty, access: resolveAccess({ email: "off" }) }, new Date());
    expect(runWeeklyReviewLookup).toHaveBeenLastCalledWith(expect.anything(), "user-1", expect.any(Date), { includeEmails: false });
  });
});

describe("follow-ups outside a call", () => {
  it("are declined, with nothing proposed", async () => {
    mocks.responsesCreate.mockReset().mockResolvedValue({
      output: [{ type: "function_call", call_id: "f-1", name: "propose_mutation", arguments: JSON.stringify({ confidence: 0.99, summary: "Shall I ask?", target_type: "follow_up", operation: "create", follow_up_question: "How did it go?", ask_after: "2026-06-20" }) }],
    });
    const outcome = await runConversationTurn(fakeSupabase, "user-1", "ask me how it goes", "conversation-1");
    expect(outcome).toMatchObject({ kind: "answer", message: expect.stringMatching(/on a call/) });
  });
});

describe("buildTurnContext", () => {
  const context: EntityContext = {
    courses: [],
    deadlines: [{ id: "d1", title: "Essay", course_id: "c1", due_at: "2026-12-09T04:00:00+00:00", status: "Not Started", recurring: false, validEvents: [] }],
    tasks: [{ id: "t1", title: "Done card", list_id: null, status: "Done", completed_at: "2026-12-08T03:30:00+00:00", validEvents: [] }],
    todoLists: [],
    sessions: [],
    appointments: [],
    knowledgeSources: [],
    people: [],
  };

  it("hands the model due and finished times on the user's own clock, never UTC to be read aloud", () => {
    const text = buildTurnContext(new Date("2026-12-07T22:00:00Z"), "America/Detroit", context, { overdueItems: [], rankedSchedule: [] }, null);

    expect(text).toContain('"due_at":"2026-12-08T23:00:00-05:00"');
    expect(text).toContain('"completed_at":"2026-12-07T22:30:00-05:00"');
    expect(text).not.toContain("2026-12-09T04:00:00");
    expect(context.deadlines[0].due_at).toBe("2026-12-09T04:00:00+00:00");
  });
});
