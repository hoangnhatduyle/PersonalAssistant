"use client";

import { useLocalStorage } from "@/hooks/useLocalStorage";

/**
 * Verdicts the user waved off. A key holds until the situation changes: a
 * verdict's key includes how bad it is, so one that gets worse is a new key
 * and shows again. Stored on this device only.
 */
export function useVerdictDismissals() {
  const [dismissed, setDismissed] = useLocalStorage<string[]>("arthur-verdicts-dismissed", []);
  return {
    isDismissed: (key: string) => dismissed.includes(key),
    dismiss: (key: string) => setDismissed(dismissed.includes(key) ? dismissed : [...dismissed, key]),
  };
}
