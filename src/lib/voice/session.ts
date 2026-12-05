import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import {
  computeConfirmationExpiry,
  computeConfirmationPreArmExpiry,
  isConfirmationExpired,
  meetsConfidenceBar,
  resolveVoiceTransition,
  type VoiceSessionState,
  type VoiceTransitionEvent,
} from "@/lib/voice/transitions";
import { formatCascadeDisclosure, previewCourseDeleteCascade } from "@/lib/voice/cascade-preview";
import { executePendingMutation, type MutationExecutionResult, type PendingMutation } from "@/lib/voice/mutations";
import type { KnowledgeCitation } from "@/lib/knowledge/retrieval";
import { loadQueuedSteps, resolveActiveConversation, setDraftMutation, setQueuedSteps } from "@/lib/voice/conversation-memory";
import type { PageContext } from "@/lib/assistant/page-context";
import { recordActivity } from "@/lib/assistant/activity";
import { loadArthurAccess } from "@/lib/assistant/access-server";
import { mayProposeAll, NO_ACCESS_CHANGE_MESSAGE } from "@/lib/voice/access-gate";
import { runConversationTurn, type ConversationTurnOutcome, type RunConversationTurnFn } from "@/lib/voice/conversation-core";
import { setTriageItemStatus } from "@/lib/email-triage/store";
import { stripSpokenFillers } from "@/lib/voice/spoken-input";

export class VoiceSessionNotFoundError extends Error {}
export class VoiceSessionInvalidStateError extends Error {}
export class VoiceSessionExpiredError extends Error {}

export interface TranscribeFn {
  (audio: Buffer, mimetype?: string): Promise<string>;
}

export interface VoiceTurnDeps {
  transcribe: TranscribeFn;
  /** Defaults to src/lib/voice/conversation-core.ts's runConversationTurn when omitted. */
  runConversationTurn?: RunConversationTurnFn;
  /** The page the user was on when they asked (assistant/page-context.ts). */
  page?: PageContext | null;
}

export type VoiceTurnInput = { audio: Buffer; mimetype?: string } | { transcript: string };

export interface VoiceTurnResult {
  sessionId: string;
  state: "AwaitingConfirmation" | "Responding";
  message: string;
  executed?: boolean;
  data?: unknown;
  /** SPEC-API-008 VoiceTurnResult (extended): set when the conversational core's lookup_knowledge tool fired this turn. */
  citations?: KnowledgeCitation[];
  extractionLabel?: "machine_extracted";
  /** Set only for a personalization_suggestions response — tells the client to kick off the review-aloud loop (src/hooks/useReviewSuggestionsAloud.ts) once this message has been spoken. */
  queryKind?: "personalization_suggestions";
  /** When true, the response expects further user input (clarification, retry). Hands-free mic should only re-arm when this is true and audio playback succeeded. */
  needsFollowUp?: boolean;
}

/**
 * Validated, ownership-scoped, compare-and-swap UPDATE: mirrors
 * src/lib/api/reminders/[id]/ack's own optimistic-lock pattern (re-asserting
 * `user_id` + the current state on the UPDATE itself, not just a preceding
 * SELECT). Security/code-review finding: two concurrent callers racing the
 * same transition (e.g. a double-tap confirm) must not both apply it — the
 * `.eq("state", fromState)` predicate means only the first writer's UPDATE
 * actually matches a row; the loser gets 0 rows back and fails fast with
 * VoiceSessionInvalidStateError instead of silently re-executing whatever
 * mutation the transition was gating.
 */
async function transition(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
  fromState: VoiceSessionState,
  event: VoiceTransitionEvent,
  fields: Record<string, unknown>,
): Promise<void> {
  const nextState = resolveVoiceTransition(event, fromState);
  if (!nextState) {
    throw new VoiceSessionInvalidStateError(`Cannot apply voice event "${event}" from state "${fromState}"`);
  }
  const { data, error } = await supabase
    .from("voice_sessions")
    .update({ state: nextState, ...fields })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("state", fromState)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new VoiceSessionInvalidStateError(
      `Session ${sessionId} was no longer in state "${fromState}" when applying "${event}" (lost a race, or already moved on)`,
    );
  }
}

