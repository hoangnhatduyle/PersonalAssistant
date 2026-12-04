"use client";

import { Button } from "@/components/ui/Button";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { useVoiceLab } from "./useVoiceLab";

const SHORT_REPLY = "Certainly, sir. You are free after four.";
const LONG_REPLY =
  "Certainly, sir. Two deadlines tomorrow, and a study session at four. I gather you plan to begin an hour before they are due. A bold strategy. I shall keep my optimism in reserve. Shall I walk you through them?";

/** Temporary test bench for the on-device George voice. Not part of calls. */
export function VoiceLab() {
  const { state, downloaded, log, load, speak, echoTest } = useVoiceLab();
  const isBusy = state === "loading" || state === "speaking";
  const cannotSpeak = state !== "ready";

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <h1 className="font-display text-xl font-semibold text-text-primary">Voice lab</h1>
      <GlassPanel className="flex flex-col gap-3 p-4">
        <p className="text-sm text-text-secondary">1. Load George. The first download is about 92 MB (small) or 326 MB (full), so use Wi-Fi. Try small first.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => load("wasm")} disabled={isBusy}>Load small model (CPU)</Button>
          <Button variant="secondary" onClick={() => load("webgpu")} disabled={isBusy}>Full model (GPU)</Button>
          <Button variant="secondary" onClick={() => load("wasm-full")} disabled={isBusy}>Full model (CPU)</Button>
        </div>
        <p className="text-sm text-text-secondary">2. Listen and time it.</p>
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
