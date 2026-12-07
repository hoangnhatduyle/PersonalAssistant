"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { useCall } from "@/components/assistant/RealtimeCallProvider";
import { Button } from "@/components/ui/Button";
import { useUserTimezone } from "@/hooks/useUserTimezone";
import { formatTodayEyebrow, pickTodayGreeting } from "@/lib/assistant/presence-lines";
import { ASSISTANT_NAME } from "@/lib/brand";

const subscribeNever = () => () => {};

/**
 * The top of Today: Arthur, a written greeting, the way to talk to him, and his
 * reports. It never starts anything by itself.
 */
export function ArthurPresence({ children }: { children?: ReactNode }) {
  const [showReports, setShowReports] = useState(false);
  const reportsId = useId();
  const timezone = useUserTimezone();
  const { start, setMinimized, inCall } = useCall();
  // The clock and zone are the device's: the server renders neutral wording, so hydration cannot disagree.
  const greeting = useSyncExternalStore(subscribeNever, () => pickTodayGreeting(new Date(), timezone), () => "Welcome, sir.");
  const today = useSyncExternalStore(subscribeNever, () => formatTodayEyebrow(new Date(), timezone), () => "Today");

  return (
    <section aria-labelledby="arthur-greeting" className="arthur-presence @container flex flex-col gap-5 rounded-panel border border-panel-border px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 flex-col items-center gap-5 text-center sm:flex-row sm:gap-6 sm:text-left">
          <ArthurPortrait size="md" working={inCall} className="m-2" />
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-widest text-accent-teal">{today}</p>
            <h1 id="arthur-greeting" className="mt-1.5 text-balance font-display text-xl font-semibold text-text-primary sm:text-2xl">
              {greeting}
            </h1>
          </div>
        </div>
        <Button className="w-full rounded-full px-6 py-3 sm:w-auto" onClick={inCall ? () => setMinimized(false) : start}>
          {inCall ? "Return to the call" : `Talk to ${ASSISTANT_NAME}`}
        </Button>
      </div>
      {children && (
        // The reports stay mounted while folded, so one with something waiting can still light the flag.
        <div className="group flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setShowReports((shown) => !shown)}
            aria-expanded={showReports}
            aria-controls={reportsId}
            className="flex min-h-11 items-center justify-between gap-3 rounded-panel border border-panel-border bg-panel px-4 py-2.5 text-left transition-colors hover:border-accent-teal/60"
          >
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono text-xs uppercase tracking-wide text-accent-teal">{ASSISTANT_NAME}&apos;s reports</span>
              <span className="hidden rounded-full bg-status-warn/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-status-warn group-has-[[data-attention]]:inline">
                Waiting for you
              </span>
              <span className="basis-full text-xs text-text-secondary">Briefing, weekly review and emails</span>
            </span>
            <span aria-hidden="true" className={`text-text-secondary transition-transform ${showReports ? "rotate-180" : ""}`}>
              ▾
            </span>
          </button>
          <div id={reportsId} hidden={!showReports} className={showReports ? "grid grid-cols-1 items-stretch gap-3 @xl:grid-cols-3" : undefined}>
            {children}
          </div>
        </div>
      )}
    </section>
  );
}
