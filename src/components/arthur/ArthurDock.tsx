"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { ArthurCallButton } from "@/components/arthur/ArthurCallButton";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { ArthurSuggestions } from "@/components/arthur/ArthurSuggestions";
import { DESKTOP_QUERY } from "@/components/arthur/desktop-query";
import { CaptureChannel, MicIcon, type CaptureChannelHandle } from "@/components/assistant/CaptureChannel";
import { useCall } from "@/components/assistant/RealtimeCallProvider";
import { Button } from "@/components/ui/Button";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { lookingLine, PAGE_PRESENTATION, pageContextFromPath } from "@/lib/assistant/page-context";
import { ASSISTANT_NAME } from "@/lib/brand";
import { unlockAudioPlayback } from "@/lib/voice/play-audio";

const CARD = "hidden flex-col gap-2.5 rounded-2xl border border-accent-teal/30 bg-gradient-to-br from-accent-teal/10 via-accent-indigo/5 to-transparent p-3 md:flex";

/**
 * Arthur at the foot of the left panel (desktop). He opens into the panel's
 * empty space rather than over the page, so he stays open from page to page.
 * Nothing runs until a button is pressed.
 */
export function ArthurDock() {
  const pathname = usePathname();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const { inCall, end } = useCall();
  const [wantsOpen, setWantsOpen] = useState(false);
  const channel = useRef<CaptureChannelHandle>(null);
  const section = useRef<HTMLElement>(null);
  const askButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  // A call takes the microphone: put him away for good, so he does not spring back when it ends.
  if (inCall && wantsOpen) setWantsOpen(false);
  const open = wantsOpen && isDesktop && !inCall;

  const page = pageContextFromPath(pathname);
  const presentation = page ? PAGE_PRESENTATION[page.kind] : null;
  const looking = lookingLine(pathname);

  const openToType = () => {
    flushSync(() => setWantsOpen(true));
    section.current?.querySelector("textarea")?.focus();
  };

  const openToSpeak = () => {
    unlockAudioPlayback();
    // Mounted within this tap, so the recording starts from the user's own gesture.
    flushSync(() => setWantsOpen(true));
    closeButton.current?.focus();
    channel.current?.toggleMic();
  };

  const close = () => {
    channel.current?.dismiss();
    flushSync(() => setWantsOpen(false));
    askButton.current?.focus();
  };

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };

  const heading = (
    <div className="min-w-0 flex-1">
      <p className="font-display text-sm font-semibold text-text-primary">{ASSISTANT_NAME}</p>
      <p className="text-xs leading-snug text-text-secondary">{inCall ? "On the line" : looking}</p>
    </div>
  );

  if (inCall) {
    return (
      <section aria-label={ASSISTANT_NAME} className={`${CARD} mt-auto shrink-0`}>
        <div className="flex items-center gap-3 pl-0.5 pt-0.5">
          <ArthurPortrait size="sm" working className="arthur-portrait-snug" />
          {heading}
        </div>
        <div className="flex gap-2">
          <ArthurCallButton />
          <Button variant="destructive" className="h-11 flex-1 rounded-full" onClick={end} aria-label="End call">
            End
          </Button>
        </div>
      </section>
    );
  }

  if (!open) {
    return (
      <section aria-label={ASSISTANT_NAME} className={`${CARD} mt-auto shrink-0`}>
        <div className="flex items-center gap-3 pl-0.5 pt-0.5">
          <ArthurPortrait size="sm" className="arthur-portrait-snug" />
          {heading}
        </div>
        <button
          ref={askButton}
          type="button"
          onClick={openToType}
          aria-label="Ask Arthur"
          className="w-full rounded-full border border-panel-border bg-bg-void px-4 py-2.5 text-left text-sm text-text-secondary transition-colors hover:border-accent-teal/60 hover:text-text-primary"
        >
          Ask Arthur…
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={openToSpeak}
            aria-label="Speak to Arthur"
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-panel-border bg-panel text-sm text-accent-indigo transition-colors hover:border-accent-indigo/60"
          >
            <MicIcon className="h-4 w-4" />
            Speak
          </button>
          <ArthurCallButton labelled />
        </div>
      </section>
    );
  }

  return (
    <section ref={section} aria-label={ASSISTANT_NAME} data-arthur-open onKeyDown={closeOnEscape} className={`${CARD} arthur-dock-open mt-2 min-h-[24rem] flex-1`}>
      <div className="flex items-center gap-3 pl-0.5 pt-0.5">
        <ArthurPortrait size="sm" className="arthur-portrait-snug" />
        {heading}
        <Button ref={closeButton} size="icon" variant="ghost" className="shrink-0 self-start" onClick={close} aria-label="Close" title="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </Button>
      </div>
      <CaptureChannel
        ref={channel}
        panel
        intro={presentation ? <ArthurSuggestions suggestions={presentation.chips} onAsk={(text) => channel.current?.ask(text)} /> : null}
        actions={<ArthurCallButton />}
      />
    </section>
  );
}
