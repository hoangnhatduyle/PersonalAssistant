/**
 * One-time cleanup after the on-device voice experiment (2026-12): frees the
 * few hundred MB of models and voices the removed /voice-lab page saved on
 * devices that tried it. Safe to run repeatedly. Delete this file and its
 * caller once those devices have opened the app.
 */
const VOICE_LAB_CACHES = ["transformers-cache", "kokoro-voices"];

export async function purgeVoiceLabStorage(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    for (const name of VOICE_LAB_CACHES) await caches.delete(name);
    localStorage.removeItem("voice-lab:stage");
  } catch (error) {
    // Not worth interrupting the user; the next app open tries again.
    console.warn("Could not clear the old voice test storage:", error);
  }
}
