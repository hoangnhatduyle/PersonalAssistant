// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadArthurAccess, saveArthurAccessLevel } from "@/lib/assistant/access-server";
import { DEFAULT_ACCESS } from "@/lib/assistant/access";
import { loadEntityContext } from "@/lib/voice/intent";
import { loadConversationHistory, resolveActiveConversation } from "@/lib/voice/conversation-memory";
import { adminClient, createAuthenticatedUser, createCourse, createDeadline, createTask, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;

// Traces: migration 0068_arthur_access, src/lib/assistant/access-server.ts.
describe("Arthur's saved access", () => {
  const admin = adminClient();
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    bob = await createAuthenticatedUser();
    const courseId = await createCourse(admin, alice.userId, { name: "Secret course" });
    await createDeadline(admin, alice.userId, courseId, { title: "Secret deadline" });
    await createTask(admin, alice.userId, { title: "Secret task" });
  });

  it("is the default until something is saved", async () => {
    expect(await loadArthurAccess(typed(alice), alice.userId)).toEqual(DEFAULT_ACCESS);
  });

  it("saves one area at a time without disturbing the others", async () => {
    await saveArthurAccessLevel(typed(alice), alice.userId, { area: "email", level: "off" });
    const access = await saveArthurAccessLevel(typed(alice), alice.userId, { area: "people", level: "off" });
    expect(access).toEqual({ ...DEFAULT_ACCESS, email: "off", people: "off" });
    expect(await loadArthurAccess(typed(alice), alice.userId)).toEqual(access);
  });

  it("is private to its owner", async () => {
    const { data } = await typed(bob).from("user_preferences").select("arthur_access").eq("user_id", alice.userId);
    expect(data ?? []).toEqual([]);
  });

  it("rejects a value that is not an object", async () => {
    const { error } = await admin.from("user_preferences").update({ arthur_access: "all" }).eq("user_id", alice.userId);
    expect(error).not.toBeNull();
  });

  it("keeps the schedule out of the context once My schedule is Off, and starts a fresh conversation", async () => {
    const before = await resolveActiveConversation(typed(alice), alice.userId);
    await admin.from("voice_sessions").insert({ user_id: alice.userId, conversation_id: before.conversationId, transcript: "what is due", response_message: "Secret deadline", state: "Idle" });

    await saveArthurAccessLevel(typed(alice), alice.userId, { area: "schedule", level: "off" });

    const context = await loadEntityContext(typed(alice), alice.userId);
    expect(JSON.stringify(context)).not.toContain("Secret");
    const after = await resolveActiveConversation(typed(alice), alice.userId);
    expect(after.conversationId).not.toBe(before.conversationId);
    expect(await loadConversationHistory(typed(alice), alice.userId, after.conversationId)).toEqual([]);
  });

  it("keeps the conversation when access is only widened", async () => {
    const before = await resolveActiveConversation(typed(alice), alice.userId);
    await saveArthurAccessLevel(typed(alice), alice.userId, { area: "schedule", level: "propose" });
    expect((await resolveActiveConversation(typed(alice), alice.userId)).conversationId).toBe(before.conversationId);
  });
});
