import type { SupabaseClient } from "@supabase/supabase-js";
import { collectCandidates } from "@/lib/arthur-calls/candidates";
import { loadCallSources } from "@/lib/arthur-calls/load";
import { wasPickedUp } from "@/lib/arthur-calls/picked-up";
import { ringDevices, type RingDeps } from "@/lib/arthur-calls/ring";
import { selectCall, type CallRecord } from "@/lib/arthur-calls/select";
import { resolveCallSettings } from "@/lib/arthur-calls/settings";
import { resolveAccess } from "@/lib/assistant/access";
import { recordActivity } from "@/lib/assistant/activity";
import type { Database } from "@/lib/supabase/types";
import { loadCallBudget } from "@/lib/voice/realtime/budget";
import { REALTIME_MAX_CALL_SECONDS } from "@/lib/voice/realtime/constants";

type Client = SupabaseClient<Database>;
type Deps = Pick<RingDeps, "send" | "sleep"> & { now?: () => Date };

/** A burst lasts under a minute; nothing else rings for this long after one starts. */
const STILL_RINGING_MS = 2 * 60_000;
const DUPLICATE = "23505";

/** Places one user's call, if there is a reason and room for one. */
async function callUser(supabase: Client, userId: string, prefs: { timezone: string | null; calls: unknown; access: unknown }, deps: Deps): Promise<boolean> {
  const now = deps.now?.() ?? new Date();
  const settings = resolveCallSettings(prefs.calls);
  if (!settings.enabled) return false;
  const timeZone = prefs.timezone ?? "UTC";

  const devices = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  if (devices.error) throw new Error(`devices: ${devices.error.message}`);
  if (!devices.data.length) return false;

  // No ringing about a call that could not be answered, or over one in progress.
  const open = await supabase
    .from("voice_realtime_calls")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("ended_at", null)
    .gte("started_at", new Date(now.getTime() - REALTIME_MAX_CALL_SECONDS * 1000).toISOString());
  if (open.error) throw new Error(`open call: ${open.error.message}`);
  if ((open.count ?? 0) > 0 || !(await loadCallBudget(supabase, userId, timeZone, now)).allowed) return false;

  // A screen opened and then left alone stays "ringing"; only one call may be, so settle old ones.
  const settled = await supabase.from("arthur_calls").update({ status: "missed" }).eq("user_id", userId).eq("status", "ringing").lt("created_at", new Date(Date.now() - STILL_RINGING_MS).toISOString());
  if (settled.error) throw new Error(`settle calls: ${settled.error.message}`);

  const history = await supabase.from("arthur_calls").select("item_key, local_day, status, created_at").eq("user_id", userId);
  if (history.error) throw new Error(`call history: ${history.error.message}`);
  if (history.data.some((call) => call.status === "ringing" && Date.now() - Date.parse(call.created_at) < STILL_RINGING_MS)) return false;

  const sources = await loadCallSources(supabase, userId, resolveAccess(prefs.access), settings.kinds.interview, timeZone, now);
  const chosen = selectCall({
    ...collectCandidates(sources, now, timeZone, settings),
    history: history.data.map((call) => ({ itemKey: call.item_key, localDay: call.local_day, status: call.status as CallRecord["status"], createdAt: call.created_at })),
    settings,
    now,
    timeZone,
  });
  if (!chosen) return false;
  const { candidate, slot, localDay } = chosen;

  // The row is the claim: a run happening at the same time loses, as only one call may be ringing.
  const claim = await supabase
    .from("arthur_calls")
    .insert({ user_id: userId, local_day: localDay, slot, kind: candidate.kind, item_key: candidate.itemKey, urgent: candidate.urgent, reason: candidate.reason, opening_line: candidate.openingLine })
    .select("id")
    .single();
  if (claim.error) {
    if (claim.error.code === DUPLICATE) return false;
    throw new Error(`call claim: ${claim.error.message}`);
  }
  const callId = claim.data.id;
  await recordActivity(supabase, userId, "call", `I called you: ${candidate.reason}`);

  const sentAt = Date.now();
  const isPickedUp = () => wasPickedUp(supabase, userId, new Date(sentAt - 1000));
  const { goneIds } = await ringDevices(
    devices.data,
    { callId, reason: candidate.reason, url: `/incoming-call?at=${sentAt}&call=${callId}${candidate.urgent ? "&urgent=1" : ""}`, alerts: candidate.urgent ? 8 : 5 },
    { send: deps.send, sleep: deps.sleep, isPickedUp },
  );
  if (goneIds.length) await supabase.from("push_subscriptions").delete().eq("user_id", userId).in("id", goneIds);

  // Only a call still ringing: an answer or a "Not now" has the last word.
  if (!(await isPickedUp())) await supabase.from("arthur_calls").update({ status: "missed" }).eq("id", callId).eq("status", "ringing");
  return true;
}

/**
 * The scheduled check: every user who has calls on. Takes a service-role
 * client. Users are rung side by side, and one failure does not stop the rest.
 */
export async function dispatchArthurCalls(supabase: Client, deps: Deps): Promise<{ placed: number; failed: number }> {
  const wanted = await supabase.from("user_preferences").select("user_id, timezone, arthur_calls, arthur_access").eq("arthur_calls->>enabled", "true");
  if (wanted.error) throw new Error(`call preferences: ${wanted.error.message}`);

  const outcomes = await Promise.allSettled(
    wanted.data.map((row) => callUser(supabase, row.user_id, { timezone: row.timezone, calls: row.arthur_calls, access: row.arthur_access }, deps)),
  );
  for (const outcome of outcomes) {
    if (outcome.status === "rejected") console.error("Arthur call check failed:", outcome.reason instanceof Error ? outcome.reason.message : outcome.reason);
  }
  return {
    placed: outcomes.filter((outcome) => outcome.status === "fulfilled" && outcome.value).length,
    failed: outcomes.filter((outcome) => outcome.status === "rejected").length,
  };
}
