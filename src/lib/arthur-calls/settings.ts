import { z } from "zod";

/** In the order they win when several are live at once. */
export const CALL_KINDS = ["interview", "final_warning", "urgent_task", "no_study", "high_task", "clash", "follow_up"] as const;
export type CallKind = (typeof CALL_KINDS)[number];

export interface CallSettings {
  enabled: boolean;
  kinds: Record<CallKind, boolean>;
  /** Calls ring from startHour up to, not including, endHour, in the user's zone. */
  startHour: number;
  endHour: number;
}

export const DEFAULT_CALL_SETTINGS: CallSettings = {
  enabled: false,
  // Interviews read the employer's name, which is otherwise kept from Arthur: asked for separately.
  kinds: { interview: false, final_warning: true, urgent_task: true, no_study: true, high_task: true, clash: true, follow_up: true },
  startHour: 9,
  endHour: 21,
};

/** What the settings screen saves: complete, and nothing else. */
export const callSettingsSchema = z
  .object({
    enabled: z.boolean(),
    kinds: z.object(Object.fromEntries(CALL_KINDS.map((kind) => [kind, z.boolean()])) as Record<CallKind, z.ZodBoolean>).strict(),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
  })
  .strict()
  .refine(({ startHour, endHour }) => startHour < endHour);

const storedSchema = z
  .object({
    enabled: z.boolean(),
    kinds: z.partialRecord(z.enum(CALL_KINDS), z.boolean()).optional(),
    startHour: z.number().int().min(0).max(23).optional(),
    endHour: z.number().int().min(1).max(24).optional(),
  })
  .transform(({ enabled, kinds, startHour, endHour }) => ({
    enabled,
    kinds: { ...DEFAULT_CALL_SETTINGS.kinds, ...kinds },
    startHour: startHour ?? DEFAULT_CALL_SETTINGS.startHour,
    endHour: endHour ?? DEFAULT_CALL_SETTINGS.endHour,
  }))
  .refine(({ startHour, endHour }) => startHour < endHour);

/** The saved value, made safe: anything missing or unreadable means no calls. */
export function resolveCallSettings(stored: unknown): CallSettings {
  const parsed = storedSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_CALL_SETTINGS;
}
