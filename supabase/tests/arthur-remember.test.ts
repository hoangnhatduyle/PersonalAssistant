// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { createAboutEntry, getAboutEntry, listAboutEntries } from "@/lib/about/server";
import type { PendingMutation } from "@/lib/voice/mutations";
import { confirmVoiceSession, declineVoiceSession, intakeVoiceTurn, VoiceSessionInvalidStateError } from "@/lib/voice/session";
import { adminClient, createAuthenticatedUser, createCourse, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;

// Traces: src/lib/about/mutations.ts, the confirm flow in src/lib/voice/session.ts.
describe("what Arthur is asked to remember", () => {
  const admin = adminClient();
  let alice: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
  });

  async function propose(user: TestUser, mutation: PendingMutation, said = "remember that for me") {
    const result = await intakeVoiceTurn(typed(user), user.userId, { transcript: said }, {
      transcribe: vi.fn(),
      runConversationTurn: async (_supabase, _userId, _transcript, conversationId) => ({ kind: "mutation_proposal", confidence: 0.99, summary: "Shall I note that?", mutation, queuedSteps: [], conversationId }),
    });
    return result;
  }

  const create: PendingMutation = { targetType: "about_entry", operation: "create", payload: { category: "work", title: "Applying for internships", details: "Summer" } };

  it("writes nothing before the yes, and nothing after a no", async () => {
    const waiting = await propose(alice, create);
    expect(waiting.state).toBe("AwaitingConfirmation");
    expect(await listAboutEntries(typed(alice), alice.userId)).toEqual([]);
    await declineVoiceSession(typed(alice), alice.userId, waiting.sessionId);
    expect(await listAboutEntries(typed(alice), alice.userId)).toEqual([]);
  });

  it("saves it after the yes, marked as written by the assistant", async () => {
    const waiting = await propose(alice, create);
    const confirmed = await confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId);
    expect(confirmed.result.summary).toContain("Applying for internships");
    expect(await listAboutEntries(typed(alice), alice.userId)).toMatchObject([{ title: "Applying for internships", source: "assistant", use_in_assistant: true }]);
  });

  it("appends to an entry and keeps what the user wrote", async () => {
    const made = await createAboutEntry(typed(alice), alice.userId, { category: "personal", title: "Garden", details: "My own words." });
    if (!made.ok) throw new Error("setup");
    const waiting = await propose(alice, { targetType: "about_entry", operation: "update", targetId: made.entry.id, payload: { add_details: "Planted lilies." } });
    await confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId);
    expect(await getAboutEntry(typed(alice), alice.userId, made.entry.id)).toMatchObject({ details: "My own words.\nPlanted lilies.", source: "manual" });
  });

  it("leaves a full entry alone rather than cutting anything", async () => {
    const made = await createAboutEntry(typed(alice), alice.userId, { category: "personal", title: "Full", details: "x".repeat(1999) });
    if (!made.ok) throw new Error("setup");
    const waiting = await propose(alice, { targetType: "about_entry", operation: "update", targetId: made.entry.id, payload: { add_details: "more" } });
    await expect(confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId)).rejects.toThrow(/full/i);
    expect((await getAboutEntry(typed(alice), alice.userId, made.entry.id))?.details).toHaveLength(1999);
  });

  it.each([
    ["hidden from him", { use_in_assistant: false }],
    ["deleted", { deleted_at: new Date().toISOString() }],
  ])("will not touch an entry that is %s", async (_name, change) => {
    const made = await createAboutEntry(typed(alice), alice.userId, { category: "personal", title: "Private", details: "Keep" });
    if (!made.ok) throw new Error("setup");
    await admin.from("about_entries").update(change).eq("id", made.entry.id);
    const waiting = await propose(alice, { targetType: "about_entry", operation: "update", targetId: made.entry.id, payload: { add_details: "no" } });
    await expect(confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId)).rejects.toThrow();
    expect((await admin.from("about_entries").select("details").eq("id", made.entry.id).single()).data?.details).toBe("Keep");
  });

  it("will not touch someone else's entry", async () => {
    const bob = await createAuthenticatedUser();
    const theirs = await createAboutEntry(typed(bob), bob.userId, { category: "personal", title: "Bob's", details: "Bob" });
    if (!theirs.ok) throw new Error("setup");
    const waiting = await propose(alice, { targetType: "about_entry", operation: "update", targetId: theirs.entry.id, payload: { add_details: "alice" } });
    await expect(confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId)).rejects.toThrow();
    expect((await getAboutEntry(typed(bob), bob.userId, theirs.entry.id))?.details).toBe("Bob");
  });

  it("records a grade, adding to how the course went", async () => {
    const courseId = await createCourse(admin, alice.userId, { name: "Algorithms" });
    await admin.from("courses").update({ reflection: "Slow start." }).eq("id", courseId);
    const waiting = await propose(alice, { targetType: "course", operation: "update", targetId: courseId, payload: { grade: "A-", reflection: "Worth it." } });
    await confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId);
    expect((await admin.from("courses").select("grade, reflection").eq("id", courseId).single()).data).toEqual({ grade: "A-", reflection: "Slow start.\nWorth it." });
  });

  it.each([
    ["About me is Read", { about: "read" }, create],
    ["About me is Read, for a grade", { about: "read" }, { targetType: "course", operation: "update", targetId: "11111111-1111-4111-8111-111111111111", payload: { grade: "A" } } as PendingMutation],
  ])("offers nothing when %s", async (_name, stored, mutation) => {
    const user = await createAuthenticatedUser();
    await admin.from("user_preferences").insert({ user_id: user.userId, arthur_access: stored });
    const result = await propose(user, mutation);
    expect(result.state).toBe("Responding");
    expect(result.message).toMatch(/not given me access/i);
  });

  it("can still save to About me with the schedule switched off", async () => {
    const user = await createAuthenticatedUser();
    await admin.from("user_preferences").insert({ user_id: user.userId, arthur_access: { schedule: "off" } });
    const waiting = await propose(user, create);
    expect(waiting.state).toBe("AwaitingConfirmation");
    await confirmVoiceSession(typed(user), user.userId, waiting.sessionId);
    expect(await listAboutEntries(typed(user), user.userId)).toHaveLength(1);
    await expect(confirmVoiceSession(typed(user), user.userId, waiting.sessionId)).rejects.toThrow(VoiceSessionInvalidStateError);
  });
});
