"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { FormEvent, ReactNode, Ref } from "react";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { TranscriptBubble } from "@/components/assistant/TranscriptBubble";
import { AssistantResponse } from "@/components/assistant/AssistantResponse";
import { ConfirmationBar } from "@/components/assistant/ConfirmationBar";
import { useVoiceCapture, type VoiceTurnOrigin } from "@/components/assistant/VoiceCaptureProvider";
import { useIsInCall } from "@/components/assistant/RealtimeCallProvider";
import { ApiError } from "@/lib/http/client";
import { useVoiceTurn, type VoiceTurnClientInput } from "@/hooks/useVoiceTurn";
import { useSpeakVoiceResponse } from "@/hooks/useSpeakVoiceResponse";
import { useResetVoiceConversation } from "@/hooks/useResetVoiceConversation";
import { useAutoStopRecorder } from "@/hooks/useAutoStopRecorder";
import { onPlaybackStart, unlockAudioPlayback, stopPlayback } from "@/lib/voice/play-audio";
import { startThinkingSound, stopThinkingSound } from "@/lib/voice/thinking-sound";
import { MIC_ARM_SETTLE_MS } from "@/lib/voice/constants";
import { useSettings } from "@/hooks/useSettings";
import { usePersonalizationSuggestions } from "@/hooks/usePersonalizationSuggestions";
import { useReviewSuggestionsAloud } from "@/hooks/useReviewSuggestionsAloud";

type LocalStatus = "idle" | "listening" | "transcribing";
type MicVisualState = LocalStatus | "speaking";

/** What Arthur's bar and sheet may ask of the channel they hold. */
export interface CaptureChannelHandle {
  /** Starts listening, or finishes if already listening. Call straight from a tap (iOS audio). */
  toggleMic: () => void;
  /** Sends a typed request, as if written in the box. Ignored while a turn is in progress. */
  ask: (text: string) => void;
  /** Drops any recording and silences any reply: the sheet is being put away. */
  dismiss: () => void;
}

type Props = {
  ref?: Ref<CaptureChannelHandle>;
  compact?: boolean;
  /** The left panel's narrow column: the reply above, the box, Send and mic along the foot. */
  panel?: boolean;
  /** Shown under the latest reply in the panel layout, until a change is waiting for an answer. */
  intro?: ReactNode;
  /** Extra buttons beside the mic in the panel layout (the call button). */
  actions?: ReactNode;
  /** Driving Mode's oversized mic — bigger touch target and text, same behavior. Mutually exclusive with `compact`. */
  large?: boolean;
};

// listening's teal (not red) matches this app's existing "listening"
// semantic elsewhere -- TranscriptBubble's dot, ConfirmationBar's
// "Listening for yes or no…" text.
const MIC_STATE_CLASSES: Record<MicVisualState, string> = {
  idle: "border-accent-indigo/50 bg-accent-indigo/10 text-accent-indigo hover:bg-accent-indigo/20",
  listening: "animate-mic-listening border-accent-teal/60 bg-accent-teal/10 text-accent-teal",
  transcribing: "border-accent-indigo/70 bg-accent-indigo/15 text-accent-indigo cursor-progress",
  speaking: "animate-mic-speaking border-accent-indigo bg-accent-indigo/20 text-accent-indigo",
};

export function MicIcon({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className={className} aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  );
}

function NewConversationIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4" aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 15-6.7M21 12a9 9 0 0 1-15 6.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17 3v5h-5M7 21v-5h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

const GENERIC_MIC_ERROR = "Microphone access is unavailable — try the text field instead";
const DENIED_MIC_ERROR = "Microphone access is blocked — check Settings > Arthur > Microphone on your device";

/**
 * Distinguishes a hard permission denial from any other getUserMedia
 * failure (transient hardware error, no device, etc.) so the toast can
 * point at Settings only when that's actually the fix. Not every browser
 * implements querying the "microphone" permission name, so this is
 * best-effort — unsupported or erroring falls back to the generic message.
 */
async function describeMicrophoneAccessError(): Promise<string> {
  try {
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    if (status.state === "denied") return DENIED_MIC_ERROR;
  } catch {
    // Unsupported in this browser — fall through to the generic message.
  }
  return GENERIC_MIC_ERROR;
}

/**
 * Tap-to-talk (auto-stops on silence — see useAutoStopRecorder) and a
 * text-fallback input both post through the same useVoiceTurn() call — the
 * server can't tell them apart and doesn't need to. `compact` is used
 * inside Arthur's sheet (components/arthur/ArthurSheet.tsx), sharing this
 * same VoiceCaptureProvider context so a waiting change survives the sheet
 * being closed and reopened.
 */
