"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";
import { ArthurCallButton } from "@/components/arthur/ArthurCallButton";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { ArthurSheet } from "@/components/arthur/ArthurSheet";
import { DESKTOP_QUERY } from "@/components/arthur/desktop-query";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MicIcon, type CaptureChannelHandle } from "@/components/assistant/CaptureChannel";
import { useIsInCall } from "@/components/assistant/RealtimeCallProvider";
import { lookingLine, pageContextFromPath } from "@/lib/assistant/page-context";
import { unlockAudioPlayback } from "@/lib/voice/play-audio";

/**
 * Arthur, within reach on every page of a narrow screen: ask, talk or call. Nothing runs until a
 * button is pressed. Driving Mode renders its own full-screen controls instead.
 */
export function ArthurBar() {
  const pathname = usePathname();
  const inCall = useIsInCall();
  // Open only for the page it was opened on, so following a link puts the sheet away.
  const [openedOnPath, setOpenedOnPath] = useState<string | null>(null);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const channel = useRef<CaptureChannelHandle>(null);

  if (pathname.startsWith("/driving")) return null;
  // A call holds the microphone and the audio output: put the sheet away for good, so it does not spring back afterwards.
  if (inCall && openedOnPath !== null) setOpenedOnPath(null);
  // From desktop width the left panel holds him instead (ArthurDock).
  const open = openedOnPath === pathname && !inCall && !isDesktop;

  const talk = () => {
    unlockAudioPlayback();
    // Mounted within this tap, so the recording starts from the user's own gesture.
    flushSync(() => setOpenedOnPath(pathname));
    channel.current?.toggleMic();
  };

  return (
    <>
      {/* Keeps the end of the page clear of the bar. */}
      <div aria-hidden="true" className="h-[var(--arthur-bar-space)] shrink-0 md:hidden" />
      <div data-arthur-bar className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:hidden">
        <div className="pointer-events-auto flex w-full max-w-xl items-center gap-2 rounded-full border border-accent-teal/30 bg-bg-void-elevated/95 p-2 shadow-panel">
          <button
            type="button"
            onClick={() => setOpenedOnPath(pathname)}
            disabled={inCall}
            aria-haspopup="dialog"
            className="group flex min-w-0 flex-1 items-center gap-3 rounded-full text-left disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ArthurPortrait size="sm" className="arthur-portrait-snug ml-1" />
            <span className="truncate text-sm text-text-secondary transition-colors group-hover:text-text-primary">Ask Arthur</span>
          </button>
          <button
            type="button"
            onClick={talk}
            disabled={inCall}
            aria-label="Speak to Arthur"
            title={inCall ? "Unavailable during a call" : "Speak to Arthur"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-panel-border bg-panel text-accent-indigo transition-colors hover:border-accent-indigo/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <MicIcon className="h-5 w-5" />
          </button>
          <ArthurCallButton />
        </div>
      </div>
      {open ? <ArthurSheet channel={channel} page={pageContextFromPath(pathname)} looking={lookingLine(pathname)} onClose={() => setOpenedOnPath(null)} /> : null}
    </>
  );
}