/**
 * Shared by every "ask the user to try again" exit out of intakeVoiceTurn
 * (silence, a transcription/LLM failure, and a genuinely low-confidence
 * mutation) — all three follow the same Transcribing -> IntentAmbiguous ->
 * Responding transition sequence, differing only in the resolved-intent
 * fields recorded and the message spoken back.
 *
 * query_kind/schedule_time_window/error_message (supabase/migrations/
 * 0022_voice_session_diagnostics.sql) exist purely for diagnosing what a
 * given turn actually did after the fact -- e.g. telling apart "the LLM
 * resolved upcoming_schedule but confidence was too low" from "resolveIntent
 * threw" from "the transcript was blank," none of which were distinguishable
 * from the DB before this.
 */
async function respondWithClarification(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
  message: string,
  resolvedIntentFields: {
    resolved_intent: string | null;
    confidence_score: number | null;
    query_kind: string | null;
    schedule_time_window: string | null;
    error_message: string | null;
  },
  conversationId?: string,
): Promise<VoiceTurnResult> {
  await transition(supabase, userId, sessionId, "Transcribing", "intent_ambiguous_or_low_confidence", resolvedIntentFields);
  // Mirrors the mutation-proposal/execution paths' own conversation_id +
  // response_message writes: without this, a "please rephrase" turn is
  // invisible to loadConversationHistory on the next turn, the same gap
  // fixed for confirm/decline/expire. Omitted (undefined) only for the
  // blank-transcript case, which runs before an active conversation is
  // resolved and has no id to attach.
  await transition(supabase, userId, sessionId, "IntentAmbiguous", "clarification_requested", {
    ended_at: new Date().toISOString(),
    ...(conversationId ? { conversation_id: conversationId, response_message: message } : {}),
  });
  return { sessionId, state: "Responding", message, needsFollowUp: true };
}

/**
 * SPEC-VOICE-005 AC-1/AC-2/AC-3, SPEC-API-005 AC-3: one press-to-talk turn,
 * start to finish within a single request except when it lands in
 * AwaitingConfirmation (which a later, separate confirm/decline request
 * resolves). transcribe/runConversationTurn are injected so this can be
 * tested without a network call to Deepgram/an LLM — production callers
 * pass src/lib/voice/deepgram.ts's transcribeAudio and
 * src/lib/voice/conversation-core.ts's runConversationTurn (the default
 * when runConversationTurn is omitted from deps).
 */
