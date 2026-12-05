import { describe, expect, it } from "vitest";
import { resolveAccess } from "@/lib/assistant/access";
import { applyAccessToContext } from "../access-gate";
import type { EntityContext } from "../intent";
import { describePage } from "../page-line";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const context: EntityContext = {
  courses: [{ id: ID, code: "CS 1", name: "Algorithms" }],
  deadlines: [{ id: ID, title: "Essay", course_id: ID, due_at: "2026-10-01T00:00:00Z", status: "Not Started", recurring: false, validEvents: [] }],
  tasks: [{ id: ID, title: "Milk", list_id: null, status: "Open", validEvents: [] }],
  todoLists: [],
  sessions: [],
  appointments: [],
  knowledgeSources: [],
  people: [],
};

describe("describePage", () => {
  it.each([
    [{ kind: "deadline" as const, id: ID }, ['deadline "Essay"', ID]],
    [{ kind: "course" as const, id: ID }, ['course "CS 1 Algorithms"', ID]],
    [{ kind: "task" as const, id: ID }, ['task "Milk"', ID]],
    [{ kind: "calendar" as const, week: "2026-11-29" }, ["Calendar", "2026-11-29"]],
    [{ kind: "today" as const }, ["Today page"]],
    [{ kind: "workload" as const }, ["Workload page"]],
    [{ kind: "library" as const }, ["saved knowledge"]],
  ])("tells him what %o is", (page, expected) => {
    const line = describePage(page, context);
    expect(line).toContain("The user is viewing");
    for (const part of expected) expect(line).toContain(part);
  });

  it("says nothing about an id that is not one of the user's own", () => {
    for (const kind of ["deadline", "course", "task"] as const) expect(describePage({ kind, id: OTHER }, context)).toBe("");
  });

  it("says nothing with no page", () => {
    expect(describePage(null, context)).toBe("");
    expect(describePage(undefined, context)).toBe("");
  });

  it("honours Access", () => {
    const hidden = applyAccessToContext(context, resolveAccess({ schedule: "off", knowledge: "off" }));
    for (const page of [{ kind: "deadline" as const, id: ID }, { kind: "today" as const }, { kind: "calendar" as const }, { kind: "library" as const }]) {
      expect(describePage(page, hidden)).toBe("");
    }
  });
});
