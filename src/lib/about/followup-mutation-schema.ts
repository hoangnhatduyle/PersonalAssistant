import { z } from "zod";
import { FOLLOW_UP_QUESTION_MAX_CHARS } from "@/lib/about/constants";

/**
 * "Shall I ask you how it goes, sir?" -- noting a question to ask later. Create
 * only, and offered on calls only (voice/realtime/follow-up-tools.ts).
 * `.default(null)` for the same omission tolerance as voice/intent.ts.
 */
export const followUpMutationSchema = z.object({
  target_type: z.literal("follow_up"),
  operation: z.literal("create"),
  target_id: z.uuid().nullable().default(null),
  follow_up_question: z.string().trim().max(FOLLOW_UP_QUESTION_MAX_CHARS).nullable().default(null),
  ask_after: z.iso.date().nullable().default(null),
  about_entry_id: z.uuid().nullable().default(null),
});
type RawFollowUpMutation = z.infer<typeof followUpMutationSchema>;

export interface FollowUpDraft {
  question: string;
  /** YYYY-MM-DD in the user's zone: not raised before this day. */
  askAfter: string;
  entryId: string | null;
}

export type FollowUpPendingMutation = { targetType: "follow_up"; operation: "create"; payload: FollowUpDraft };

export function checkFollowUpMutation(value: RawFollowUpMutation, ctx: z.RefinementCtx): void {
  if (!value.follow_up_question) ctx.addIssue({ code: "custom", message: "follow_up_question is required", path: ["follow_up_question"] });
  if (!value.ask_after) ctx.addIssue({ code: "custom", message: "ask_after (YYYY-MM-DD) is required", path: ["ask_after"] });
}

export function toFollowUpPendingMutation(raw: RawFollowUpMutation): FollowUpPendingMutation {
  return { targetType: "follow_up", operation: "create", payload: { question: raw.follow_up_question!, askAfter: raw.ask_after!, entryId: raw.about_entry_id } };
}
