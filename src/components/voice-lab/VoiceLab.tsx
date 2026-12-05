"use client";

import { Button } from "@/components/ui/Button";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { LAB_VARIANTS } from "@/lib/voice/local-tts/variants";
import { useVoiceLab } from "./useVoiceLab";

const SHORT_REPLY = "Certainly, sir. You are free after four.";
const LONG_REPLY =
  "Certainly, sir. Two deadlines tomorrow, and a study session at four. I gather you plan to begin an hour before they are due. A bold strategy. I shall keep my optimism in reserve. Shall I walk you through them?";

/** Temporary test bench for the on-device George voice. Not part of calls. */
export function VoiceLab() {
  const { state, variantId, downloaded, log, load, speak, echoTest } = useVoiceLab();
  const isBusy = state === "loading" || state === "speaking";
  const cannotSpeak = state !== "ready";

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="font-display text-xl font-semibold text-text-primary">Voice lab</h1>
      <GlassPanel className="flex flex-col gap-3 p-4">
        <p className="text-sm text-text-secondary">1. Load one version, on Wi-Fi: a new model is a download of 90 to 330 MB. The highlighted button is the one loaded.</p>
        <div className="flex flex-wrap gap-2">
          {LAB_VARIANTS.map((variant) => (
            <Button key={variant.id} size="sm" variant={variant.id === variantId ? "success" : "secondary"} aria-pressed={variant.id === variantId} onClick={() => load(variant.id)} disabled={isBusy}>
              {variant.label}
            </Button>
          ))}
        </div>
        <p className="text-sm text-text-secondary">2. Listen and time it. To pass: a short reply starts within 1.5s, speed is 1x or more, and it sounds clean (no noise or garble).</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => speak(SHORT_REPLY)} disabled={cannotSpeak}>Short reply</Button>
          <Button onClick={() => speak(LONG_REPLY)} disabled={cannotSpeak}>Long reply</Button>
        </div>
        <p className="text-sm text-text-secondary">3. Echo test on speaker. Allow the microphone and stay quiet.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void echoTest(LONG_REPLY)} disabled={cannotSpeak}>Echo test</Button>
        </div>
        <p className="text-sm text-text-primary" role="status">
          {state === "loading" ? `Loading… ${downloaded}` : `Status: ${state}`}
        </p>
      </GlassPanel>
      <GlassPanel className="flex flex-col gap-2 p-4">
        <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(log.join("\n"))}>Copy results</Button>
        <pre className="whitespace-pre-wrap break-words text-xs text-text-secondary">{log.join("\n")}</pre>
      </GlassPanel>
    </div>
  );
}
