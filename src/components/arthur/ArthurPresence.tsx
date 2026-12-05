"use client";

import { useSyncExternalStore } from "react";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { useCall } from "@/components/assistant/RealtimeCallProvider";
import { Button } from "@/components/ui/Button";
import { useUserTimezone } from "@/hooks/useUserTimezone";
import { formatTodayEyebrow, pickTodayGreeting } from "@/lib/assistant/presence-lines";
import { ASSISTANT_NAME } from "@/lib/brand";

const subscribeNever = () => () => {};

/** The top of Today: Arthur, a written greeting, and the way to talk to him. It never starts anything by itself. */
export function ArthurPresence() {
  const timezone = useUserTimezone();
  const { start, setMinimized, inCall } = useCall();
  // The clock and zone are the device's: the server renders neutral wording, so hydration cannot disagree.
  const greeting = useSyncExternalStore(subscribeNever, () => pickTodayGreeting(new Date(), timezone), () => "Welcome, sir.");
  const today = useSyncExternalStore(subscribeNever, () => formatTodayEyebrow(new Date(), timezone), () => "Today");

  return (
    <section aria-labelledby="arthur-greeting" className="arthur-presence flex flex-wrap items-center gap-x-8 gap-y-5 rounded-panel border border-panel-border px-5 py-6 sm:px-7">
      <div className="flex min-w-0 flex-1 basis-80 flex-col items-center gap-5 text-center sm:flex-row sm:gap-6 sm:text-left">
        <ArthurPortrait size="lg" working={inCall} className="m-2" />
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-widest text-accent-teal">{today}</p>
          <h1 id="arthur-greeting" className="mt-1.5 text-balance font-display text-2xl font-semibold text-text-primary sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">Say the word and I will go through it with you.</p>
        </div>
      </div>
      <Button className="w-full rounded-full px-6 py-3 sm:w-auto" onClick={inCall ? () => setMinimized(false) : start}>
        {inCall ? "Return to the call" : `Talk to ${ASSISTANT_NAME}`}
      </Button>
    </section>
  );
}
