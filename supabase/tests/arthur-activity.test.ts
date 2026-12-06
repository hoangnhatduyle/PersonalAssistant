// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { ACTIVITY_SUMMARY_MAX_CHARS } from "@/lib/assistant/activity-types";
import { lastBackupVoiceAt, listActivity, recordActivity, recordBackupVoice, recordBooking, undoBooking } from "@/lib/assistant/activity";
import { confirmVoiceSession, declineVoiceSession, intakeVoiceTurn } from "@/lib/voice/session";
import { adminClient, createAuthenticatedUser, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;
const SAID = "please add a task about the confidential matter";

// Traces: migration 0070_arthur_activity, src/lib/assistant/activity.ts.
describe("Arthur's activity", () => {
  const admin = adminClient();
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    bob = await createAuthenticatedUser();
  });

  const propose = (user: TestUser) =>
    intakeVoiceTurn(typed(user), user.userId, { transcript: SAID }, {
      transcribe: vi.fn(),
      runConversationTurn: async (_s, _u, _t, conversationId) => ({
        kind: "mutation_proposal",
        confidence: 0.99,
        summary: "Add the task?",
        mutation: { targetType: "task", operation: "create", payload: { title: "Renew passport", due_at: null, priority: "Medium" } },
        queuedSteps: [],
        conversationId,
      }),
    });

  it("lists a change only once it has been approved and done, without what was said", async () => {
    const declined = await propose(alice);
    await declineVoiceSession(typed(alice), alice.userId, declined.sessionId);
    expect((await listActivity(typed(alice), alice.userId, 1, 20)).rows).toEqual([]);

    const waiting = await propose(alice);
    expect((await listActivity(typed(alice), alice.userId, 1, 20)).rows).toEqual([]);
    await confirmVoiceSession(typed(alice), alice.userId, waiting.sessionId);

    const { rows, total } = await listActivity(typed(alice), alice.userId, 1, 20);
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({ kind: "change", summary: 'Created task "Renew passport".' });
    expect(JSON.stringify(rows)).not.toContain("confidential");
  });

  it("is private, and cannot be forged, edited or removed by its owner", async () => {
    expect((await listActivity(typed(bob), bob.userId, 1, 20)).total).toBe(0);
    expect((await typed(bob).from("arthur_activity").select("id").eq("user_id", alice.userId)).data).toEqual([]);
    expect((await typed(bob).from("arthur_activity").insert({ user_id: alice.userId, kind: "call", summary: "x" })).error).not.toBeNull();
    expect((await typed(alice).from("arthur_activity").insert({ user_id: alice.userId, kind: "call", summary: "x", created_at: "2000-01-01" })).error).not.toBeNull();
    expect((await typed(alice).from("arthur_activity").update({ summary: "changed" }).eq("user_id", alice.userId)).error).not.toBeNull();
    expect((await typed(alice).from("arthur_activity").delete().eq("user_id", alice.userId)).error).not.toBeNull();
  });

  it("shortens a long line, and never fails the action when it cannot be written", async () => {
    await recordActivity(typed(bob), bob.userId, "email_check", "y".repeat(1000));
    expect((await listActivity(typed(bob), bob.userId, 1, 20)).rows[0].summary).toHaveLength(ACTIVITY_SUMMARY_MAX_CHARS);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordActivity(typed(bob), alice.userId, "call", "not allowed")).resolves.toBeUndefined();
    await expect(recordActivity({} as SupabaseClient<Database>, bob.userId, "call", "no client")).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("notes the backup voice once an hour at most, and says when it last happened", async () => {
    const user = await createAuthenticatedUser();
    expect(await lastBackupVoiceAt(typed(user), user.userId)).toBeNull();
    await recordBackupVoice(typed(user), user.userId);
    await recordBackupVoice(typed(user), user.userId);
    expect((await listActivity(typed(user), user.userId, 1, 20)).total).toBe(1);
    expect(await lastBackupVoiceAt(typed(user), user.userId)).not.toBeNull();
  });

  it("pages newest first", async () => {
    const user = await createAuthenticatedUser();
    for (const summary of ["one", "two", "three"]) await recordActivity(typed(user), user.userId, "briefing", summary);
    const first = await listActivity(typed(user), user.userId, 1, 2);
    expect(first.total).toBe(3);
    expect(first.rows.map((row) => row.summary)).toEqual(["three", "two"]);
    expect((await listActivity(typed(user), user.userId, 2, 2)).rows.map((row) => row.summary)).toEqual(["one"]);
  });

  it("removes rows older than 90 days, and only those", async () => {
    const user = await createAuthenticatedUser();
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    await admin.from("arthur_activity").insert([
      { user_id: user.userId, kind: "call", summary: "old", created_at: daysAgo(91) },
      { user_id: user.userId, kind: "call", summary: "recent", created_at: daysAgo(89) },
    ]);
    expect((await admin.rpc("delete_expired_arthur_activity")).error).toBeNull();
    expect((await listActivity(typed(user), user.userId, 1, 20)).rows.map((row) => row.summary)).toEqual(["recent"]);
    expect((await typed(user).rpc("delete_expired_arthur_activity")).error).not.toBeNull();
  });

  describe("a booking Arthur made", () => {
    const deadlineFor = async (user: TestUser) => {
      const course = (await admin.from("courses").insert({ user_id: user.userId, name: "Algorithms" }).select("id").single()).data!;
      return (await admin.from("deadlines").insert({ user_id: user.userId, course_id: course.id, title: "Essay", due_at: "2030-01-10T12:00:00Z" }).select("id").single()).data!.id as string;
    };
    const session = async (user: TestUser, deadlineId: string, date: string) =>
      (await admin.from("appointments").insert({ user_id: user.userId, title: "Study: Essay", date, time: "09:00", duration_minutes: 90, category: "Session", deadline_id: deadlineId, session_status: "planned" }).select("id").single()).data!.id as string;

    it("is listed as one line that can be taken back, and taking it back removes only sessions still planned", async () => {
      const user = await createAuthenticatedUser();
      const deadlineId = await deadlineFor(user);
      const kept = await session(user, deadlineId, "2030-01-07");
      const removed = await session(user, deadlineId, "2030-01-08");
      await admin.from("appointments").update({ session_status: "done" }).eq("id", kept);

      const activityId = await recordBooking(typed(user), user.userId, [kept, removed]);
      expect(activityId).not.toBeNull();
      const [row] = (await listActivity(typed(user), user.userId, 1, 20)).rows;
      expect(row).toMatchObject({ kind: "change", undoable: true, undone: false });
      expect(row.summary).toContain("2 study sessions");

      expect(await undoBooking(typed(user), user.userId, activityId!)).toBe(1);
      const live = (await admin.from("appointments").select("id").eq("user_id", user.userId).is("deleted_at", null)).data!.map((r) => r.id);
      expect(live).toEqual([kept]);
      expect((await listActivity(typed(user), user.userId, 1, 20)).rows[0]).toMatchObject({ undoable: false, undone: true });
      expect(await undoBooking(typed(user), user.userId, activityId!)).toBeNull();
    });

    it("records nothing for sessions that are not the caller's, and cannot be undone by someone else", async () => {
      const owner = await createAuthenticatedUser();
      const other = await createAuthenticatedUser();
      const id = await session(owner, await deadlineFor(owner), "2030-01-09");
      expect(await recordBooking(typed(other), other.userId, [id])).toBeNull();
      const activityId = await recordBooking(typed(owner), owner.userId, [id]);
      expect(await undoBooking(typed(other), other.userId, activityId!)).toBeNull();
      expect((await admin.from("appointments").select("deleted_at").eq("id", id).single()).data!.deleted_at).toBeNull();
    });
  });
});
