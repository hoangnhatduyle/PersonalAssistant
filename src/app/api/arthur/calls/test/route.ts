import { after } from "next/server";
import { z } from "zod";
import { rateLimitedResponse, serverErrorResponse, successResponse, validationErrorResponse } from "@/lib/api/response";
import { requireAuthenticatedContext } from "@/lib/api/auth";
import { wasPickedUp } from "@/lib/arthur-calls/picked-up";
import { ringDevices } from "@/lib/arthur-calls/ring";
import { sendPush } from "@/lib/push/send-push";

/** The delay plus the longest burst must finish inside this. */
export const maxDuration = 60;

/** Time to press the button and lock the phone. */
const LOCK_DELAY_MS = 10_000;
const TEST_SUMMARY = "Test call: I rang your devices.";
const TEST_LIMIT = 5;
const TEST_WINDOW_MS = 10 * 60_000;

const bodySchema = z.object({ urgent: z.boolean() }).strict();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** POST /api/arthur/calls/test -- "Ring me now": a push call to the caller's own devices. */
export async function POST(request: Request) {
  const ctx = await requireAuthenticatedContext();
  if (!("supabase" in ctx)) return ctx;
  const { supabase, user } = ctx;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationErrorResponse("urgent must be true or false");
  const { urgent } = parsed.data;

  try {
    const since = new Date(Date.now() - TEST_WINDOW_MS).toISOString();
    const countRecent = async () => {
      const recent = await supabase.from("arthur_activity").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("summary", TEST_SUMMARY).gte("created_at", since);
      if (recent.error) throw recent.error;
      return recent.count ?? 0;
    };
    const tooMany = () => rateLimitedResponse("That is enough test calls for now. Try again in a few minutes.");
    if ((await countRecent()) >= TEST_LIMIT) return tooMany();

    const devices = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", user.id);
    if (devices.error) throw devices.error;
    if (!devices.data?.length) return validationErrorResponse("Turn on notifications on a device first.");

    // Recorded before ringing, then counted again: requests sent together cannot
    // all slip under the limit, and one that cannot be recorded does not ring.
    const record = await supabase.from("arthur_activity").insert({ user_id: user.id, kind: "call", summary: TEST_SUMMARY });
    if (record.error) throw record.error;
    if ((await countRecent()) > TEST_LIMIT) return tooMany();
    const sentAt = Date.now() + LOCK_DELAY_MS;
    const rows = devices.data;
    after(async () => {
      await sleep(LOCK_DELAY_MS);
      const { goneIds } = await ringDevices(
        rows,
        { callId: String(sentAt), reason: "This is your test call, sir.", url: `/incoming-call?at=${sentAt}${urgent ? "&urgent=1" : ""}`, alerts: urgent ? 8 : 5 },
        // Only a pick-up after this call began counts, not one from the test before it.
        { send: sendPush, sleep, isPickedUp: () => wasPickedUp(supabase, user.id, new Date(sentAt - 1000)) },
      );
      if (goneIds.length) await supabase.from("push_subscriptions").delete().in("id", goneIds);
    });

    return successResponse({ devices: rows.length, startsInSeconds: LOCK_DELAY_MS / 1000 });
  } catch (error) {
    return serverErrorResponse("test call failed", error);
  }
}