export async function intakeVoiceTurn(
  supabase: SupabaseClient<Database>,
  userId: string,
  input: VoiceTurnInput,
  deps: VoiceTurnDeps,
): Promise<VoiceTurnResult> {
  const { data: created, error: insertError } = await supabase.from("voice_sessions").insert({ user_id: userId }).select("id, state").single();
  if (insertError) throw insertError;
  const sessionId = created.id;

  await transition(supabase, userId, sessionId, created.state, "user_initiates_capture", {});
  await transition(supabase, userId, sessionId, "Listening", "capture_ends", {});

  // NC-VOICE-003: the raw audio buffer is only ever handed to the
  // transcriber — it is never written to any column. Only the resulting
  // transcript text is persisted below.
  //
  // Architect-review finding, extended by the 2h merge: transcribe() and
  // the single merged runConversationTurn() call (STT, then the one LLM
  // call that now decides mutation-vs-read-only AND either answers or
  // proposes a mutation) are the external-network calls in this whole turn,
  // and the session is already in Transcribing by this point — with no
  // transition from Transcribing directly to Responding in SPEC-VOICE-005's
  // machine, an uncaught failure here would strand the row until the 24h
  // retention sweep. Route a failure through the same IntentAmbiguous ->
  // Responding path a genuinely-ambiguous intent takes, rather than
  // throwing — a transient STT/LLM/downstream-tool hiccup should read to
  // the user as "I didn't catch that," not a 500. (Confirmed tradeoff: this
  // deliberately no longer distinguishes a plain model hiccup from a
  // genuine backend/DB error inside a data tool the model called — both
  // read identically to the user now, matching this stage's own state-
  // machine semantics; the real error is still logged server-side below
  // either way.)
  let transcript: string;
  let spoken: string;
  let outcome: ConversationTurnOutcome;
  // Hoisted out of the try block (rather than the `const` destructure's
  // natural try-scoped binding) so the catch block below can still attach
  // it to a runConversationTurn failure's clarification row -- it stays
  // undefined only if resolveActiveConversation itself never got to run.
  let conversationId: string | undefined;
  try {
    transcript =
      "transcript" in input ? input.transcript : await deps.transcribe(input.audio, input.mimetype);
    const { error: transcriptError } = await supabase.from("voice_sessions").update({ transcript }).eq("id", sessionId).eq("user_id", userId);
    if (transcriptError) throw transcriptError;

    // Deterministic guard, checked before the paid model call: silence (or
    // a transcript Deepgram couldn't get anything from) must always read
    // back as "I didn't catch that," never depend on the LLM's own
    // judgment of an empty/blank string — that's what previously let a
    // silent capture get misclassified as a real query (e.g.
    // "upcoming_schedule") and read back a full answer instead of asking
    // the user to repeat themselves. Hesitation sounds ("um... hmm") count
    // as silence here too, and are stripped from a real command so the
    // model only ever sees the words (the raw transcript above is what gets
    // persisted, for diagnostics).
    spoken = stripSpokenFillers(transcript);
    if (spoken.length === 0) {
      return respondWithClarification(supabase, userId, sessionId, "I didn't catch that — could you try again?", {
        resolved_intent: null,
        confidence_score: null,
        query_kind: null,
        schedule_time_window: null,
        error_message: null,
      });
    }

    // Conversations are scoped per user account (2a) and the core may
    // itself close/replace the active one mid-turn (the start_new_conversation
    // tool) -- always persist outcome.conversationId, not the id this call
    // started with, or the very turn that triggered a reset would file
    // itself under the now-closed conversation and corrupt the next turn's
    // history lookup.
    ({ conversationId } = await resolveActiveConversation(supabase, userId));
    // Non-null: just assigned above -- TS can't narrow a `let` captured by
    // the nested closure below, since it can't prove nothing reassigns it
    // before the closure runs (it doesn't).
    const activeConversationId = conversationId!;
    outcome = await (deps.runConversationTurn ?? runConversationTurn)(supabase, userId, spoken, activeConversationId, deps.page);
  } catch (error) {
    // Previously discarded entirely -- a failed turn left resolved_intent/
    // confidence_score both NULL with no way to tell why from the DB.
    // console.error matches this codebase's established server-side error
    // logging convention (see src/lib/api/response.ts, src/lib/voice/
    // elevenlabs.ts, etc. -- no dedicated logger module exists).
    console.error("intakeVoiceTurn: transcribe/runConversationTurn failed", error);
    const errorMessage = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    return respondWithClarification(
      supabase,
      userId,
      sessionId,
      "Sorry, I had trouble processing that — could you try again?",
      {
        resolved_intent: null,
        confidence_score: null,
        query_kind: null,
        schedule_time_window: null,
        error_message: errorMessage,
      },
      conversationId,
    );
  }

  // SPEC-VOICE-006: persist the draft this turn produced (save_mutation_draft
  // fired) or clear one that existed before this turn (any other outcome —
  // a plain answer or a completed propose_mutation both mean the earlier
  // draft is either superseded or resolved). Uses outcome.conversationId,
  // not the id this call started with, for the same reason every other
  // conversation-scoped write below does.
  await setDraftMutation(
    supabase,
    userId,
    outcome.conversationId,
    outcome.kind === "answer" ? (outcome.draftMutation ?? null) : null,
  );

  if (outcome.kind === "answer") {
    // query_kind/schedule_time_window stay null for every new row going
    // forward — routing responsibility moved to conversation-core.ts's own
    // tool-calling loop, so there's no longer a pre-classified query kind to
    // record here. The columns stay in the schema, diagnostic-only, per
    // 0022_voice_session_diagnostics.sql's own framing. resolved_intent/
    // confidence_score also stay null: a plain answer no longer carries a
    // numeric confidence the way a mutation proposal does.
    await transition(supabase, userId, sessionId, "Transcribing", "intent_resolved_high_confidence", {
      resolved_intent: null,
      confidence_score: null,
    });
    await transition(supabase, userId, sessionId, "IntentResolved", "read_only_query_resolved", {});
    // Mirrors confirmVoiceSession's execution try/catch: a failure writing
    // this specific transition must still land the session in Responding
    // via execution_failed rather than leaving it stuck in Executing until
    // the 24h retention sweep (code-review finding). This is purely a
    // DB-write boundary now, not a model-call boundary — the model call
    // itself already succeeded by this point (its own failures are handled
    // by the outer try/catch above).
    try {
      await transition(supabase, userId, sessionId, "Executing", "execution_completed", {
        ended_at: new Date().toISOString(),
        conversation_id: outcome.conversationId,
        response_message: outcome.message,
      });
    } catch (writeError) {
      await transition(supabase, userId, sessionId, "Executing", "execution_failed", {
        ended_at: new Date().toISOString(),
      }).catch(() => {});
      throw writeError;
    }
    return {
      sessionId,
      state: "Responding",
      message: outcome.message,
      executed: true,
      data: outcome.message,
      citations: outcome.citations,
      extractionLabel: outcome.extractionLabel,
      needsFollowUp: outcome.needsFollowUp,
      ...(outcome.usedPersonalizationSuggestions ? { queryKind: "personalization_suggestions" as const } : {}),
    };
  }

  // outcome.kind === "mutation_proposal" from here down. The confidence bar
  // gates only this branch — a plain answer always proceeds regardless of
  // confidence (per the "fully conversational" decision, unchanged by the
  // merge). outcome.confidence is still persisted to confidence_score
  // below either way, for diagnostics.
  if (!meetsConfidenceBar(outcome.confidence)) {
    return respondWithClarification(
      supabase,
      userId,
      sessionId,
      `I'm not sure I understood — could you rephrase that? (heard: "${spoken}")`,
      {
        resolved_intent: outcome.summary,
        confidence_score: outcome.confidence,
        query_kind: null,
        schedule_time_window: null,
        error_message: null,
      },
      outcome.conversationId,
    );
  }

  if (!(await mayProposeOutcome(supabase, userId, outcome))) {
    return respondWithClarification(
      supabase,
      userId,
      sessionId,
      NO_ACCESS_CHANGE_MESSAGE,
      { resolved_intent: outcome.summary, confidence_score: outcome.confidence, query_kind: null, schedule_time_window: null, error_message: null },
      outcome.conversationId,
    );
  }

  const message = await advanceProposalToAwaitingConfirmation(supabase, userId, sessionId, outcome);
  return { sessionId, state: "AwaitingConfirmation", message };
}

