import { z } from "zod";
import { ABOUT_CATEGORIES, ABOUT_DETAILS_MAX_CHARS, ABOUT_STATUSES, ABOUT_TITLE_MAX_CHARS, type AboutStatus } from "@/lib/about/constants";
import type { AboutEntryPayload } from "@/lib/about/schemas";

/**
 * "Remember that": the one change the assistant may propose to About me. He can
 * add an entry or add to one; he cannot rewrite, hide or delete anything.
 * `.default(null)` throughout for the same omission tolerance as voice/intent.ts.
 */
export const aboutMutationSchema = z.object({
  target_type: z.literal("about_entry"),
  operation: z.enum(["create", "update"]),
  target_id: z.uuid().nullable(),
  title: z.string().trim().max(ABOUT_TITLE_MAX_CHARS).nullable().default(null),
  details: z.string().trim().max(ABOUT_DETAILS_MAX_CHARS).nullable().default(null),
  about_category: z.enum(ABOUT_CATEGORIES).nullable().default(null),
  about_status: z.enum(ABOUT_STATUSES).nullable().default(null),
});
type RawAboutMutation = z.infer<typeof aboutMutationSchema>;

/** What may change on an existing entry: more detail, or where it stands (e.g. moved to Past). */
export interface AboutAddition {
  add_details?: string;
  status?: AboutStatus;
}

export type AboutPendingMutation =
  | { targetType: "about_entry"; operation: "create"; payload: AboutEntryPayload }
  | { targetType: "about_entry"; operation: "update"; targetId: string; payload: AboutAddition };

export function checkAboutMutation(value: RawAboutMutation, ctx: z.RefinementCtx): void {
  if (value.operation === "create") {
    if (!value.title || !value.about_category) ctx.addIssue({ code: "custom", message: "title and about_category are required to save something new about the user", path: ["title"] });
    return;
  }
  if (!value.target_id) ctx.addIssue({ code: "custom", message: 'target_id is required when operation is "update"', path: ["target_id"] });
  if (!value.details && !value.about_status) ctx.addIssue({ code: "custom", message: "give details to add, or a new about_status", path: ["details"] });
}

export function toAboutPendingMutation(raw: RawAboutMutation): AboutPendingMutation {
  if (raw.operation === "create") {
    return {
      targetType: "about_entry",
      operation: "create",
      payload: {
        category: raw.about_category!,
        title: raw.title!,
        ...(raw.about_status ? { status: raw.about_status } : {}),
        ...(raw.details ? { details: raw.details } : {}),
      },
    };
  }
  return {
    targetType: "about_entry",
    operation: "update",
    targetId: raw.target_id!,
    payload: { ...(raw.details ? { add_details: raw.details } : {}), ...(raw.about_status ? { status: raw.about_status } : {}) },
  };
}
