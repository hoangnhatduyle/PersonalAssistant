// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { dispatchArthurCalls } from "@/lib/arthur-calls/dispatch";
import { PICKED_UP_SUMMARY } from "@/lib/arthur-calls/picked-up";
import type { PushPayload, PushSendResult, PushSubscriptionRecord } from "@/lib/push/send-push";
import { adminClient, createAuthenticatedUser, createCourse, createDeadline, type TestUser } from "./helpers";

// Traces: src/lib/arthur-calls/dispatch.ts.
const admin = adminClient();
const service = admin as unknown as SupabaseClient<Database>;
/** Midday in UTC, which is the test users' zone. */
const NOON = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 + 12 * 3_600_000);

async function userWithDeadline(title: string, extra: { calls?: unknown; access?: unknown; subscribed?: boolean } = {}) {
  const user = await createAuthenticatedUser();
  const prefs = await admin.from("user_preferences").upsert({ user_id: user.userId, timezone: "UTC", arthur_calls: extra.calls ?? { enabled: true }, arthur_access: extra.access ?? null }, { onConflict: "user_id" });
  if (prefs.error) throw new Error(prefs.error.message);
  if (extra.subscribed !== false) {
    await admin.from("push_subscriptions").insert({ user_id: user.userId, endpoint: `https://push.example/${user.userId}`, p256dh: "k", auth: "a" });
  }
  const course = await createCourse(admin, user.userId);
  await createDeadline(admin, user.userId, course, { title, due_at: new Date(NOON.getTime() + 6 * 3_600_000).toISOString() });
  return user;
}

const sent: { endpoint: string; payload: PushPayload }[] = [];
const send = vi.fn(async (subscription: PushSubscriptionRecord, payload: PushPayload): Promise<PushSendResult> => {
  sent.push({ endpoint: subscription.endpoint, payload });
  return { status: "sent" };
});
const run = () => dispatchArthurCalls(service, { send, sleep: async () => undefined, now: () => NOON });
const alertsFor = (user: TestUser) => sent.filter((alert) => alert.endpoint.endsWith(user.userId));
const callsOf = async (user: TestUser) => (await admin.from("arthur_calls").select("kind, status, slot").eq("user_id", user.userId)).data;

describe("dispatchArthurCalls", () => {
  let ready: TestUser, off: TestUser, blocked: TestUser, noDevice: TestUser, busy: TestUser;

  beforeAll(async () => {
    [ready, off, blocked, noDevice, busy] = await Promise.all([
      userWithDeadline("Essay"),
      userWithDeadline("Off", { calls: { enabled: false } }),
      userWithDeadline("Blocked", { access: { schedule: "off" } }),
      userWithDeadline("NoDevice", { subscribed: false }),
      userWithDeadline("Busy"),
    ]);
    await admin.from("voice_realtime_calls").insert({ user_id: busy.userId, started_at: new Date(NOON.getTime() - 60_000).toISOString() });
    await run();
  });

  it("rings with the reason, records the call and marks it missed", async () => {
    const alerts = alertsFor(ready);
    expect(alerts).toHaveLength(9);
    expect(alerts[0].payload.body).toBe("Essay is due in 6 hours and not submitted");
    expect(alerts[0].payload.url).toMatch(/^\/incoming-call\?at=\d+&call=[0-9a-f-]{36}&urgent=1$/);
    expect(await callsOf(ready)).toEqual([{ kind: "final_warning", status: "missed", slot: 1 }]);
    const activity = await admin.from("arthur_activity").select("summary").eq("user_id", ready.userId);
    expect(activity.data?.map((row) => row.summary)).toEqual(["I called you: Essay is due in 6 hours and not submitted"]);
    expect(activity.data?.some((row) => row.summary === PICKED_UP_SUMMARY)).toBe(false);
  });

  it.each([
    ["calls are off", () => off],
    ["he may not read the schedule", () => blocked],
    ["there is no device", () => noDevice],
    ["a call is already open", () => busy],
  ])("leaves a user alone when %s", async (_label, user) => {
    expect(alertsFor(user())).toHaveLength(0);
    expect(await callsOf(user())).toEqual([]);
  });

  it("settles a call left ringing, so it cannot block the next one", async () => {
    const stuck = await userWithDeadline("Stuck");
    const old = await admin.from("arthur_calls").insert({ user_id: stuck.userId, local_day: "2026-01-01", slot: 1, kind: "no_study", item_key: "study:old", urgent: false, reason: "r", opening_line: "o", created_at: new Date(Date.now() - 3_600_000).toISOString() });
    expect(old.error).toBeNull();
    await run();
    expect(alertsFor(stuck).length).toBeGreaterThan(0);
    expect((await callsOf(stuck))?.map((call) => call.status)).toEqual(["missed", "missed"]);
  });

  it("does not ring again about the same thing on the next check", async () => {
    sent.length = 0;
    await run();
    expect(alertsFor(ready)).toHaveLength(0);
  });
});