type MutationProposalOutcome = Extract<ConversationTurnOutcome, { kind: "mutation_proposal" }>;

/** The one gate on creating a proposal: the first step and every queued one must be allowed (see voice/access-gate.ts). */
async function mayProposeOutcome(supabase: SupabaseClient<Database>, userId: string, outcome: MutationProposalOutcome): Promise<boolean> {
  const access = await loadArthurAccess(supabase, userId);
  return mayProposeAll(access, [outcome.mutation, ...outcome.queuedSteps.map((step) => step.mutation)]);
}

/**
 * Takes a session sitting in Transcribing with a proposal that already met
 * the confidence bar, and walks it to AwaitingConfirmation: records the
 * resolved intent, discloses a course delete's cascade, stores the pending
 * mutation with its pre-arm expiry, and queues any additional steps. Returns
 * the message to speak. Shared by the press-to-talk turn (intakeVoiceTurnInner)
 * and the Realtime call path (proposeMutationForCall) so the two can never
 * drift apart on what "proposed" means.
 */
async function advanceProposalToAwaitingConfirmation(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
  outcome: MutationProposalOutcome,
): Promise<string> {
  await transition(supabase, userId, sessionId, "Transcribing", "intent_resolved_high_confidence", {
    resolved_intent: outcome.summary,
    confidence_score: outcome.confidence,
  });

  const mutation = outcome.mutation;
  let message = outcome.summary;
  // SPEC-VOICE-005 AC-8/NC-VOICE-006, Tracked debt: disclose the cascade
  // scope in the prompt itself, before the user confirms — not just in the
  // post-execution result cascadeDeleteCourse later reports.
  if (mutation.targetType === "course" && mutation.operation === "delete") {
    const preview = await previewCourseDeleteCascade(supabase, userId, mutation.targetId);
    message = `${outcome.summary} ${formatCascadeDisclosure(preview)}`;
  }

  await transition(supabase, userId, sessionId, "IntentResolved", "mutating_action_resolved", {
    pending_mutation: mutation,
    expires_at: computeConfirmationPreArmExpiry(),
    // Production incident (2026-09-22): a mutation-proposal row never wrote
    // conversation_id at all, so confirmVoiceSession/declineVoiceSession/
    // expireVoiceSession below had nothing to attach a response_message to
    // later, and loadConversationHistory's `.eq("conversation_id", ...)`
    // filter would have excluded it anyway even if they had. That silently
    // erased every mutation turn from history the instant it was proposed —
    // including whatever plan the summary stated (e.g. "I'll add the other
    // days the same way once you confirm") — so a follow-up turn had zero
    // memory that the mutation was ever discussed, only the bare post-
    // mutation entity-context snapshot to go on. Attaching conversation_id
    // here (response_message is deliberately still left for whichever of
    // confirm/decline/expire below actually resolves this proposal) is what
    // lets that write land in the right conversation.
    conversation_id: outcome.conversationId,
  });
  // General multi-step command queue (Workstream C): persist every
  // additional, already-fully-resolved step this proposal's own
  // propose_mutation call queued up (additional_steps, tools.ts) so
  // confirmVoiceSession can pop and auto-propose them one at a time once
  // this first step is confirmed -- with no further LLM calls.
  await setQueuedSteps(supabase, userId, outcome.conversationId, outcome.queuedSteps.length > 0 ? outcome.queuedSteps : null);
  return message;
}

