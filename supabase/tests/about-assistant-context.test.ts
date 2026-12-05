// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadEntityContext } from "@/lib/voice/intent";
import { runAboutLookup } from "@/lib/voice/about-lookup";
import { adminClient, createAuthenticatedUser, createCourse, createPerson, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;

// Traces: src/lib/about/assistant-context.ts, src/lib/voice/about-lookup.ts.
describe("what the assistant is given about the user", () => {
  const admin = adminClient();
  let alice: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    const personId = await createPerson(admin, alice.userId, { name: "Sam" });
    const insert = async (overrides: Record<string, unknown>) => {
      const { error } = await admin.from("about_entries").insert({ user_id: alice.userId, category: "personal", ...overrides });
      if (error) throw new Error(error.message);
    };
    await insert({ category: "education", title: "Master's student", details: "First semester back.", gpa: 3.7 });
    await insert({ category: "preference", title: "Do not joke about grades" });
    await insert({ category: "plan", title: "Find an internship", status: "planned", end_date: "2027-05-01" });
    await insert({ category: "work", title: "Previous job", status: "past" });
    await insert({ title: "Secret", use_in_assistant: false });
    await insert({ title: "Deleted", deleted_at: new Date().toISOString() });
    await createCourse(admin, alice.userId, { name: "Algorithms", term: "Fall 2026", grade: "A-", reflection: "Hard but worth it." });
    await createCourse(admin, alice.userId, { name: "Sam's class", person_id: personId, grade: "B" });
  });

  it("gives current and planned entries, preferences first, and leaves out past, hidden and deleted ones", async () => {
    const context = await loadEntityContext(typed(alice), alice.userId);
    expect(context.aboutEntries?.map((entry) => entry.title)).toEqual(["Do not joke about grades", "Master's student", "Find an internship"]);
    expect(context.aboutEntries?.[1]).toMatchObject({ details: "First semester back.", gpa: 3.7 });
  });

  it("gives the user's own courses with term, grade and reflection", async () => {
    const context = await loadEntityContext(typed(alice), alice.userId);
    expect(context.courses).toEqual([expect.objectContaining({ name: "Algorithms", term: "Fall 2026", grade: "A-", reflection: "Hard but worth it." })]);
  });

  it("get_about includes history but never hidden or deleted entries", async () => {
    const result = await runAboutLookup(typed(alice), alice.userId, null);
    const titles = result.entries.map((entry) => entry.title);
    expect(titles).toContain("Previous job");
    expect(titles).not.toContain("Secret");
    expect(titles).not.toContain("Deleted");
    expect(result.courses.map((course) => course.name)).toEqual(["Algorithms"]);
  });

  it("get_about narrows to one category", async () => {
    const result = await runAboutLookup(typed(alice), alice.userId, "work");
    expect(result.entries.map((entry) => entry.title)).toEqual(["Previous job"]);
  });
});
