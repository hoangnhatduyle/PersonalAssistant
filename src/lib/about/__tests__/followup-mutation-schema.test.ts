import { describe, expect, it } from "vitest";
import { mutationSchema, toPendingMutation } from "@/lib/voice/intent";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const raw = (extra: Record<string, unknown>) => ({ target_type: "follow_up", operation: "create", follow_up_question: "How did it go?", ask_after: "2026-06-20", ...extra });

describe("a follow-up as a change", () => {
  it("becomes a pending mutation with its question and day", () => {
    expect(toPendingMutation(mutationSchema.parse(raw({})), NOW, "UTC")).toEqual({
      targetType: "follow_up",
      operation: "create",
      payload: { question: "How did it go?", askAfter: "2026-06-20", entryId: null },
    });
  });

  it.each([
    ["no question", { follow_up_question: null }],
    ["no day", { ask_after: null }],
    ["a day that does not exist", { ask_after: "2026-02-30" }],
    ["an over-long question", { follow_up_question: "x".repeat(301) }],
    ["anything but create", { operation: "update" }],
  ])("is refused with %s", (_name, extra) => {
    expect(mutationSchema.safeParse(raw(extra)).success).toBe(false);
  });
});