export type CallProposalResult =
  | { status: "awaiting_confirmation"; sessionId: string; message: string }
  /** Below the confidence bar: nothing was recorded; the caller should ask the user to rephrase. */
  | { status: "needs_rephrase"; summary: string }
  /** The user has not let the assistant make this change: nothing was recorded. */
  | { status: "no_access"; message: string };

/**
 * The Realtime call's equivalent of a press-to-talk turn's mutation-proposal
 * branch. A call has no per-turn voice_sessions row of its own, so this mints
 * one and walks it to AwaitingConfirmation exactly as intakeVoiceTurnInner
 * does (same confidence bar, same cascade disclosure, same pre-arm expiry and
 * queued steps). Confirmation is deliberately NOT done here: the user's yes
 * goes through confirmVoiceSession like any other turn.
 *
 * `heardTranscript` is what the user said, as transcribed by the call; it is
 * stored the same way a press-to-talk transcript is.
 */
export async function proposeMutationForCall(
  supabase: SupabaseClient<Database>,
  userId: string,
  outcome: MutationProposalOutcome,
  heardTranscript: string | null,
): Promise<CallProposalResult> {
  if (!meetsConfidenceBar(outcome.confidence)) return { status: "needs_rephrase", summary: outcome.summary };
  if (!(await mayProposeOutcome(supabase, userId, outcome))) return { status: "no_access", message: NO_ACCESS_CHANGE_MESSAGE };

  const { data: created, error: insertError } = await supabase.from("voice_sessions").insert({ user_id: userId }).select("id, state").single();
  if (insertError) throw insertError;
  const sessionId = created.id;

  await transition(supabase, userId, sessionId, created.state, "user_initiates_capture", {});
  await transition(supabase, userId, sessionId, "Listening", "capture_ends", { transcript: heardTranscript ?? "(voice call)" });

  const message = await advanceProposalToAwaitingConfirmation(supabase, userId, sessionId, outcome);
  return { status: "awaiting_confirmation", sessionId, message };
}

export interface VoiceConfirmResult {
  executed: boolean;
  result: MutationExecutionResult;
  /**
   * Set when this confirm popped a queued step (Workstream C's general
   * multi-step command queue) and successfully minted a fresh
   * AwaitingConfirmation session for it -- the client applies this exactly
   * like a brand-new turn's own AwaitingConfirmation result. Null when the
   * queue was empty/absent, OR when minting the next step failed (logged
   * server-side; the mutation that already succeeded here is never masked
   * or rolled back by that failure).
   */
  next: { sessionId: string; message: string } | null;
}

