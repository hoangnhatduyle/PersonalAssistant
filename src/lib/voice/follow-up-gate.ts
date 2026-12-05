import type { PendingMutation } from "@/lib/voice/mutations";

/** Follow-ups are agreed in conversation on a call. Typed and push-to-talk turns do not set them up. */
export const FOLLOW_UP_NEEDS_A_CALL_MESSAGE = "I can only arrange to ask you about something later on a call, sir.";

export function needsACall(mutations: readonly PendingMutation[]): boolean {
  return mutations.some((mutation) => mutation.targetType === "follow_up");
}
