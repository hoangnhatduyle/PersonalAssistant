import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  adminClient,
  createAuthenticatedUser,
  createCourse,
  createDeadline,
  createReminder,
  type TestUser,
} from "../../../../supabase/tests/helpers";
import {
  armVoiceConfirmation,
  confirmVoiceSession,
  declineVoiceSession,
  expireVoiceSession,
  intakeVoiceTurn,
  VoiceSessionExpiredError,
  VoiceSessionInvalidStateError,
  VoiceSessionNotFoundError,
} from "../session";
import type { PendingMutation } from "../mutations";
import type { ConversationAnswer, QueuedMutationStep } from "../conversation-core";
import { CONFIRMATION_PRE_ARM_GRACE_SECONDS, CONFIRMATION_WINDOW_SECONDS } from "../transitions";
import { endConversation, loadConversationHistory, loadQueuedSteps, resolveActiveConversation } from "../conversation-memory";

// Echoes back whatever conversationId it was called with (the real one
// resolveActiveConversation resolved against the test DB, since that
// function isn't itself an injectable VoiceTurnDeps) unless overridden —
// voice_sessions.conversation_id has a real FK to voice_conversations, so a
// fabricated id would fail the persistence step these tests exercise.
function fakeConversationTurn(overrides: Partial<ConversationAnswer> = {}) {
  return vi.fn().mockImplementation(async (_supabase: unknown, _userId: string, _transcript: string, conversationId: string) => ({
    kind: "answer" as const,
    message: "ok",
    conversationId,
    ...overrides,
  }));
}

function fakeMutationProposal(overrides: {
  confidence: number;
  mutation: PendingMutation;
  summary?: string;
  queuedSteps?: QueuedMutationStep[];
}) {
  return vi.fn().mockImplementation(async (_supabase: unknown, _userId: string, _transcript: string, conversationId: string) => ({
    kind: "mutation_proposal" as const,
    summary: "ok",
    conversationId,
    queuedSteps: [],
    ...overrides,
  }));
}