/**
 * Pops the head of the conversation's queued-steps list (if any) and mints a
 * fresh voice_sessions row already in AwaitingConfirmation for it, walking
 * the exact same event sequence intakeVoiceTurnInner uses for a brand-new
 * mutation proposal -- confidence_score 1 since this step was already fully
 * resolved (and its confidence already accepted) by the ORIGINAL
 * propose_mutation call that produced the whole queue. Writes the reduced
 * tail back via setQueuedSteps (or clears it to null once empty). Never
 * throws -- a failure here must never mask or roll back the mutation that
 * already succeeded in confirmVoiceSession above it, so every caller treats
 * this as best-effort and falls back to `next: null`.
 */
async function mintNextQueuedStep(
  supabase: SupabaseClient<Database>,
  userId: string,
  conversationId: string,
): Promise<{ sessionId: string; message: string } | null> {
  const queue = await loadQueuedSteps(supabase, userId, conversationId);
  if (queue.length === 0) return null;
  const [head, ...rest] = queue;
  if (!mayProposeAll(await loadArthurAccess(supabase, userId), [head.mutation])) {
    await setQueuedSteps(supabase, userId, conversationId, null);
    return null;
  }

  const { data: created, error: insertError } = await supabase
    .from("voice_sessions")
    .insert({ user_id: userId })
    .select("id, state")
    .single();
  if (insertError) throw insertError;
  const sessionId = created.id;

  await transition(supabase, userId, sessionId, created.state, "user_initiates_capture", {});
  await transition(supabase, userId, sessionId, "Listening", "capture_ends", {
    transcript: "(auto-continuing a multi-step command)",
  });
  await transition(supabase, userId, sessionId, "Transcribing", "intent_resolved_high_confidence", {
    resolved_intent: head.summary,
    confidence_score: 1,
  });
  await transition(supabase, userId, sessionId, "IntentResolved", "mutating_action_resolved", {
    pending_mutation: head.mutation,
    expires_at: computeConfirmationPreArmExpiry(),
    conversation_id: conversationId,
  });

  await setQueuedSteps(supabase, userId, conversationId, rest.length > 0 ? rest : null);
  return { sessionId, message: head.summary };
}

/**
 * A Deadline/Task/Event create that was proposed from an email-triage item
 * carries that item's id; once the create has succeeded the item is handled.
 * Best-effort: the create above already went through, so a failure here is
 * logged and never masks that success (the item just stays open until
 * dismissed or expired).
 */
export async function markTriageItemActed(
  supabase: SupabaseClient<Database>,
  userId: string,
  mutation: PendingMutation,
): Promise<void> {
  if (!("triageItemId" in mutation) || !mutation.triageItemId) return;
  try {
    await setTriageItemStatus(supabase, userId, mutation.triageItemId, "acted");
  } catch (error) {
    console.error("confirmVoiceSession: failed to mark the email triage item acted", error);
  }
}

/**
 * SPEC-API-005 AC-6/AC-9, SPEC-VOICE-005 AC-7, NC-VOICE-005: executes
 * exactly the persisted pending_mutation, only from AwaitingConfirmation and
 * only before expires_at.
 */
