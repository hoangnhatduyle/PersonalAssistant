import { describe, expect, it } from "vitest";
import { resolveAccess } from "@/lib/assistant/access";
import type { EntityContext } from "@/lib/voice/intent";
import { CONVERSATION_TOOLS } from "@/lib/voice/tools";
import { aboutResultForArthur, applyAccessToContext, draftForArthur, mayProposeAll, refuseTool, scheduleForArthur } from "../access-gate";

const ID = "11111111-1111-4111-8111-111111111111";

const context: EntityContext = {
  courses: [{ id: ID, code: "CS 1", name: "Algorithms", term: "Fall", grade: "A", reflection: "Hard." }],
  aboutEntries: [{ id: ID, category: "work", status: "current", title: "Intern", tasks: ["Milk (Open)"] }],
  aboutTruncated: true,
  deadlines: [{ id: ID, title: "Essay", course_id: ID, due_at: "2026-10-01T00:00:00Z", status: "Not Started", recurring: false, validEvents: [] }],
  tasks: [{ id: ID, title: "Milk", list_id: null, status: "Open", validEvents: [] }],
  todoLists: [{ id: ID, name: "Errands", course_id: null }],
  sessions: [{ id: ID, title: "Study", deadline_id: ID, date: "2026-10-01", status: "planned", validEvents: [] }],
  appointments: [{ id: ID, title: "Dentist", date: "2026-10-01", time: null, status: "planned", validEvents: [] }],
  knowledgeSources: [{ id: ID, title: "Paper" }],
  people: [{ id: ID, name: "Tien", relationship: "partner" }],
};

describe("applyAccessToContext", () => {
  it("leaves the context exactly as it was with the default access", () => {
    expect(applyAccessToContext(context, resolveAccess(null))).toEqual(context);
  });

  it("removes every schedule list, and says so, when My schedule is Off", () => {
    const filtered = applyAccessToContext(context, resolveAccess({ schedule: "off" }));
    expect([filtered.courses, filtered.deadlines, filtered.tasks, filtered.todoLists, filtered.sessions, filtered.appointments]).toEqual([[], [], [], [], [], []]);
    expect(JSON.stringify(filtered)).not.toMatch(/Essay|Milk|Errands|Study|Dentist|Algorithms/);
    expect(filtered.accessLimits).toMatch(/not shared with you: the user's schedule/i);
    expect(filtered.aboutEntries).toEqual([{ id: ID, category: "work", status: "current", title: "Intern" }]);
  });

  it("removes About entries, grades and reflections when About me is Off, keeping the course itself", () => {
    const filtered = applyAccessToContext(context, resolveAccess({ about: "off" }));
    expect(filtered.aboutEntries).toBeUndefined();
    expect(filtered.aboutTruncated).toBeUndefined();
    expect(filtered.courses).toEqual([{ id: ID, code: "CS 1", name: "Algorithms", term: "Fall" }]);
  });

  it("removes tracked people and saved sources when those are Off", () => {
    const filtered = applyAccessToContext(context, resolveAccess({ people: "off", knowledge: "off" }));
    expect(filtered.people).toEqual([]);
    expect(filtered.knowledgeSources).toEqual([]);
    expect(JSON.stringify(filtered)).not.toMatch(/Tien|Paper/);
  });

  it("keeps the data but forbids changes when My schedule is Read", () => {
    const filtered = applyAccessToContext(context, resolveAccess({ schedule: "read" }));
    expect(filtered.deadlines).toHaveLength(1);
    expect(filtered.accessLimits).toMatch(/read but not change: the user's schedule/i);
  });
});

describe("refuseTool", () => {
  const cases: Array<[string, Record<string, string>]> = [
    ["get_schedule", { schedule: "off" }],
    ["get_deadline_progress", { schedule: "off" }],
    ["get_weekly_review", { schedule: "off" }],
    ["get_personalization_suggestions", { schedule: "off" }],
    ["get_about", { about: "off" }],
    ["triage_email", { email: "off" }],
    ["get_email_triage", { email: "off" }],
    ["get_person_schedule", { people: "off" }],
    ["lookup_knowledge", { knowledge: "off" }],
  ];

  it.each(cases)("refuses %s when its area is Off, in words Arthur can repeat", (tool, stored) => {
    const refusal = refuseTool(tool, resolveAccess(stored));
    expect(refusal?.error).toBe("not_shared");
    expect(refusal?.message).toMatch(/not given you access/i);
    expect(refuseTool(tool, resolveAccess(null))).toBeNull();
  });

  it("covers every tool that reads the user's data", () => {
    const allOff = resolveAccess({ schedule: "off", about: "off", email: "off", people: "off", knowledge: "off" });
    const open = CONVERSATION_TOOLS.map((tool) => tool.name).filter((name) => !refuseTool(name, allOff));
    expect(open.sort()).toEqual(["propose_mutation", "respond_to_user", "save_mutation_draft", "start_new_conversation"]);
  });
});

describe("mayProposeAll", () => {
  const task = { targetType: "task", operation: "delete", targetId: ID } as const;
  const fromEmail = { targetType: "task", operation: "create", payload: { title: "Reply", due_at: null }, triageItemId: ID } as const;

  it("needs My schedule at Propose for any change", () => {
    expect(mayProposeAll(resolveAccess(null), [task])).toBe(true);
    expect(mayProposeAll(resolveAccess({ schedule: "read" }), [task])).toBe(false);
  });

  it("also needs Email at Propose for a change taken from an email", () => {
    expect(mayProposeAll(resolveAccess(null), [fromEmail])).toBe(true);
    expect(mayProposeAll(resolveAccess({ email: "read" }), [fromEmail])).toBe(false);
  });

  it("refuses the whole chain if any step is not allowed", () => {
    expect(mayProposeAll(resolveAccess({ email: "read" }), [task, fromEmail])).toBe(false);
  });
});

describe("what else goes into a prompt", () => {
  const payload = { overdueItems: [], rankedSchedule: [{ date: "2026-10-01", items: [] }] };

  it("replaces today's schedule with a note when My schedule is Off", () => {
    const shared = scheduleForArthur(resolveAccess({ schedule: "off" }), payload);
    expect(shared.rankedSchedule).toEqual([]);
    expect(shared.notShared).toMatch(/not given you access/i);
    expect(scheduleForArthur(undefined, payload)).toBe(payload);
  });

  it("drops an open draft for a change he may no longer propose", () => {
    const draft = { mutation: { target_type: "task", triage_item_id: null }, question: "When?" } as never;
    expect(draftForArthur(resolveAccess({ schedule: "read" }), draft)).toBeNull();
    expect(draftForArthur(undefined, draft)).toBe(draft);
  });
});

describe("get_about results", () => {
  const result = { entries: [{ id: ID, category: "work" as const, status: "current" as const, title: "Intern", tasks: ["Milk (Open)"] }], courses: [{ code: "CS 1", name: "Algorithms" } as never], truncated: false };

  it("keeps courses and linked tasks back when My schedule is Off", () => {
    const shared = aboutResultForArthur(resolveAccess({ schedule: "off" }), result);
    expect(JSON.stringify(shared)).not.toMatch(/Milk|Algorithms/);
    expect(shared.entries[0].title).toBe("Intern");
    expect(aboutResultForArthur(undefined, result)).toBe(result);
  });
});
