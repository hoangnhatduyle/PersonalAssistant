// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { adminClient, createAuthenticatedUser, createCourse, type TestUser } from "./helpers";

// Traces: supabase/migrations/0067_about_entries_course_grades.sql.
describe("about entries and course grades — schema, RLS and guards", () => {
  const admin = adminClient();
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    bob = await createAuthenticatedUser();
  });

  async function createEntry(userId: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const { data, error } = await admin
      .from("about_entries")
      .insert({ user_id: userId, category: "education", title: "Master's student", ...overrides })
      .select("id")
      .single();
    if (error) throw new Error(`failed to create about entry: ${error.message}`);
    return data.id as string;
  }

  async function createTask(userId: string): Promise<string> {
    const { data, error } = await admin.from("tasks").insert({ user_id: userId, title: "Linked task" }).select("id").single();
    if (error) throw new Error(`failed to create task: ${error.message}`);
    return data.id as string;
  }

  it("defaults a new entry to current, manual and usable by the assistant", async () => {
    const id = await createEntry(alice.userId);
    const { data } = await alice.client.from("about_entries").select("status, source, use_in_assistant, details").eq("id", id).single();
    expect(data).toEqual({ status: "current", source: "manual", use_in_assistant: true, details: "" });
  });

  it("isolates entries between users", async () => {
    const id = await createEntry(alice.userId);
    const { data: other } = await bob.client.from("about_entries").select("id").eq("id", id);
    expect(other ?? []).toHaveLength(0);
    const { error } = await bob.client.from("about_entries").insert({ user_id: alice.userId, category: "work", title: "spoof" });
    expect(error).not.toBeNull();
  });

  it("has no client hard delete", async () => {
    const id = await createEntry(alice.userId);
    await alice.client.from("about_entries").delete().eq("id", id);
    const { data } = await admin.from("about_entries").select("id").eq("id", id);
    expect(data ?? []).toHaveLength(1);
  });

  it("active_about_entries excludes soft-deleted rows", async () => {
    const id = await createEntry(alice.userId);
    await admin.from("about_entries").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    const { data } = await admin.from("active_about_entries").select("id").eq("id", id);
    expect(data ?? []).toHaveLength(0);
  });

  it.each([
    ["an unknown category", { category: "finance" }],
    ["an unknown status", { status: "paused" }],
    ["an empty title", { title: "" }],
    ["details over 2000 characters", { details: "x".repeat(2001) }],
    ["an end date before the start date", { start_date: "2026-08-01", end_date: "2026-07-01" }],
    ["a GPA above 4", { gpa: 4.5 }],
    ["a GPA on a non-education entry", { category: "work", gpa: 3.5 }],
  ])("rejects %s", async (_label, overrides) => {
    await expect(createEntry(alice.userId, overrides)).rejects.toThrow();
  });

  describe("task links", () => {
    const link = (entryId: string, taskId: string) =>
      alice.client.from("about_entry_tasks").insert({ user_id: alice.userId, entry_id: entryId, task_id: taskId });

    it("links the owner's own live task", async () => {
      const { error } = await link(await createEntry(alice.userId, { category: "plan" }), await createTask(alice.userId));
      expect(error).toBeNull();
    });

    it("refuses another user's task", async () => {
      const { error } = await link(await createEntry(alice.userId, { category: "plan" }), await createTask(bob.userId));
      expect(error).not.toBeNull();
    });

    it("refuses another user's entry", async () => {
      const { error } = await link(await createEntry(bob.userId, { category: "plan" }), await createTask(alice.userId));
      expect(error).not.toBeNull();
    });
  });

  describe("course grade and reflection", () => {
    it("stores a letter grade and a reflection, visible through active_courses", async () => {
      const id = await createCourse(admin, alice.userId, { grade: "A-", reflection: "Hard but worth it." });
      const { data } = await alice.client.from("active_courses").select("grade, reflection").eq("id", id).single();
      expect(data).toEqual({ grade: "A-", reflection: "Hard but worth it." });
    });

    it("rejects a grade outside the letter scale", async () => {
      await expect(createCourse(admin, alice.userId, { grade: "A+" })).rejects.toThrow();
    });

    it("rejects a reflection over 2000 characters", async () => {
      await expect(createCourse(admin, alice.userId, { reflection: "x".repeat(2001) })).rejects.toThrow();
    });
  });
});