export async function confirmVoiceSession(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
): Promise<VoiceConfirmResult> {
  const { data: session, error } = await supabase
    .from("voice_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!session) throw new VoiceSessionNotFoundError();
  if (session.state !== "AwaitingConfirmation") {
    throw new VoiceSessionInvalidStateError(`Cannot confirm from state "${session.state}"`);
  }

  if (!session.expires_at || isConfirmationExpired(session.expires_at)) {
    // Best-effort: a concurrent request may have already moved this session
    // on (e.g. also observed it as expired, or a racing decline), in which
    // case this CAS'd transition throws because fromState no longer matches
    // — that's fine, the outcome we report here is "expired" either way.
    await transition(supabase, userId, sessionId, "AwaitingConfirmation", "confirmation_window_expired", {
      pending_mutation: null,
      ended_at: new Date().toISOString(),
      response_message: `${session.resolved_intent} (Expired — no confirmation heard in time.)`,
    }).catch(() => {});
    // Same "a timeout must not keep auto-proposing further steps" rule as
    // declineVoiceSession/expireVoiceSession below -- this is the third and
    // last place an AwaitingConfirmation session can lapse unanswered.
    if (session.conversation_id) await setQueuedSteps(supabase, userId, session.conversation_id, null).catch(() => {});
    throw new VoiceSessionExpiredError();
  }

  // The CAS in transition() (`.eq("state", fromState)`) is what actually
  // prevents double-execution: only one of two concurrent confirm requests
  // can win this specific UPDATE (matching state = AwaitingConfirmation);
  // the loser throws VoiceSessionInvalidStateError instead of both reaching
  // executePendingMutation below (review finding — was previously a bare
  // UPDATE with no state predicate or affected-row check).
  // Access may have been taken away while the question was waiting.
  if (!mayProposeAll(await loadArthurAccess(supabase, userId), [session.pending_mutation as PendingMutation])) {
    await declineVoiceSession(supabase, userId, sessionId);
    throw new VoiceSessionInvalidStateError(NO_ACCESS_CHANGE_MESSAGE);
  }

  await transition(supabase, userId, sessionId, "AwaitingConfirmation", "user_confirms", {});
  try {
    const pendingMutation = session.pending_mutation as PendingMutation;
    const result = await executePendingMutation(supabase, userId, pendingMutation);
    await markTriageItemActed(supabase, userId, pendingMutation);
    await recordActivity(supabase, userId, "change", result.summary);
    await transition(supabase, userId, sessionId, "Executing", "execution_completed", {
      pending_mutation: null,
      ended_at: new Date().toISOString(),
      // Restores this turn to loadConversationHistory (see the
      // conversation_id comment above): `resolved_intent` already holds the
      // full spoken proposal, including any multi-step plan it stated
      // ("I'll add the other days the same way once you confirm") -- kept
      // verbatim rather than replaced by result.summary's terser "Created
      // appointment ..." so a follow-up turn can still see that plan, with
      // the outcome appended so it also knows this one actually went through.
      response_message: `${session.resolved_intent} (Done — ${result.summary})`,
    });
    // General multi-step command queue (Workstream C): auto-propose the
    // next queued step, if any, with no further LLM calls. Best-effort --
    // this mutation already succeeded above, and a failure minting the next
    // step must never mask or roll back that success.
    let next: { sessionId: string; message: string } | null = null;
    if (session.conversation_id) {
      try {
        next = await mintNextQueuedStep(supabase, userId, session.conversation_id);
      } catch (chainError) {
        console.error("confirmVoiceSession: failed to mint the next queued step", chainError);
      }
    }
    return { executed: true, result, next };
  } catch (executionError) {
    // Architect-review finding: keep pending_mutation on a failed execution
    // (unlike the success/decline/expiry paths, which correctly clear it) —
    // it's the only record of what was attempted if a partially-applied
    // multi-step mutation needs reconciling later. Best-effort cleanup: if
    // this transition itself throws, surface the original executionError,
    // not the cleanup failure.
    await transition(supabase, userId, sessionId, "Executing", "execution_failed", {
      ended_at: new Date().toISOString(),
    }).catch(() => {});
    throw executionError;
  }
}

/** SPEC-VOICE-005 AC-5: declines and clears the pending_mutation without executing it. */
export async function declineVoiceSession(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
): Promise<{ message: string }> {
  const { data: session, error } = await supabase
    .from("voice_sessions")
    .select("id, state, resolved_intent, conversation_id")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!session) throw new VoiceSessionNotFoundError();
  if (session.state !== "AwaitingConfirmation") {
    throw new VoiceSessionInvalidStateError(`Cannot decline from state "${session.state}"`);
  }

  const message = "Okay, I won't do that.";
  await transition(supabase, userId, sessionId, "AwaitingConfirmation", "user_declines", {
    pending_mutation: null,
    ended_at: new Date().toISOString(),
    // See the conversation_id/response_message comments above (proposal +
    // confirm) -- a declined mutation needs the same visibility, so a later
    // turn knows this specific plan was proposed and rejected rather than
    // having no memory of it at all.
    response_message: `${session.resolved_intent} (Declined — you said no.)`,
  });
  // A decline aborts the rest of the multi-step command queue, if any --
  // must not keep auto-proposing further steps after the user said no.
  if (session.conversation_id) await setQueuedSteps(supabase, userId, session.conversation_id, null);
  return { message };
}

