"use client";

import { useEffect } from "react";
import { purgeVoiceLabStorage } from "@/lib/pwa/purge-voice-lab-storage";

/** Temporary: see purge-voice-lab-storage.ts. */
export function VoiceLabCleanup() {
  useEffect(() => {
    void purgeVoiceLabStorage();
  }, []);
  return null;
}
