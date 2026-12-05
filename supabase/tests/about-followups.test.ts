// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { createFollowUp, dismissFollowUp, dueFollowUp, listFollowUps, markDueFollowUpAsked } from "@/lib/about/followups";
import { createAboutEntry } from "@/lib/about/server";
import { resolveActiveConversation } from "@/lib/voice/conversation-memory";
import type { PendingMutation } from "@/lib/voice/mutations";
import { confirmVoiceSession, declineVoiceSession, proposeMutationForCall } from "@/lib/voice/session";
import { adminClient, createAuthenticatedUser, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;
const TODAY = "2026-06-15";

// Traces: supabase/migrations/0071_about_followups.sql, src/lib/about/followups.ts.
describe("Arthur's follow-ups", () => {
  const admin = adminClient();
  let bob: TestUser;

  beforeAll(async () => {
    bob = await createAuthenticatedUser();
  });

  async function entryFor(user: TestUser) {
    const made = await createAboutEntry(typed(user), user.userId, { category: "work", title: "Interview" });
    if (!made.ok) throw new Error("setup");
    return made.entry.id;
  }

  async function propose(user: TestUser, entryId: string | null = null) {
    const mutation: PendingMutation = { targetType: "follow_up", operation: "create", payload: { question: "How did the interview go?", askAfter: TODAY, entryId } };
    const { conversationId } = await resolveActiveConversation(typed(user), user.userId);
    return proposeMutationForCall(typed(user), user.userId, { kind: "mutation_proposal", confidence: 0.99, summary: "Shall I ask you how it goes, sir?", mutation, queuedSteps: [], conversationId }, "I have an interview on Friday");
  }

  const waitingSession = async (user: TestUser, entryId: string | null = null) => {
    const result = await propose(user, entryId);
    if (result.status !== "awaiting_confirmation") throw new Error(result.status);
    return result.sessionId;
  };

  it("saves nothing before the yes, nothing after a no, and one after a yes", async () => {
    const user = await createAuthenticatedUser();
    const declined = await waitingSession(user);
    expect(await listFollowUps(typed(user), user.userId)).toEqual([]);
    await declineVoiceSession(typed(user), user.userId, declined);
    expect(await listFollowUps(typed(user), user.userId)).toEqual([]);

    const entryId = await entryFor(user);
    const agreed = await confirmVoiceSession(typed(user), user.userId, await waitingSession(user, entryId));
    expect(agreed.result.summary).toContain("How did the interview go?");
    expect(await listFollowUps(typed(user), user.userId)).toMatchObject([{ question: "How did the interview go?", status: "waiting", ask_after: TODAY, entry: { title: "Interview" } }]);
  });

  it("offers nothing while About me is only Read", async () => {
    const user = await createAuthenticatedUser();
    await admin.from("user_preferences").insert({ user_id: user.userId, arthur_access: { about: "read" } });
    expect((await propose(user)).status).toBe("no_access");
  });

  it("will not hang a follow-up on someone else's entry, even directly in the database", async () => {
    const user = await createAuthenticatedUser();
    const theirs = await entryFor(bob);
    await expect(createFollowUp(typed(user), user.userId, { question: "Well?", askAfter: TODAY, entryId: theirs })).rejects.toThrow();
    const { error } = await user.client.from("about_followups").insert({ user_id: user.userId, entry_id: theirs, question: "Well?", ask_after: TODAY });
    expect(error).not.toBeNull();
  });

  it("is private to its owner and cannot be deleted", async () => {
    const user = await createAuthenticatedUser();
    const made = await createFollowUp(typed(user), user.userId, { question: "Mine?", askAfter: TODAY, entryId: null });
    expect((await bob.client.from("about_followups").select("id").eq("id", made.id)).data).toEqual([]);
    expect(await dismissFollowUp(typed(bob), bob.userId, made.id)).toBe(false);
    await user.client.from("about_followups").delete().eq("id", made.id);
    expect(await listFollowUps(typed(user), user.userId)).toHaveLength(1);
  });

  it("raises the oldest due one, never early and never twice", async () => {
    const user = await createAuthenticatedUser();
    await createFollowUp(typed(user), user.userId, { question: "Later", askAfter: "2026-06-16", entryId: null });
    expect(await dueFollowUp(typed(user), user.userId, TODAY)).toBeNull();
    const newer = await createFollowUp(typed(user), user.userId, { question: "Newer", askAfter: TODAY, entryId: null });
    const older = await createFollowUp(typed(user), user.userId, { question: "Older", askAfter: "2026-06-01", entryId: null });
    expect((await dueFollowUp(typed(user), user.userId, TODAY))?.id).toBe(older.id);
    // Only the one on offer can be ticked off.
    expect(await markDueFollowUpAsked(typed(user), user.userId, newer.id, TODAY)).toBe(false);
    expect(await markDueFollowUpAsked(typed(user), user.userId, older.id, TODAY)).toBe(true);
    expect(await markDueFollowUpAsked(typed(user), user.userId, older.id, TODAY)).toBe(false);
    expect((await dueFollowUp(typed(user), user.userId, TODAY))?.id).toBe(newer.id);
    expect(await dismissFollowUp(typed(user), user.userId, newer.id)).toBe(true);
    expect(await dueFollowUp(typed(user), user.userId, TODAY)).toBeNull();
  });

  it.each([
    ["hidden from him", { use_in_assistant: false }],
    ["deleted", { deleted_at: new Date().toISOString() }],
  ])("never raises one whose entry is %s, though it can still be dismissed", async (_name, change) => {
    const user = await createAuthenticatedUser();
    const entryId = await entryFor(user);
    const made = await createFollowUp(typed(user), user.userId, { question: "About that", askAfter: TODAY, entryId });
    await admin.from("about_entries").update(change).eq("id", entryId);
    expect(await dueFollowUp(typed(user), user.userId, TODAY)).toBeNull();
    expect(await dismissFollowUp(typed(user), user.userId, made.id)).toBe(true);
  });
});