/**
 * Starts the real confirmation window: called by ConfirmationBar once the
 * prompt has finished being spoken (or immediately for a text-mode turn),
 * so the user's confirmation window isn't spent while the assistant is still
 * talking. Takes a service-role client because
 * guard_voice_session_state (0005) rejects an end-user write to expires_at
 * that doesn't come with a state change; ownership is instead enforced by
 * the user_id predicate on every read and write here, with `userId` from
 * the authenticated route context.
 *
 * Only ever shortens expires_at (pre-arm expiry -> now + CONFIRMATION_WINDOW_SECONDS), so
 * calling it repeatedly can't stretch a confirmation past its first armed
 * deadline, and it never revives a window that already lapsed. Resolves
 * { armed: false } for a session that already moved on or lapsed -- an
 * expected race, same as expireVoiceSession -- and { armed: true } when
 * the session is awaiting an answer inside a live window.
 */
export async function armVoiceConfirmation(
  serviceSupabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
): Promise<{ armed: boolean }> {
  const { data: session, error } = await serviceSupabase
    .from("voice_sessions")
    .select("id, state, expires_at")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!session) throw new VoiceSessionNotFoundError();
  if (session.state !== "AwaitingConfirmation" || !session.expires_at || isConfirmationExpired(session.expires_at)) {
    return { armed: false };
  }

  const armedExpiry = computeConfirmationExpiry();
  if (new Date(armedExpiry).getTime() >= new Date(session.expires_at).getTime()) return { armed: true };

  // CAS on the exact expires_at just read: a concurrent arm/confirm/expire
  // that moved the session on makes this match 0 rows rather than
  // overwriting it.
  const { data: updated, error: updateError } = await serviceSupabase
    .from("voice_sessions")
    .update({ expires_at: armedExpiry })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("state", "AwaitingConfirmation")
    .eq("expires_at", session.expires_at)
    .select("id")
    .maybeSingle();
  if (updateError) throw updateError;
  return { armed: updated !== null };
}

/**
 * Proactively records that ConfirmationBar's own client-side countdown
 * lapsed with no reply -- distinct from confirmVoiceSession's lazy
 * expiry check (which only ever runs if a late confirm/decline call
 * happens to arrive). Without this, a session the user simply never
 * answers sits in AwaitingConfirmation with a stale pending_mutation until
 * the 24h retention sweep, and the diagnostic record
 * (0022_voice_session_diagnostics.sql) misleadingly shows it as still
 * pending rather than expired.
 *
 * Never throws for a session that already moved on by the time this
 * arrives (confirmed, declined, or already expired by another caller) --
 * that's an expected race against exactly the things this guards, not a
 * caller error, so it resolves { expired: false } instead.
 */
export async function expireVoiceSession(
  supabase: SupabaseClient<Database>,
  userId: string,
  sessionId: string,
): Promise<{ expired: boolean }> {
  const { data: session, error } = await supabase
    .from("voice_sessions")
    .select("id, state, resolved_intent, conversation_id")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!session) throw new VoiceSessionNotFoundError();
  if (session.state !== "AwaitingConfirmation") return { expired: false };

  try {
    await transition(supabase, userId, sessionId, "AwaitingConfirmation", "confirmation_window_expired", {
      pending_mutation: null,
      ended_at: new Date().toISOString(),
      // See the conversation_id/response_message comments above (proposal +
      // confirm/decline) -- an unanswered mutation needs the same
      // visibility, so a later turn knows this specific plan was proposed
      // and never actually confirmed, rather than having no memory of it.
      response_message: `${session.resolved_intent} (Expired — no confirmation heard in time.)`,
    });
    // An unanswered confirmation aborts the rest of the multi-step command
    // queue, same as an explicit decline -- see declineVoiceSession above.
    if (session.conversation_id) await setQueuedSteps(supabase, userId, session.conversation_id, null);
    return { expired: true };
  } catch (transitionError) {
    if (transitionError instanceof VoiceSessionInvalidStateError) return { expired: false };
    throw transitionError;
  }
}
