import { z } from "zod";
import {
  ABOUT_CATEGORIES,
  ABOUT_DETAILS_MAX_CHARS,
  ABOUT_MAX_TASK_LINKS,
  ABOUT_STATUSES,
  ABOUT_TITLE_MAX_CHARS,
  GPA_MAX,
} from "@/lib/about/constants";

export * from "@/lib/about/constants";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD").nullable().optional();

// `source` is deliberately absent: the server decides who wrote an entry.
const aboutEntryBaseSchema = z.object({
  category: z.enum(ABOUT_CATEGORIES),
  title: z.string().trim().min(1, "Give it a title").max(ABOUT_TITLE_MAX_CHARS),
  details: z.string().trim().max(ABOUT_DETAILS_MAX_CHARS).optional(),
  status: z.enum(ABOUT_STATUSES).optional(),
  start_date: dateSchema,
  end_date: dateSchema,
  gpa: z.number().min(0).max(GPA_MAX, `GPA is on a ${GPA_MAX}.0 scale`).nullable().optional(),
  use_in_assistant: z.boolean().optional(),
  task_ids: z.array(z.uuid()).max(ABOUT_MAX_TASK_LINKS).optional(),
});

type Checked = { category?: string; gpa?: number | null; start_date?: string | null; end_date?: string | null };

const isDateOrderValid = (value: Checked) => !value.start_date || !value.end_date || value.start_date <= value.end_date;
const DATE_ORDER_CHECK = { message: "The end date must be on or after the start date", path: ["end_date"] };
const isGpaAllowed = (value: Checked) => value.gpa == null || value.category === undefined || value.category === "education";
const GPA_CHECK = { message: "Only an education entry has a GPA", path: ["gpa"] };

export const aboutEntryPayloadSchema = aboutEntryBaseSchema.refine(isDateOrderValid, DATE_ORDER_CHECK).refine(isGpaAllowed, GPA_CHECK);
export type AboutEntryPayload = z.infer<typeof aboutEntryPayloadSchema>;

export const aboutEntryPatchSchema = aboutEntryBaseSchema.partial().refine(isDateOrderValid, DATE_ORDER_CHECK).refine(isGpaAllowed, GPA_CHECK);
export type AboutEntryPatch = z.infer<typeof aboutEntryPatchSchema>;
