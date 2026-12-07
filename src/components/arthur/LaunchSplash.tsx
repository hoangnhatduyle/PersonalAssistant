"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ASSISTANT_AVATAR_URL, ASSISTANT_NAME } from "@/lib/brand";
import { playLaunchSound } from "@/lib/voice/launch-sound";
import "./launch-splash.css";

/**
 * Runs while the HTML is parsed, before the first paint: a reload or a return
 * from sign-in inside the same app session must not replay the launch, and a
 * call must open straight onto the call screen.
 */
export const LAUNCH_ONCE_SCRIPT = `try{var k="arthur-launched";if(location.pathname==="/incoming-call"||sessionStorage.getItem(k))document.getElementById("launch-splash").setAttribute("data-seen","");else sessionStorage.setItem(k,"1")}catch(e){}`;

const STATEMENT = ["At", "your", "service,", "sir."];

/**
 * Arthur comes online when the installed app opens. Server-rendered so it is
 * there from the first paint, and shown only by CSS in standalone display, where
 * it also fades by itself. The app loads underneath; nothing waits for it.
 */
export function LaunchSplash() {
  const [phase, setPhase] = useState<"playing" | "leaving" | "gone">("playing");
  const splash = useRef<HTMLDivElement>(null);
  const stopSound = useRef<(() => void) | null>(null);

  // Only when the animation is actually showing.
  useEffect(() => {
    if (!window.matchMedia?.("(display-mode: standalone)").matches || splash.current?.hasAttribute("data-seen")) return;
    stopSound.current = playLaunchSound();
    return () => stopSound.current?.();
  }, []);

  if (phase === "gone") return null;

  return (
    <>
      <div
        ref={splash}
        id="launch-splash"
        aria-hidden="true"
        className="launch-splash"
        data-leaving={phase === "leaving"}
        suppressHydrationWarning
        onClick={() => {
          stopSound.current?.();
          setPhase("leaving");
        }}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setPhase("gone");
        }}
      >
        <div className="launch-core">
          <svg viewBox="0 0 100 100">
            <circle className="launch-ring" cx="-22" cy="140" r="31" pathLength="100" stroke="var(--accent-teal)" strokeWidth=".5" />
            <circle className="launch-ring" cx="118" cy="32" r="38" pathLength="100" stroke="var(--accent-teal)" strokeOpacity=".4" strokeWidth=".35" />
            <circle className="launch-ring" cx="140" cy="158" r="46" pathLength="100" stroke="var(--accent-violet)" strokeOpacity=".45" strokeWidth=".35" />
            <path className="launch-trace" d="M2 62H12L17 55V40L22 34" pathLength="100" stroke="var(--accent-teal)" strokeWidth=".6" />
            <path className="launch-trace" d="M98 38H89L84 45V58L79 65" pathLength="100" stroke="var(--accent-indigo)" strokeWidth=".6" />
          </svg>
          <Image src={ASSISTANT_AVATAR_URL} alt="" width={320} height={320} loading="eager" />
        </div>
        <div className="launch-words">
          <p className="launch-name">{ASSISTANT_NAME}</p>
          <p className="launch-statement">
            {STATEMENT.map((word) => (
              <span key={word}>{word} </span>
            ))}
          </p>
        </div>
      </div>
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: LAUNCH_ONCE_SCRIPT }}
      />
    </>
  );
}