describe("intakeVoiceTurn / confirmVoiceSession / declineVoiceSession", () => {
  const admin = adminClient();
  let userId: string;
  let user: TestUser;

  beforeAll(async () => {
    user = await createAuthenticatedUser();
    userId = user.userId;
  });

  async function sessionRow(id: string) {
    const { data } = await admin.from("voice_sessions").select("*").eq("id", id).single();
    return data!;
  }

  // AC-1
  it("AC-1: a high-confidence read-only query executes immediately without confirmation", async () => {
    const transcribe = vi.fn();
    const runConversationTurn = fakeConversationTurn({ message: "Here's what's coming up." });

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "what's due soon" }, { transcribe, runConversationTurn });

    expect(result.state).toBe("Responding");
    expect(result.executed).toBe(true);
    expect(result.message).toBe("Here's what's coming up.");
    expect(transcribe).not.toHaveBeenCalled();
    expect(runConversationTurn).toHaveBeenCalledWith(user.client, userId, "what's due soon", expect.any(String), undefined);

    const row = await sessionRow(result.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.pending_mutation).toBeNull();
    expect(row.ended_at).not.toBeNull();
    // Diagnostics columns (0022_voice_session_diagnostics.sql) stay null
    // for a plain answer -- there's no numeric confidence to record the
    // way a mutation proposal has, and routing responsibility lives
    // entirely in conversation-core.ts's own tool-calling loop.
    expect(row.query_kind).toBeNull();
    expect(row.schedule_time_window).toBeNull();
    expect(row.resolved_intent).toBeNull();
    expect(row.confidence_score).toBeNull();
    // 2f: persisted so conversation history (loadConversationHistory) can
    // read this turn back on a later one.
    expect(row.conversation_id).not.toBeNull();
    expect(row.response_message).toBe("Here's what's coming up.");
  });

  // AC-2
  it("AC-2: a mutating intent persists pending_mutation, sets a pre-arm expires_at (window + speech grace), and enters AwaitingConfirmation", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Buy textbook" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task to buy textbook", mutation });
    const before = Date.now();

    const result = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "remind me to buy my textbook" },
      { transcribe: vi.fn(), runConversationTurn },
    );

    expect(result.state).toBe("AwaitingConfirmation");

    const row = await sessionRow(result.sessionId);
    expect(row.state).toBe("AwaitingConfirmation");
    expect(row.pending_mutation).toEqual(mutation);
    expect(row.expires_at).not.toBeNull();
    const deltaMs = new Date(row.expires_at as string).getTime() - before;
    const preArmMs = (CONFIRMATION_WINDOW_SECONDS + CONFIRMATION_PRE_ARM_GRACE_SECONDS) * 1_000;
    expect(deltaMs).toBeGreaterThan(preArmMs - 2_000);
    expect(deltaMs).toBeLessThanOrEqual(preArmMs + 5_000);
    // Production incident (2026-09-22): this was never set, so
    // confirm/decline/expire below had nothing to attach a response_message
    // to, and the whole turn (including any multi-step plan the summary
    // stated) silently vanished from loadConversationHistory forever, even
    // once the mutation was confirmed and executed.
    expect(row.conversation_id).not.toBeNull();
    // Still correctly excluded from history until this proposal actually
    // resolves (confirm/decline/expire) -- a mutation genuinely mid-flight
    // must not appear as if the assistant already said something final.
    expect(row.response_message).toBeNull();
  });

  // AC-3
  it("AC-3: a low-confidence intent asks for clarification instead of guessing, and modifies nothing", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Unclear" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.4, summary: "unclear", mutation });

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "uh do the thing" }, { transcribe: vi.fn(), runConversationTurn });

    expect(result.state).toBe("Responding");
    expect(result.message).toMatch(/rephrase/i);

    const row = await sessionRow(result.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.pending_mutation).toBeNull();
  });

  // Same class of gap as the confirmed-mutation regression above, but for a
  // clarification exchange instead: a low-confidence mutation proposal never
  // wrote conversation_id/response_message, so "could you rephrase that" was
  // just as invisible to loadConversationHistory as a confirmed turn used to
  // be -- the model had no memory it had just asked the user to clarify.
  it("a low-confidence mutation's clarification turn is visible to loadConversationHistory on a later turn", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Unclear" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.4, summary: "unclear", mutation });

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "uh do the thing" }, { transcribe: vi.fn(), runConversationTurn });

    const row = await sessionRow(result.sessionId);
    expect(row.conversation_id).not.toBeNull();
    expect(row.response_message).toBe(result.message);

    const history = await loadConversationHistory(user.client, userId, row.conversation_id as string);
    expect(history.at(-2)).toEqual({ role: "user", content: "uh do the thing" });
    expect(history.at(-1)).toEqual({ role: "assistant", content: result.message });
  });

  // Silence/no-speech handling: a blank transcript must deterministically ask
  // the user to repeat themselves rather than reaching the model at all --
  // previously nothing stopped an empty transcript from being misclassified
  // as a real query (e.g. "upcoming_schedule") and reading back a full
  // answer instead.
  it("a blank transcript asks the user to repeat, without ever calling runConversationTurn", async () => {
    const runConversationTurn = vi.fn();

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "   " }, { transcribe: vi.fn(), runConversationTurn });

    expect(runConversationTurn).not.toHaveBeenCalled();
    expect(result.state).toBe("Responding");
    expect(result.needsFollowUp).toBe(true);
    expect(result.message).toBe("I didn't catch that — could you try again?");
    // Distinct from the low-confidence message above -- a listener must be
    // able to tell "nothing was heard" apart from "something unclear was heard".
    expect(result.message).not.toMatch(/rephrase/i);

    const row = await sessionRow(result.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.resolved_intent).toBeNull();
    expect(row.confidence_score).toBeNull();
    // supabase/migrations/0022_voice_session_diagnostics.sql: a silent
    // capture is a deliberate short-circuit, not a failure -- error_message
    // stays null (distinct from the genuine-failure case below).
    expect(row.query_kind).toBeNull();
    expect(row.schedule_time_window).toBeNull();
    expect(row.error_message).toBeNull();
    // Unchanged behavior, not a regression: this case runs before an active
    // conversation is even resolved, so there's no conversation_id to attach
    // and nothing worth preserving in history for a genuinely silent turn.
    expect(row.conversation_id).toBeNull();
    expect(row.response_message).toBeNull();
  });

  it("an all-whitespace transcript transcribed from audio also asks the user to repeat", async () => {
    const transcribe = vi.fn().mockResolvedValue("");
    const runConversationTurn = vi.fn();

    const result = await intakeVoiceTurn(user.client, userId, { audio: Buffer.from("silence"), mimetype: "audio/webm" }, { transcribe, runConversationTurn });

    expect(runConversationTurn).not.toHaveBeenCalled();
    expect(result.message).toBe("I didn't catch that — could you try again?");
  });

  // Natural speech carries hesitation sounds and pauses -- "um... hmm" is
  // silence for our purposes, and "ummm, add a task" is a completely valid
  // command that must reach the model without the noise.
  it("a transcript that is only hesitation sounds asks the user to repeat, without ever calling runConversationTurn", async () => {
    const runConversationTurn = vi.fn();

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "Ummm... hmm. Uh." }, { transcribe: vi.fn(), runConversationTurn });

    expect(runConversationTurn).not.toHaveBeenCalled();
    expect(result.state).toBe("Responding");
    expect(result.needsFollowUp).toBe(true);
    expect(result.message).toBe("I didn't catch that — could you try again?");

    const row = await sessionRow(result.sessionId);
    expect(row.transcript).toBe("Ummm... hmm. Uh.");
    expect(row.error_message).toBeNull();
  });

  it("hands the model the transcript with hesitation sounds removed, while persisting exactly what was heard", async () => {
    const runConversationTurn = fakeConversationTurn();

    const result = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "Ummm, I want to, uh, add a task to call the bank" },
      { transcribe: vi.fn(), runConversationTurn },
    );

    expect(runConversationTurn).toHaveBeenCalledTimes(1);
    expect(runConversationTurn.mock.calls[0][2]).toBe("I want to, add a task to call the bank");
    const row = await sessionRow(result.sessionId);
    expect(row.transcript).toBe("Ummm, I want to, uh, add a task to call the bank");
  });

  // Previously a bare `catch {}` discarded the actual error entirely -- a
  // failed turn left resolved_intent/confidence_score both NULL with no way
  // to tell why from the DB (this is exactly what a real production incident
  // looked like when investigating a different report). Confirmed tradeoff
  // (2h merge): a runConversationTurn failure now reads identically to a
  // transcribe failure -- both take this same friendly-clarification path,
  // rather than a data-tool DB error surfacing as a distinct 500 the way it
  // used to when resolveIntent and runConversationTurn were separate calls.
  it("a runConversationTurn failure logs and persists the actual error, distinct from silence, without throwing", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const runConversationTurn = vi.fn().mockRejectedValue(new Error("OpenAI request timed out"));

    const result = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "what should I do this afternoon" },
      { transcribe: vi.fn(), runConversationTurn },
    );

    expect(result.state).toBe("Responding");
    expect(result.message).toBe("Sorry, I had trouble processing that — could you try again?");
    // Distinct wording from the silence-guard message above, and from the
    // low-confidence "could you rephrase" message.
    expect(result.message).not.toBe("I didn't catch that — could you try again?");
    expect(consoleErrorSpy).toHaveBeenCalledWith("intakeVoiceTurn: transcribe/runConversationTurn failed", expect.any(Error));

    const row = await sessionRow(result.sessionId);
    expect(row.resolved_intent).toBeNull();
    expect(row.confidence_score).toBeNull();
    expect(row.query_kind).toBeNull();
    expect(row.schedule_time_window).toBeNull();
    expect(row.error_message).toBe("OpenAI request timed out");

    consoleErrorSpy.mockRestore();
  });

  // Same gap as the low-confidence clarification case above, for the other
  // clarification call site: a runConversationTurn failure happens AFTER
  // resolveActiveConversation already succeeded, so conversation_id is
  // available and must be attached the same way, or a "trouble processing
  // that" exchange is equally invisible to the next turn's history.
  it("a runConversationTurn failure's clarification turn is visible to loadConversationHistory on a later turn", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const runConversationTurn = vi.fn().mockRejectedValue(new Error("OpenAI request timed out"));

    const result = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "what should I do this afternoon, take two" },
      { transcribe: vi.fn(), runConversationTurn },
    );

    const row = await sessionRow(result.sessionId);
    expect(row.conversation_id).not.toBeNull();
    expect(row.response_message).toBe(result.message);

    const history = await loadConversationHistory(user.client, userId, row.conversation_id as string);
    expect(history.at(-2)).toEqual({ role: "user", content: "what should I do this afternoon, take two" });
    expect(history.at(-1)).toEqual({ role: "assistant", content: result.message });

    consoleErrorSpy.mockRestore();
  });

  // AC-4, NC-VOICE-003
  it("AC-4/NC-VOICE-003: only the transcript persists — the raw audio buffer is never written to any column", async () => {
    const audio = Buffer.from("fake-pcm-audio-bytes");
    const transcribe = vi.fn().mockResolvedValue("what's on my plate today");
    const runConversationTurn = fakeConversationTurn();

    const result = await intakeVoiceTurn(user.client, userId, { audio, mimetype: "audio/webm" }, { transcribe, runConversationTurn });

    expect(transcribe).toHaveBeenCalledWith(audio, "audio/webm");
    const row = await sessionRow(result.sessionId);
    expect(row.transcript).toBe("what's on my plate today");
    // voice_sessions has no audio-bytes column at all (SPEC-DATA-007) — the
    // only representation of what was said is this transcript field.
    expect(Object.keys(row)).not.toContain("audio");
  });

  // AC-5
  it("AC-5: declining clears pending_mutation and executes nothing", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Should never be created" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation });
    const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

    const decline = await declineVoiceSession(user.client, userId, intake.sessionId);
    expect(decline.message).toMatch(/won't/i);

    const row = await sessionRow(intake.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.pending_mutation).toBeNull();
    // A declined mutation must still be visible to a later turn's history —
    // otherwise the model has no way to know this specific plan was already
    // proposed and rejected.
    expect(row.response_message).toContain("create a task");
    expect(row.response_message).toMatch(/declined/i);

    const { data: task } = await admin.from("tasks").select("id").eq("user_id", userId).eq("title", "Should never be created").maybeSingle();
    expect(task).toBeNull();
  });

  // AC-6
  it("AC-6: a separate later call confirms the originally persisted pending_mutation, not a freshly re-parsed one", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Read chapter 4" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.99, summary: "create a task to read chapter 4", mutation });
    const intake = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "remind me to read chapter 4" },
      { transcribe: vi.fn(), runConversationTurn },
    );
    expect(intake.state).toBe("AwaitingConfirmation");

    // confirmVoiceSession takes no transcribe/runConversationTurn deps at
    // all — it can only execute what was already persisted (looked up
    // fresh from the DB by sessionId), structurally guaranteeing this isn't
    // a re-parse of a fresh transcript, regardless of which request/client
    // calls it.
    const confirmed = await confirmVoiceSession(user.client, userId, intake.sessionId);
    expect(confirmed.executed).toBe(true);

    const { data: task } = await admin.from("tasks").select("title").eq("user_id", userId).eq("title", "Read chapter 4").maybeSingle();
    expect(task).not.toBeNull();

    const row = await sessionRow(intake.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.pending_mutation).toBeNull();
    // Production incident (2026-09-22): a confirmed-and-executed mutation
    // turn never carried a response_message, so it was permanently invisible
    // to loadConversationHistory — the model had zero memory that it had
    // proposed, let alone completed, this exact action. The original
    // proposal text (with any multi-step plan it stated) must survive here,
    // not just a generic "done" acknowledgement.
    expect(row.response_message).toContain("create a task to read chapter 4");
    expect(row.response_message).toMatch(/done/i);
  });

  // Production incident (2026-09-22): a user asked (by voice) to create a
  // multi-day event; the assistant proposed and correctly created the first
  // day, promising to add the rest once confirmed — but on the very next mic
  // turn, with zero prior context, it asked a completely unrelated
  // clarifying question instead of continuing the plan. Root cause: the
  // resolved conversation_id/response_message gap fixed above meant the
  // confirmed turn never made it into loadConversationHistory, so the next
  // turn's model call had no memory the plan (or the mutation) ever
  // happened. This drives the exact same shape end-to-end: propose, confirm,
  // then read the history a follow-up turn would actually see.
  it("a confirmed mutation's turn (including any plan it stated) is visible to loadConversationHistory on a later turn", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Festival day 1" } };
    const runConversationTurn = fakeMutationProposal({
      confidence: 0.97,
      summary: "Create Festival day 1. I'll add the remaining days the same way once you confirm.",
      mutation,
    });
    const intake = await intakeVoiceTurn(
      user.client,
      userId,
      { transcript: "add my festival, day one" },
      { transcribe: vi.fn(), runConversationTurn },
    );
    await confirmVoiceSession(user.client, userId, intake.sessionId);

    const row = await sessionRow(intake.sessionId);
    // This describe block's tests share one user/conversation, so history
    // can carry earlier tests' turns too -- look at the LAST turns (this
    // one's), not just any match.
    const history = await loadConversationHistory(user.client, userId, row.conversation_id as string);

    expect(history.at(-2)).toEqual({ role: "user", content: "add my festival, day one" });
    const assistantTurn = history.at(-1);
    expect(assistantTurn?.role).toBe("assistant");
    expect(assistantTurn?.content).toContain("I'll add the remaining days the same way once you confirm");
    expect(assistantTurn?.content).toMatch(/done/i);
  });

  // Security/code/architect-review finding: two concurrent confirms for the
  // same session used to both pass the pre-check and both execute the
  // mutation, since the state-changing UPDATE had no compare-and-swap
  // predicate. Exactly one of two truly concurrent confirms must win.
  it("concurrency: only one of two concurrent confirm calls for the same session executes the mutation", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Race condition canary" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.99, summary: "create a task", mutation });
    const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

    const [first, second] = await Promise.allSettled([
      confirmVoiceSession(user.client, userId, intake.sessionId),
      confirmVoiceSession(user.client, userId, intake.sessionId),
    ]);

    const outcomes = [first, second];
    const fulfilled = outcomes.filter((o) => o.status === "fulfilled");
    const rejected = outcomes.filter((o) => o.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(VoiceSessionInvalidStateError);

    const { data: tasks } = await admin.from("tasks").select("id").eq("user_id", userId).eq("title", "Race condition canary");
    expect(tasks ?? []).toHaveLength(1);
  });

  // AC-7, NC-VOICE-005
  it("AC-7/NC-VOICE-005: rejects confirmation once expires_at has passed, and executes nothing", async () => {
    const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Should expire before confirm" } };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.99, summary: "create a task", mutation });
    const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

    await admin.from("voice_sessions").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", intake.sessionId);

    await expect(confirmVoiceSession(user.client, userId, intake.sessionId)).rejects.toBeInstanceOf(VoiceSessionExpiredError);

    const { data: task } = await admin
      .from("tasks")
      .select("id")
      .eq("user_id", userId)
      .eq("title", "Should expire before confirm")
      .maybeSingle();
    expect(task).toBeNull();

    const row = await sessionRow(intake.sessionId);
    expect(row.state).toBe("Responding");
    expect(row.pending_mutation).toBeNull();
    expect(row.response_message).toMatch(/expired/i);
  });

  // General multi-step command queue (Workstream C, swirling-beaming-nautilus.md):
  // a single propose_mutation call resolves every remaining step up front
  // (additional_steps, tools.ts); confirmVoiceSession pops the queue and
  // auto-proposes the next one with no further LLM calls, while a decline/
  // timeout aborts the rest instead of advancing it.
  describe("general multi-step command queue", () => {
    function queuedStep(title: string, summary: string): QueuedMutationStep {
      return { mutation: { targetType: "task", operation: "create", payload: { title } }, summary };
    }

    it("a plain (non-queued) confirm returns next: null", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "No queue here" } };
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      const confirmed = await confirmVoiceSession(user.client, userId, intake.sessionId);
      expect(confirmed.next).toBeNull();
    });

    it("confirming a mutation with queued steps returns next with a fresh AwaitingConfirmation row sharing the same conversation", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Festival day 1" } };
      const queuedSteps = [queuedStep("Festival day 2", "Also add day 2?")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create day 1", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add my festival" }, { transcribe: vi.fn(), runConversationTurn });

      const confirmed = await confirmVoiceSession(user.client, userId, intake.sessionId);
      expect(confirmed.next?.message).toBe("Also add day 2?");

      const firstRow = await sessionRow(intake.sessionId);
      const nextRow = await sessionRow(confirmed.next!.sessionId);
      expect(nextRow.state).toBe("AwaitingConfirmation");
      expect(nextRow.pending_mutation).toEqual(queuedSteps[0].mutation);
      expect(nextRow.conversation_id).toBe(firstRow.conversation_id);
      expect(nextRow.transcript).toBe("(auto-continuing a multi-step command)");
      expect(nextRow.resolved_intent).toBe("Also add day 2?");
    });

    it("repeated confirms walk the full queue, next: null once exhausted", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Festival day 1 of 3" } };
      const queuedSteps = [queuedStep("Festival day 2 of 3", "Also add day 2?"), queuedStep("Festival day 3 of 3", "Also add day 3?")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create day 1", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add my festival" }, { transcribe: vi.fn(), runConversationTurn });

      const first = await confirmVoiceSession(user.client, userId, intake.sessionId);
      expect(first.next?.message).toBe("Also add day 2?");

      const second = await confirmVoiceSession(user.client, userId, first.next!.sessionId);
      expect(second.next?.message).toBe("Also add day 3?");

      const third = await confirmVoiceSession(user.client, userId, second.next!.sessionId);
      expect(third.next).toBeNull();

      const { data: tasks } = await admin
        .from("tasks")
        .select("title")
        .eq("user_id", userId)
        .in("title", ["Festival day 1 of 3", "Festival day 2 of 3", "Festival day 3 of 3"]);
      expect(tasks).toHaveLength(3);
    });

    it("declining clears the remaining queue", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Declined step 1" } };
      const queuedSteps = [queuedStep("Should never be minted after decline", "queued")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      await declineVoiceSession(user.client, userId, intake.sessionId);

      const row = await sessionRow(intake.sessionId);
      expect(await loadQueuedSteps(admin, userId, row.conversation_id as string)).toEqual([]);
    });

    it("an unanswered expiry (expireVoiceSession) clears the remaining queue", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Expired step 1" } };
      const queuedSteps = [queuedStep("Should never be minted after expiry", "queued")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      await expireVoiceSession(user.client, userId, intake.sessionId);

      const row = await sessionRow(intake.sessionId);
      expect(await loadQueuedSteps(admin, userId, row.conversation_id as string)).toEqual([]);
    });

    it("the lazy expiry path inside confirmVoiceSession itself also clears the remaining queue", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Lazily expired step 1" } };
      const queuedSteps = [queuedStep("Should never be minted after a lazy expiry", "queued")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      await admin.from("voice_sessions").update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", intake.sessionId);
      await expect(confirmVoiceSession(user.client, userId, intake.sessionId)).rejects.toBeInstanceOf(VoiceSessionExpiredError);

      const row = await sessionRow(intake.sessionId);
      expect(await loadQueuedSteps(admin, userId, row.conversation_id as string)).toEqual([]);
    });

    // Architect-review requirement: a failure minting the next step must
    // never mask or roll back the mutation that already succeeded.
    it("a chain-minting failure still returns the successful result with next: null, without throwing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Should still succeed despite chain failure" } };
      const queuedSteps = [queuedStep("Should never be minted", "queued")];
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation, queuedSteps });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      // Simulates mintNextQueuedStep's own voice_sessions insert failing --
      // the FIRST insert() call to "voice_sessions" made through this
      // client after this point is that mint's own insert (confirmVoiceSession
      // itself only ever selects/updates voice_sessions, never inserts).
      let voiceSessionInsertCalls = 0;
      const originalFrom = user.client.from.bind(user.client);
      const fromSpy = vi.spyOn(user.client, "from").mockImplementation(((table: string) => {
        const builder = originalFrom(table as never);
        if (table === "voice_sessions") {
          const originalInsert = builder.insert.bind(builder);
          (builder as unknown as { insert: typeof originalInsert }).insert = ((...args: Parameters<typeof originalInsert>) => {
            voiceSessionInsertCalls++;
            if (voiceSessionInsertCalls === 1) {
              return { select: () => ({ single: async () => ({ data: null, error: new Error("simulated insert failure") }) }) };
            }
            return originalInsert(...args);
          }) as typeof originalInsert;
        }
        return builder;
      }) as typeof user.client.from);

      try {
        const confirmed = await confirmVoiceSession(user.client, userId, intake.sessionId);
        expect(confirmed.executed).toBe(true);
        expect(confirmed.next).toBeNull();
        expect(consoleErrorSpy).toHaveBeenCalledWith("confirmVoiceSession: failed to mint the next queued step", expect.any(Error));
      } finally {
        fromSpy.mockRestore();
        consoleErrorSpy.mockRestore();
      }

      const { data: task } = await admin
        .from("tasks")
        .select("id")
        .eq("user_id", userId)
        .eq("title", "Should still succeed despite chain failure")
        .maybeSingle();
      expect(task).not.toBeNull();
    });
  });

  describe("armVoiceConfirmation", () => {
    async function intakeCreateTask(title: string) {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title } };
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation });
      return intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });
    }

    it("shortens the pre-arm expiry to a fresh confirmation window starting now", async () => {
      const intake = await intakeCreateTask("Armed task");
      const before = Date.now();

      const outcome = await armVoiceConfirmation(admin, userId, intake.sessionId);
      expect(outcome.armed).toBe(true);

      const row = await sessionRow(intake.sessionId);
      expect(row.state).toBe("AwaitingConfirmation");
      const deltaMs = new Date(row.expires_at as string).getTime() - before;
      expect(deltaMs).toBeGreaterThan(CONFIRMATION_WINDOW_SECONDS * 1_000 - 2_000);
      expect(deltaMs).toBeLessThanOrEqual(CONFIRMATION_WINDOW_SECONDS * 1_000 + 2_000);
    });

    it("never extends an expiry that is already inside the window, however many times it is called", async () => {
      const intake = await intakeCreateTask("Never extended");
      const soon = new Date(Date.now() + 3_000).toISOString();
      await admin.from("voice_sessions").update({ expires_at: soon }).eq("id", intake.sessionId);

      await armVoiceConfirmation(admin, userId, intake.sessionId);
      await armVoiceConfirmation(admin, userId, intake.sessionId);

      const row = await sessionRow(intake.sessionId);
      expect(new Date(row.expires_at as string).toISOString()).toBe(soon);
    });

    it("lets the confirm still execute after arming, within the fresh window", async () => {
      const intake = await intakeCreateTask("Armed then confirmed");
      await armVoiceConfirmation(admin, userId, intake.sessionId);

      const outcome = await confirmVoiceSession(user.client, userId, intake.sessionId);
      expect(outcome.executed).toBe(true);
    });

    it("reports armed: false for a window that already lapsed, without reviving it", async () => {
      const intake = await intakeCreateTask("Lapsed before arm");
      const past = new Date(Date.now() - 1_000).toISOString();
      await admin.from("voice_sessions").update({ expires_at: past }).eq("id", intake.sessionId);

      const outcome = await armVoiceConfirmation(admin, userId, intake.sessionId);
      expect(outcome.armed).toBe(false);

      const row = await sessionRow(intake.sessionId);
      expect(new Date(row.expires_at as string).toISOString()).toBe(past);
    });

    it("reports armed: false for a session no longer awaiting confirmation", async () => {
      const intake = await intakeCreateTask("Already declined");
      await declineVoiceSession(user.client, userId, intake.sessionId);

      const outcome = await armVoiceConfirmation(admin, userId, intake.sessionId);
      expect(outcome.armed).toBe(false);
    });

    it("throws VoiceSessionNotFoundError for a session that doesn't belong to the caller", async () => {
      const intake = await intakeCreateTask("Someone else's");
      const other = await createAuthenticatedUser();
      await expect(armVoiceConfirmation(admin, other.userId, intake.sessionId)).rejects.toBeInstanceOf(VoiceSessionNotFoundError);
    });
  });

  describe("expireVoiceSession", () => {
    it("transitions an unanswered AwaitingConfirmation session and clears pending_mutation, executing nothing", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Should expire, not execute" } };
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });

      const outcome = await expireVoiceSession(user.client, userId, intake.sessionId);
      expect(outcome.expired).toBe(true);

      const row = await sessionRow(intake.sessionId);
      expect(row.state).toBe("Responding");
      expect(row.pending_mutation).toBeNull();
      expect(row.response_message).toMatch(/expired/i);

      const { data: task } = await admin.from("tasks").select("id").eq("user_id", userId).eq("title", "Should expire, not execute").maybeSingle();
      expect(task).toBeNull();
    });

    it("reports expired: false, without throwing, for a session a confirm already resolved", async () => {
      const mutation: PendingMutation = { targetType: "task", operation: "create", payload: { title: "Already confirmed" } };
      const runConversationTurn = fakeMutationProposal({ confidence: 0.98, summary: "create a task", mutation });
      const intake = await intakeVoiceTurn(user.client, userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn });
      await confirmVoiceSession(user.client, userId, intake.sessionId);

      const outcome = await expireVoiceSession(user.client, userId, intake.sessionId);
      expect(outcome.expired).toBe(false);

      const row = await sessionRow(intake.sessionId);
      expect(row.state).toBe("Responding");
    });

    it("throws VoiceSessionNotFoundError for a session that doesn't belong to the caller", async () => {
      const { data: idleSession } = await admin.from("voice_sessions").insert({ user_id: userId }).select("id").single();
      const other = await createAuthenticatedUser();
      await expect(expireVoiceSession(other.client, other.userId, idleSession!.id)).rejects.toBeInstanceOf(VoiceSessionNotFoundError);
    });
  });

  // AC-8, NC-VOICE-006
  it("AC-8/NC-VOICE-006: a Course-delete intent's AwaitingConfirmation prompt discloses the cascade scope", async () => {
    const courseId = await createCourse(admin, userId, { name: "Cascade-disclosure course" });
    const deadlineId1 = await createDeadline(admin, userId, courseId);
    const deadlineId2 = await createDeadline(admin, userId, courseId);
    await createReminder(admin, userId, "deadline", deadlineId1);
    await createReminder(admin, userId, "deadline", deadlineId2);

    const mutation: PendingMutation = { targetType: "course", operation: "delete", targetId: courseId };
    const runConversationTurn = fakeMutationProposal({ confidence: 0.99, summary: "Delete the course.", mutation });

    const result = await intakeVoiceTurn(user.client, userId, { transcript: "delete this course" }, { transcribe: vi.fn(), runConversationTurn });

    expect(result.state).toBe("AwaitingConfirmation");
    expect(result.message).toMatch(/2 deadlines/);
    expect(result.message).toMatch(/2 reminders/);
  });

  // NC-VOICE-001
  it("NC-VOICE-001: confirming a session that never reached AwaitingConfirmation is rejected, executing nothing", async () => {
    const { data: idleSession } = await admin.from("voice_sessions").insert({ user_id: userId }).select("id").single();

    await expect(confirmVoiceSession(user.client, userId, idleSession!.id)).rejects.toBeInstanceOf(VoiceSessionInvalidStateError);
  });

  // 2f/2h: the classify-then-route knowledge_lookup/general_conversation/
  // personalization_suggestions/upcoming_schedule dispatch chain is gone,
  // and (2h) so is the separate resolveIntent classifier -- every voice turn
  // hands off to ONE merged tool-calling conversational core
  // (src/lib/voice/conversation-core.ts), injected here exactly the way
  // transcribe already is.
  describe("conversational core (runConversationTurn)", () => {
    it("resolves the active conversation, calls runConversationTurn with the transcript, and returns citations/extractionLabel unconditionally", async () => {
      const runConversationTurn = fakeConversationTurn({
        message: "Financial aid applications are due March 2nd.",
        citations: [{ sourceId: "11111111-1111-4111-8111-111111111111", title: "UC Financial Aid Page", originUrl: "https://example.edu/aid" }],
        extractionLabel: "machine_extracted",
      });

      const result = await intakeVoiceTurn(
        user.client,
        userId,
        { transcript: "when is financial aid due" },
        { transcribe: vi.fn(), runConversationTurn },
      );

      expect(result.state).toBe("Responding");
      expect(result.executed).toBe(true);
      expect(result.message).toBe("Financial aid applications are due March 2nd.");
      expect(result.citations).toEqual([
        { sourceId: "11111111-1111-4111-8111-111111111111", title: "UC Financial Aid Page", originUrl: "https://example.edu/aid" },
      ]);
      expect(result.extractionLabel).toBe("machine_extracted");
      expect(runConversationTurn).toHaveBeenCalledWith(user.client, userId, "when is financial aid due", expect.any(String), undefined);

      const row = await sessionRow(result.sessionId);
      expect(row.state).toBe("Responding");
      expect(row.pending_mutation).toBeNull();
      expect(row.response_message).toBe("Financial aid applications are due March 2nd.");
    });

    it("sets queryKind personalization_suggestions only when the turn actually used that tool", async () => {
      const runConversationTurn = fakeConversationTurn({ message: "You have 2 suggestions.", usedPersonalizationSuggestions: true });

      const result = await intakeVoiceTurn(user.client, userId, { transcript: "check my suggestions" }, { transcribe: vi.fn(), runConversationTurn });

      expect(result.queryKind).toBe("personalization_suggestions");
    });

    it("leaves queryKind unset when the turn never used the personalization_suggestions tool", async () => {
      const runConversationTurn = fakeConversationTurn({ message: "Sure thing." });

      const result = await intakeVoiceTurn(user.client, userId, { transcript: "just chatting" }, { transcribe: vi.fn(), runConversationTurn });

      expect(result.queryKind).toBeUndefined();
    });

    // The trickiest invariant from the conversation-memory design (2b/2e):
    // when start_new_conversation fires mid-turn, the *current* turn's own
    // voice_sessions row must be filed under the NEW conversation id, not
    // the one intakeVoiceTurn started with -- otherwise this very turn
    // would corrupt the next turn's history lookup by hanging off an
    // already-closed conversation.
    it("persists the NEW conversation id when the core swaps it mid-turn, not the one the turn started with", async () => {
      const { conversationId: freshId } = await resolveActiveConversation(user.client, userId);
      // Close it immediately so runConversationTurn's fake can "open" a
      // distinct new one, mirroring what start_new_conversation really does.
      await endConversation(user.client, userId, freshId, "explicit");
      const { conversationId: swappedInId } = await resolveActiveConversation(user.client, userId);
      const runConversationTurn = vi.fn().mockResolvedValue({ kind: "answer", message: "Okay, starting fresh.", conversationId: swappedInId });

      const result = await intakeVoiceTurn(
        user.client,
        userId,
        { transcript: "never mind, start over" },
        { transcribe: vi.fn(), runConversationTurn },
      );

      expect(result.state).toBe("Responding");
      const row = await sessionRow(result.sessionId);
      expect(row.conversation_id).toBe(swappedInId);
      expect(row.conversation_id).not.toBe(freshId);
    });

    // Confirmed tradeoff (2h merge): a data-tool failure inside the merged
    // call (e.g. get_schedule's own DB error) is indistinguishable from a
    // plain model hiccup now -- both take the friendly-clarification path
    // rather than the old execution_failed-then-rethrow-as-500 behavior,
    // matching this stage's own state-machine semantics (still Transcribing
    // until an outcome is decided). The real error is still logged
    // server-side (see the "logs and persists the actual error" test above).
    it("a runConversationTurn failure lands the session in Responding via the friendly clarification path, without throwing", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const runConversationTurn = vi.fn().mockRejectedValue(new Error("model call failed"));

      const result = await intakeVoiceTurn(user.client, userId, { transcript: "look something up" }, { transcribe: vi.fn(), runConversationTurn });

      expect(result.state).toBe("Responding");
      expect(result.message).toBe("Sorry, I had trouble processing that — could you try again?");

      const row = await sessionRow(result.sessionId);
      expect(row.state).toBe("Responding");
      expect(row.error_message).toBe("model call failed");

      consoleErrorSpy.mockRestore();
    });
  });
});