export function CaptureChannel({ ref, compact = false, large = false, panel = false, intro, actions }: Props) {
  const { state, applyTurnResult } = useVoiceCapture();
  const { showToast } = useToast();
  const voiceTurn = useVoiceTurn();
  const { data: settings } = useSettings();
  const handsFree = settings?.hands_free_voice_enabled ?? false;
  // Single owner of the speak mutation for this CaptureChannel instance —
  // architect-review finding: ConfirmationBar previously instantiated its
  // own useSpeakVoiceResponse(), so the Confirm/Decline speak call's
  // isPending lived on a hook instance that unmounts the moment
  // applyTurnResult() flips the shared state to "responded", desyncing it
  // from the "Speaking…"/Replay indicator AssistantResponse reads below.
  // Passing `speak` down as a prop keeps one mutation, and one isPending,
  // for every message this CaptureChannel instance ever speaks.
  const speakResponse = useSpeakVoiceResponse();
  const resetConversation = useResetVoiceConversation();
  const { refetch: refetchSuggestions } = usePersonalizationSuggestions({ status: ["pending"] });
  const reviewAloud = useReviewSuggestionsAloud();
  const [localStatus, setLocalStatus] = useState<LocalStatus>("idle");
  const [textInput, setTextInput] = useState("");
  // The sessionId whose AwaitingConfirmation prompt has finished being
  // spoken — the earliest moment ConfirmationBar may safely start listening
  // for a spoken yes/no without talking over itself. Keyed by sessionId
  // (not a plain boolean) because a multi-step command queue (Workstream C)
  // can chain straight from one AwaitingConfirmation session to the next
  // without status ever leaving "awaiting-confirmation" in between — a
  // leftover boolean would misfire "ready" on the very first render of the
  // next step. Reset at the top of every new submitTurn so a fresh turn
  // never inherits a stale "ready" signal.
  const [confirmationReadySessionId, setConfirmationReadySessionId] = useState<string | null>(null);
  // Guards the awaiting-confirmation effect below against speaking the same
  // session's prompt twice (e.g. a dev-mode double-invoke) — set the moment
  // that effect commits to speaking a given sessionId's prompt, independent
  // of confirmationReadySessionId (which is only set once speech finishes).
  const spokenConfirmationSessionIdRef = useRef<string | null>(null);

  // useAutoStopRecorder's `start` (below) and speakAndMaybeResume (here)
  // reference each other — speakAndMaybeResume re-arms the mic after
  // speaking, and the recorder's onComplete submits a turn that may itself
  // call speakAndMaybeResume again. A ref breaks the circular declaration
  // order (the recorder must be constructed after submitTurn exists, but
  // speakAndMaybeResume needs to call the recorder's `start`).
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});

  // Ends the ambient "thinking" loop (if one is running) the instant any
  // real speech audio takes over — covers every speak call below, including
  // ones inside useReviewSuggestionsAloud that this component doesn't
  // invoke directly.
  useEffect(() => onPlaybackStart(stopThinkingSound), []);

  /**
   * Speaks text aloud and optionally re-arms the mic for hands-free.
   * Re-arm only happens when `shouldResume` is true AND audio actually
   * played (mobile autoplay blocks silently resolve with played=false).
   */
  const speakAndMaybeResume = useCallback(
    async (text: string, shouldResume = false) => {
      let played = false;
      try {
        const result = await speakResponse.mutateAsync(text);
        played = result?.played ?? false;
      } catch {
        // Toast already surfaced by useSpeakVoiceResponse's onError.
      } finally {
        // Fallback for this fire-and-forget path (see submitTurn below): if
        // speech failed before ever reaching play(), onPlaybackStart never
        // fired to stop the thinking sound started for this turn. A no-op
        // otherwise.
        stopThinkingSound();
      }
      if (handsFree && shouldResume && played) {
        // MIC_ARM_SETTLE_MS: audio.onended (inside speakResponse.mutateAsync
        // above) is a digital completion signal, not proof the room has
        // actually gone quiet -- see that constant's own comment.
        await new Promise((resolve) => setTimeout(resolve, MIC_ARM_SETTLE_MS));
        void startRecordingRef.current();
      }
    },
    [speakResponse, handsFree],
  );

  const submitTurn = useCallback(
    async (input: VoiceTurnClientInput, origin: VoiceTurnOrigin) => {
      setLocalStatus("transcribing");
      setConfirmationReadySessionId(null);
      // Only a voice-originated turn ever triggers TTS (see below), so only
      // it gets the "thinking" ambience while STT/LLM/TTS-synthesis run.
      const isThinking = origin === "voice";
      if (isThinking) startThinkingSound();
      // Set for the fire-and-forget speakAndMaybeResume branch below, whose
      // own finally handles stopping the sound once *that* async work
      // settles — stopping it here in this function's finally would cut it
      // off immediately, before the TTS request it kicked off even
      // resolves.
      let deferThinkingSoundStop = false;
      try {
        const result = await voiceTurn.mutateAsync(input);
        applyTurnResult(result, origin);
        // SPEC-API-010 NC-API-SPEAK-007: applyTurnResult above already
        // committed the text state, unaffected by whatever speech does
        // next. Only a voice-originated turn ever triggers TTS.
        if (origin === "voice") {
          if (result.state === "AwaitingConfirmation") {
            // The prompt itself is now spoken by the awaiting-confirmation
            // effect below, not here -- that effect is the one place that
            // correctly handles BOTH a fresh proposal (this path) and a
            // chain-minted next step (Workstream C's multi-step command
            // queue), which never goes through submitTurn at all since
            // ConfirmationBar applies it directly via applyTurnResult. This
            // branch only needs to keep the ambient "thinking" sound alive
            // until that effect's own TTS call actually starts (see this
            // function's own deferThinkingSoundStop comment above).
            deferThinkingSoundStop = true;
          } else if (result.queryKind === "personalization_suggestions") {
            let played = false;
            try {
              const speakResult = await speakResponse.mutateAsync(result.message);
              played = speakResult?.played ?? false;
            } catch {
              // Toast already surfaced by useSpeakVoiceResponse's onError.
            }
            if (handsFree) {
              const { data: fresh } = await refetchSuggestions();
              if (fresh && fresh.rows.length > 0) {
                await reviewAloud.start(fresh.rows);
              }
            }
            // Bug fix: this used to resume regardless of needsFollowUp, so a
            // purely informational summary ("You have 2 suggestions", no
            // suggestions to review, or hands-free voice off) reopened
            // the mic anyway -- the "hot mic" the confirmation-expiry feature
            // above now has to guard against. reviewAloud.start() above (when
            // it ran) already handled its own per-suggestion yes/no listening
            // independently; this resume is only about the general
            // conversation mic for a new, unrelated turn, so it follows the
            // same needsFollowUp gate as the plain-answer branch below.
            if (handsFree && played && result.needsFollowUp === true) void startRecordingRef.current();
          } else {
            deferThinkingSoundStop = true;
            void speakAndMaybeResume(result.message, result.needsFollowUp === true);
          }
        }
      } catch (error) {
        const tooMany = error instanceof ApiError && error.status === 429;
        showToast(tooMany ? "That is a lot of requests, sir. Give me a few minutes." : "Could not process that — try again", "error");
      } finally {
        setLocalStatus("idle");
        if (isThinking && !deferThinkingSoundStop) stopThinkingSound();
      }
    },
    [voiceTurn, applyTurnResult, showToast, speakResponse, speakAndMaybeResume, refetchSuggestions, reviewAloud, handsFree],
  );

  // Speaks a voice-origin AwaitingConfirmation prompt exactly once per
  // sessionId, then flips confirmationReadySessionId so ConfirmationBar
  // knows it's safe to start listening for a spoken yes/no. Watching `state`
  // itself (rather than being called inline from submitTurn) is what lets
  // this one effect correctly handle BOTH a fresh proposal AND a
  // chain-minted next step of a multi-step command queue (Workstream C) --
  // the latter reaches "awaiting-confirmation" via ConfirmationBar calling
  // applyTurnResult directly, never through submitTurn at all.
  useEffect(() => {
    if (state.status !== "awaiting-confirmation" || state.origin !== "voice") return;
    if (spokenConfirmationSessionIdRef.current === state.sessionId) return;
    spokenConfirmationSessionIdRef.current = state.sessionId;
    const sessionId = state.sessionId;
    let cancelled = false;
    // Appended only to the spoken form -- the model's summary reads
    // declaratively ("Marking X complete"), which a voice-only user can
    // easily mistake for something already done rather than a proposal
    // awaiting yes/no. The displayed message (already committed via
    // applyTurnResult) keeps the bare summary, since ConfirmationBar's
    // Confirm/Decline buttons make the pending state visually obvious there.
    (async () => {
      try {
        await speakResponse.mutateAsync(`${state.message} Say yes to confirm, or no to cancel.`);
      } catch {
        // Toast already surfaced by useSpeakVoiceResponse's onError.
      } finally {
        // Fallback for submitTurn's deferThinkingSoundStop path -- a no-op
        // once the "thinking" sound has already been stopped by onPlaybackStart.
        stopThinkingSound();
      }
      // MIC_ARM_SETTLE_MS: without this, a lingering echo/Bluetooth-output
      // tail past the digital "ended" event can satisfy ConfirmationBar's
      // own speech-then-silence detection before the user gets a word in,
      // producing a "Didn't catch a yes or no" that isn't about anything
      // the user actually said -- see that constant's own comment.
      await new Promise((resolve) => setTimeout(resolve, MIC_ARM_SETTLE_MS));
      if (!cancelled) setConfirmationReadySessionId(sessionId);
    })();
    return () => {
      cancelled = true;
    };
    // speakResponse is a fresh object every render (useSpeakVoiceResponse
    // spreads the mutation into a new literal each call, even though
    // .mutateAsync's own identity is stable) -- keeping it in this array
    // retriggers the effect the instant mutateAsync flips isPending (which
    // this same call causes), running this closure's own cleanup and
    // permanently voiding confirmationReadySessionId via the stale
    // `cancelled` flag before the in-flight speak call resolves. That left
    // voice confirmations stuck on "Reading that back…" forever with the
    // mic never arming (reported in production 2026-09-22) -- only a real
    // state transition (guarded by spokenConfirmationSessionIdRef above)
    // should restart this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // The recorder keeps the callback it started with. A recording begun the instant the sheet
  // opens would otherwise be submitted with the settings as they were before they loaded.
  const submitTurnRef = useRef(submitTurn);
  useEffect(() => {
    submitTurnRef.current = submitTurn;
  });

  const {
    status: recorderStatus,
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
  } = useAutoStopRecorder((blob) => {
    void submitTurnRef.current({ audio: blob, mimetype: blob.type || "audio/webm" }, "voice");
  });
  useEffect(() => {
    startRecordingRef.current = startRecording;
    // A reply still being spoken when this channel goes away must not reopen the mic.
    return () => {
      startRecordingRef.current = async () => {};
    };
  }, [startRecording]);

  // A call takes over the microphone and speaker: drop any recording or reply in progress the moment one starts.
  const inCall = useIsInCall();
  useEffect(() => {
    if (!inCall) return;
    cancelRecording();
    stopPlayback();
  }, [inCall, cancelRecording]);

  const handleMicClick = async () => {
    if (recorderStatus === "listening") {
      stopRecording();
      return;
    }
    unlockAudioPlayback();
    try {
      await startRecording();
    } catch {
      showToast(await describeMicrophoneAccessError(), "error");
    }
  };

  /**
   * "Stop talking/listening" -- distinct from the mic button's own tap-to-
   * finish (which gracefully submits whatever was said). Cancels an
   * in-progress recording without submitting it, and unconditionally
   * interrupts TTS playback (a harmless no-op if nothing is playing) --
   * covers the rare case of both being true at once.
   */
  const handleStopClick = () => {
    if (isRecording) cancelRecording();
    stopPlayback();
  };

  const handleTextSubmit = (event: FormEvent) => {
    event.preventDefault();
    const transcript = textInput.trim();
    if (!transcript) return;
    setTextInput("");
    void submitTurn({ transcript }, "text");
  };

  const isRecording = recorderStatus === "listening";
  const isBusy = localStatus !== "idle" || isRecording;

  useImperativeHandle(ref, () => ({
    toggleMic: () => {
      if (localStatus !== "transcribing" && !inCall) void handleMicClick();
    },
    ask: (text) => {
      if (!isBusy && !inCall) void submitTurn({ transcript: text }, "text");
    },
    dismiss: () => {
      cancelRecording();
      stopPlayback();
      stopThinkingSound();
    },
  }));
  const displayStatus: LocalStatus = isRecording ? "listening" : localStatus;
  // Reads speakResponse.isPending (already owned by this component, see
  // above) purely as an additional derived value -- no new data flow or
  // prop drilling, and no change to AssistantResponse's own isSpeaking/
  // onReplay contract (SPEC-API-010 gating stays exactly as-is).
  const micVisualState: MicVisualState = isRecording ? "listening" : speakResponse.isPending ? "speaking" : localStatus;

  const micButton = (
    <button
      type="button"
      aria-pressed={isRecording}
      aria-label="Tap to talk"
      disabled={localStatus === "transcribing" || inCall}
      onClick={handleMicClick}
      className={`relative flex items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${large ? "h-28 w-28" : panel ? "h-11 w-11 shrink-0" : "h-16 w-16"} ${MIC_STATE_CLASSES[micVisualState]}`}
    >
      {micVisualState === "transcribing" && (
        <span
          aria-hidden="true"
          className="animate-mic-transcribing-ring absolute inset-1 rounded-full border-2 border-transparent border-t-accent-indigo"
        />
      )}
      <MicIcon className={large ? "h-12 w-12" : panel ? "h-5 w-5" : "h-6 w-6"} />
    </button>
  );

  const resetButton = (
    <button
      type="button"
      aria-label="New conversation"
      title="New conversation"
      disabled={resetConversation.isPending}
      onClick={() => resetConversation.mutate()}
      className={`flex items-center justify-center rounded-full border border-panel-border text-text-secondary transition-colors hover:border-accent-indigo/50 hover:text-accent-indigo disabled:cursor-not-allowed disabled:opacity-50 ${large ? "h-11 w-11" : "h-8 w-8"}`}
    >
      <NewConversationIcon />
    </button>
  );

  const stopButton = (isRecording || speakResponse.isPending) && (
    <button
      type="button"
      aria-label="Stop"
      title="Stop"
      onClick={handleStopClick}
      className={`flex items-center justify-center rounded-full border border-status-urgent/50 bg-status-urgent/10 text-status-urgent transition-colors hover:bg-status-urgent/20 ${large ? "h-11 w-11" : "h-8 w-8"}`}
    >
      <StopIcon />
    </button>
  );

  const sendButton = (
    <Button
      type="submit"
      size={large ? "md" : "sm"}
      variant="secondary"
      disabled={isBusy || textInput.trim().length === 0}
      className={panel ? "h-11 flex-1 rounded-full" : `w-full ${large ? "py-5 text-xl" : "py-3 text-base"}`}
    >
      Send
    </Button>
  );

  const textForm = (
    <form onSubmit={handleTextSubmit} className="flex flex-col gap-2">
      <Textarea
        value={textInput}
        onChange={(event) => setTextInput(event.target.value)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={panel ? "Type to Arthur" : "Or type a request…"}
        disabled={isBusy}
        aria-label="Text fallback for voice capture"
        rows={panel ? 2 : compact ? 3 : 5}
        className={`w-full ${panel ? "resize-none" : "min-h-24 resize-y"} ${large ? "text-lg" : ""}`}
      />
      {panel ? (
        <div className="flex items-center gap-2">
          {sendButton}
          {micButton}
          {actions}
        </div>
      ) : (
        sendButton
      )}
    </form>
  );

  const results = (
    <>
      {state.status === "awaiting-confirmation" && (
        <ConfirmationBar
          // A chain-minted next step (Workstream C) never leaves
          // "awaiting-confirmation" status between steps, so a reused
          // component instance would silently carry over every one-time-
          // per-mount assumption inside ConfirmationBar itself (its
          // countdown effect, expiry effect, arm call, own yes/no
          // listener). Keying on sessionId forces a fresh mount per step.
          key={state.sessionId}
          sessionId={state.sessionId}
          message={state.message}
          origin={state.origin}
          onSpoken={speakAndMaybeResume}
          readyToListen={confirmationReadySessionId === state.sessionId && state.origin === "voice"}
        />
      )}
      {state.status === "responded" && (
        <AssistantResponse
          message={state.message}
          citations={state.citations}
          extractionLabel={state.extractionLabel}
          isSpeaking={state.origin === "voice" ? speakResponse.isPending : undefined}
          onReplay={state.origin === "voice" ? () => speakResponse.speak(state.message) : undefined}
        />
      )}
    </>
  );

  if (panel) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {results}
          {displayStatus !== "idle" && <TranscriptBubble status={displayStatus} />}
          {/* After the reply, so a short window shows what he said first. */}
          {state.status !== "awaiting-confirmation" && intro}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-text-secondary">
            {isRecording ? "Tap the mic to stop" : ""}
            {handsFree && !isRecording ? "Hands-free on" : ""}
          </p>
          <div className="flex gap-2">
            {resetButton}
            {stopButton}
          </div>
        </div>
        {textForm}
      </div>
    );
  }

  return (
    <GlassPanel
      variant={compact ? "default" : "raised"}
      className={`flex flex-col gap-4 ${compact ? "p-4" : large ? "p-8" : "p-6"}`}
    >
      <div className="flex flex-col items-center gap-3 py-2">
        <div className="relative flex items-center gap-2">
          {micButton}
          {resetButton}
          {stopButton}
        </div>
        <p className={large ? "text-lg text-text-secondary" : "text-xs text-text-secondary"}>
          {isRecording ? "Tap to stop" : "Tap to talk"}
          {handsFree && " · Hands-free on"}
        </p>
        {displayStatus !== "idle" && <TranscriptBubble status={displayStatus} />}
      </div>

      {textForm}

      {results}
    </GlassPanel>
  );
}
