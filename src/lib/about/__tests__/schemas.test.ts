import { describe, expect, it } from "vitest";
import { aboutEntryPatchSchema, aboutEntryPayloadSchema, ABOUT_DETAILS_MAX_CHARS } from "@/lib/about/schemas";
import { coursePatchSchema } from "@/lib/api/schemas";

const base = { category: "education", title: "Master's student" };

describe("aboutEntryPayloadSchema", () => {
  it("accepts the smallest entry", () => {
    expect(aboutEntryPayloadSchema.parse(base)).toEqual(base);
  });

  it("trims the title and refuses a blank one", () => {
    expect(aboutEntryPayloadSchema.parse({ ...base, title: "  Study  " }).title).toBe("Study");
    expect(aboutEntryPayloadSchema.safeParse({ ...base, title: "   " }).success).toBe(false);
  });

  it.each([
    ["an unknown category", { category: "finance" }],
    ["an unknown status", { status: "paused" }],
    ["details that are too long", { details: "x".repeat(ABOUT_DETAILS_MAX_CHARS + 1) }],
    ["a malformed date", { start_date: "August 2026" }],
    ["an end before the start", { start_date: "2026-08-01", end_date: "2026-07-01" }],
    ["a GPA above 4", { gpa: 4.2 }],
    ["a GPA outside education", { category: "work", gpa: 3.5 }],
    ["a task id that is not an id", { task_ids: ["nope"] }],
  ])("refuses %s", (_label, overrides) => {
    expect(aboutEntryPayloadSchema.safeParse({ ...base, ...overrides }).success).toBe(false);
  });

  it("never lets a caller choose the source", () => {
    expect(aboutEntryPayloadSchema.parse({ ...base, source: "assistant" })).not.toHaveProperty("source");
  });
});

describe("aboutEntryPatchSchema", () => {
  it("accepts one field on its own", () => {
    expect(aboutEntryPatchSchema.parse({ use_in_assistant: false })).toEqual({ use_in_assistant: false });
  });

  it("refuses a GPA sent together with a non-education category", () => {
    expect(aboutEntryPatchSchema.safeParse({ category: "plan", gpa: 3 }).success).toBe(false);
  });
});

describe("course grade and reflection", () => {
  it("accepts a letter grade and lets both be cleared", () => {
    expect(coursePatchSchema.parse({ grade: "B+", reflection: "Solid." })).toEqual({ grade: "B+", reflection: "Solid." });
    expect(coursePatchSchema.parse({ grade: null, reflection: null })).toEqual({ grade: null, reflection: null });
  });

  it("refuses a grade outside the scale", () => {
    expect(coursePatchSchema.safeParse({ grade: "A+" }).success).toBe(false);
  });
});
