import { describe, expect, it } from "vitest";
import { mutationSchema, toPendingMutation } from "@/lib/voice/intent";

const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-10-01T12:00:00.000Z");
const parse = (value: Record<string, unknown>) => mutationSchema.safeParse(value);
const pending = (value: Record<string, unknown>) => toPendingMutation(mutationSchema.parse(value), NOW, "UTC");
const about = (extra: Record<string, unknown>) => ({ target_type: "about_entry", target_id: null, ...extra });

describe("remember that", () => {
  it("creates an About entry from what the user said", () => {
    expect(pending(about({ operation: "create", title: "Applying for internships", about_category: "work", about_status: "planned", details: "Summer 2027" }))).toEqual({
      targetType: "about_entry",
      operation: "create",
      payload: { category: "work", title: "Applying for internships", status: "planned", details: "Summer 2027" },
    });
  });

  it("adds to an entry without carrying anything that would replace it", () => {
    expect(pending(about({ operation: "update", target_id: ID, details: "Had two interviews" }))).toEqual({
      targetType: "about_entry",
      operation: "update",
      targetId: ID,
      payload: { add_details: "Had two interviews" },
    });
  });

  it.each([
    ["a create with no title", { operation: "create", about_category: "work" }],
    ["a create with no category", { operation: "create", title: "Something" }],
    ["an update with no target", { operation: "update", details: "More" }],
    ["an update that changes nothing", { operation: "update", target_id: ID }],
    ["a delete", { operation: "delete", target_id: ID }],
  ])("rejects %s", (_name, extra) => {
    expect(parse(about(extra)).success).toBe(false);
  });
});

describe("grades by voice", () => {
  const course = (extra: Record<string, unknown>) => ({ target_type: "course", operation: "update", target_id: ID, name: null, ...extra });

  it("records a grade and how it went on a course", () => {
    expect(pending(course({ grade: "A-", reflection: "Hard but worth it" }))).toEqual({
      targetType: "course",
      operation: "update",
      targetId: ID,
      payload: { grade: "A-", reflection: "Hard but worth it" },
    });
  });

  it("refuses a grade that is not a letter grade, or one given while creating the course", () => {
    expect(parse(course({ grade: "93%" })).success).toBe(false);
    expect(parse({ target_type: "course", operation: "create", target_id: null, name: "New", grade: "A" }).success).toBe(false);
  });
});
