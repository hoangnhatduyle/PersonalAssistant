"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { useCall } from "@/components/assistant/RealtimeCallProvider";
import { markCallHandled } from "@/lib/arthur-calls/pending";
import { ASSISTANT_NAME } from "@/lib/brand";
import { apiFetch } from "@/lib/http/client";
import { startRingtone, type Ringtone } from "@/lib/voice/ringtone";

const STILL_RINGING_MS = 10 * 60_000;
const ROUND = "h-20 w-20 rounded-full text-sm font-semibold outline-offset-4";

type Props = {
  /** When the alerts began, in epoch milliseconds. */
  sentAt: number;
  /** Opened from the missed-call alert. */
  missed: boolean;
  urgent: boolean;
  /** A real call's record and reason; both absent for a test. */
  callId?: string;
  reason?: string;
};

/** The screen an alert opens. Nothing is spent until Answer is tapped. */
export function IncomingCall({ sentAt, missed, urgent, callId, reason }: Props) {
  const router = useRouter();
  const { answer: startAnswering } = useCall();
  const [isLate] = useState(() => missed || Date.now() - sentAt > STILL_RINGING_MS);
  const [isSilenced, setSilenced] = useState(false);
  const ringtone = useRef<Ringtone | null>(null);

  const stop = () => {
    ringtone.current?.stop();
    ringtone.current = null;
  };
  const ring = () => {
    stop();
    const next = startRingtone(urgent);
    ringtone.current = next;
    void next.started.then((started) => {
      if (ringtone.current === next) setSilenced(!started);
    });
  };

  useEffect(() => {
    if (!isLate) {
      ring();
      // If this fails the alerts simply carry on.
      void apiFetch("/api/arthur/calls/ack", { method: "POST" }).catch(() => undefined);
    }
    return stop;
    // Ring once for this screen; `ring` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLate]);

  // The record is for history: failing to write it must not get in the way.
  const report = (status: "answered" | "declined") => {
    if (callId) void apiFetch(`/api/arthur/calls/${callId}`, { method: "PATCH", body: { status } }).catch(() => undefined);
  };

  const answer = () => {
    stop();
    markCallHandled(sentAt);
    startAnswering(callId);
    report("answered");
    router.replace("/");
  };
  const decline = () => {
    stop();
    markCallHandled(sentAt);
    report("declined");
    router.replace("/");
  };

  return (
    <div
      role="dialog"
      aria-label={`${isLate ? "Missed" : "Incoming"} call from ${ASSISTANT_NAME}`}
      className={`incoming-call fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 px-6 text-center ${urgent ? "incoming-call-urgent" : ""} ${isLate ? "" : "incoming-call-ringing"}`}
      // Browsers play sound only after a tap inside the app, so any tap counts.
      onClick={isSilenced ? ring : undefined}
    >
      <p className="incoming-call-tag rounded-full border px-3 py-1 font-display text-xs font-semibold uppercase tracking-[0.2em]">
        {isLate ? "Missed call" : urgent ? "Urgent" : "Incoming call"}
      </p>
      <div className="relative my-4">
        {!isLate && <span aria-hidden="true" className="incoming-call-pulse call-ring absolute inset-0 rounded-full border-2" />}
        <ArthurPortrait size="lg" />
      </div>
      <h1 className="font-display text-3xl font-semibold text-text-primary">{ASSISTANT_NAME}</h1>
      <p className="max-w-xs text-text-secondary">{reason ?? "This is your test call, sir."}</p>
      {isSilenced && <p className="text-xs text-text-secondary/70">Tap for sound</p>}
      <div className="mt-6 flex gap-14">
        <button
          type="button"
          className={`${ROUND} bg-status-urgent text-white`}
          onClick={(event) => {
            event.stopPropagation();
            decline();
          }}
        >
          Not now
        </button>
        <button
          type="button"
          className={`${ROUND} bg-accent-teal text-bg-void`}
          onClick={(event) => {
            event.stopPropagation();
            answer();
          }}
        >
          {isLate ? "Call back" : "Answer"}
        </button>
      </div>
    </div>
  );
}
