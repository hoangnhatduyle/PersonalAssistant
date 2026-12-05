// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { createAboutEntry, getAboutEntry, listAboutEntries, softDeleteAboutEntry, updateAboutEntry } from "@/lib/about/server";
import { adminClient, createAuthenticatedUser, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;

// Traces: src/lib/about/server.ts.
describe("about entries server layer", () => {
  const admin = adminClient();
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    bob = await createAuthenticatedUser();
  });

  async function createTask(userId: string, title: string): Promise<string> {
    const { data, error } = await admin.from("tasks").insert({ user_id: userId, title }).select("id").single();
    if (error) throw new Error(error.message);
    return data.id as string;
  }

  async function mustCreate(payload: Parameters<typeof createAboutEntry>[2]) {
    const result = await createAboutEntry(typed(alice), alice.userId, payload);
    if (!result.ok) throw new Error(`create failed: ${result.reason}`);
    return result.entry;
  }

  it("creates a manual entry with its linked tasks", async () => {
    const taskId = await createTask(alice.userId, "Draft the plan");
    const entry = await mustCreate({ category: "plan", title: "Finish the degree", status: "planned", task_ids: [taskId] });
    expect(entry).toMatchObject({ source: "manual", status: "planned", use_in_assistant: true });
    expect(entry.tasks).toEqual([{ id: taskId, title: "Draft the plan", status: "Open" }]);
  });

  it("refuses to link someone else's task and writes nothing", async () => {
    const foreign = await createTask(bob.userId, "Not yours");
    const before = (await listAboutEntries(typed(alice), alice.userId)).length;
    const result = await createAboutEntry(typed(alice), alice.userId, { category: "plan", title: "Sneaky", task_ids: [foreign] });
    expect(result).toEqual({ ok: false, reason: "unknown_task" });
    expect(await listAboutEntries(typed(alice), alice.userId)).toHaveLength(before);
  });

  it("replaces the linked tasks on update, and leaves them alone when not sent", async () => {
    const [first, second] = [await createTask(alice.userId, "First"), await createTask(alice.userId, "Second")];
    const entry = await mustCreate({ category: "plan", title: "Plan", task_ids: [first] });

    const swapped = await updateAboutEntry(typed(alice), alice.userId, entry.id, { task_ids: [second] });
    expect(swapped.ok && swapped.entry.tasks.map((task) => task.id)).toEqual([second]);

    const renamed = await updateAboutEntry(typed(alice), alice.userId, entry.id, { title: "Renamed" });
    expect(renamed.ok && renamed.entry.tasks.map((task) => task.id)).toEqual([second]);
  });

  it("drops the GPA when an entry stops being about education", async () => {
    const entry = await mustCreate({ category: "education", title: "Degree", gpa: 3.7 });
    const result = await updateAboutEntry(typed(alice), alice.userId, entry.id, { category: "work" });
    expect(result.ok && result.entry.gpa).toBeNull();
  });

  it("reports a date range made impossible by a one-sided update", async () => {
    const entry = await mustCreate({ category: "work", title: "Job", start_date: "2026-05-01" });
    const result = await updateAboutEntry(typed(alice), alice.userId, entry.id, { end_date: "2026-01-01" });
    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("cannot read, change or delete another user's entry", async () => {
    const entry = await mustCreate({ category: "personal", title: "Private" });
    expect(await getAboutEntry(typed(bob), bob.userId, entry.id)).toBeNull();
    expect(await updateAboutEntry(typed(bob), bob.userId, entry.id, { title: "Taken" })).toEqual({ ok: false, reason: "not_found" });
    expect(await softDeleteAboutEntry(typed(bob), bob.userId, entry.id)).toBe(false);
  });

  it("hides a deleted entry from the list", async () => {
    const entry = await mustCreate({ category: "personal", title: "Short lived" });
    expect(await softDeleteAboutEntry(typed(alice), alice.userId, entry.id)).toBe(true);
    expect((await listAboutEntries(typed(alice), alice.userId)).map((row) => row.id)).not.toContain(entry.id);
    expect(await softDeleteAboutEntry(typed(alice), alice.userId, entry.id)).toBe(false);
  });
});