describe("Arthur's access at the point of a change", () => {
  const admin = adminClient();
  const proposeTask = () => fakeMutationProposal({ confidence: 0.99, summary: "Add a task", mutation: { targetType: "task", operation: "create", payload: { title: "Guarded task", due_at: null, priority: "Medium" } } });
  const countTasks = async (userId: string) => (await admin.from("tasks").select("id").eq("user_id", userId)).data?.length ?? 0;

  it("never reaches a yes-or-no question when the schedule is Read", async () => {
    const user = await createAuthenticatedUser();
    await admin.from("user_preferences").insert({ user_id: user.userId, arthur_access: { schedule: "read" } });
    const result = await intakeVoiceTurn(user.client as never, user.userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn: proposeTask() });
    expect(result.state).toBe("Responding");
    expect(result.message).toMatch(/not given me access/i);
    expect(await countTasks(user.userId)).toBe(0);
  });

  it("will not carry out a waiting change after the access is taken away", async () => {
    const user = await createAuthenticatedUser();
    const result = await intakeVoiceTurn(user.client as never, user.userId, { transcript: "add a task" }, { transcribe: vi.fn(), runConversationTurn: proposeTask() });
    expect(result.state).toBe("AwaitingConfirmation");
    await admin.from("user_preferences").upsert({ user_id: user.userId, arthur_access: { schedule: "off" } }, { onConflict: "user_id" });
    await expect(confirmVoiceSession(user.client as never, user.userId, result.sessionId)).rejects.toThrow(VoiceSessionInvalidStateError);
    expect(await countTasks(user.userId)).toBe(0);
  });
});
