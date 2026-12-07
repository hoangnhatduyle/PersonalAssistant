import type { PushPayload, PushSendResult, PushSubscriptionRecord } from "@/lib/push/send-push";

export const ALERT_GAP_MS = 5000;
/** An alert that arrives minutes late is not a ring any more. */
export const ALERT_TTL_SECONDS = 120;

export interface RingCall {
  callId: string;
  /** The line under the title, readable on the lock screen. */
  reason: string;
  /** App path the alert opens. */
  url: string;
  alerts: number;
  /** True keeps every alert on screen; false replaces each with the next. */
  stack: boolean;
}

export interface RingDeps {
  send: (subscription: PushSubscriptionRecord, payload: PushPayload, ttlSeconds?: number) => Promise<PushSendResult>;
  sleep: (ms: number) => Promise<unknown>;
}

type Device = PushSubscriptionRecord & { id: string };

/**
 * A push "call": a short burst of alerts, then one missed-call note. Returns
 * the ids of devices the push service says no longer exist.
 */
export async function ringDevices(devices: readonly Device[], call: RingCall, deps: RingDeps): Promise<{ goneIds: string[] }> {
  const goneIds = new Set<string>();
  const failures = new Map<string, number>();
  const tag = `arthur-call-${call.callId}`;

  const sendToAll = (payload: PushPayload, ttlSeconds?: number) =>
    Promise.all(
      devices
        // A device that failed twice is left out, so it cannot use up the call's time.
        .filter((device) => !goneIds.has(device.id) && (failures.get(device.id) ?? 0) < 2)
        .map(async (device) => {
          const outcome = await deps.send(device, payload, ttlSeconds);
          if (outcome.status === "gone") goneIds.add(device.id);
          else if (outcome.status === "failed") {
            failures.set(device.id, (failures.get(device.id) ?? 0) + 1);
            console.error("call alert failed:", outcome.reason);
          }
        }),
    );

  for (let alert = 1; alert <= call.alerts; alert += 1) {
    await sendToAll(
      { title: "\u{1F4DE} Arthur is calling", body: call.reason, url: call.url, tag: call.stack ? `${tag}-${alert}` : tag, renotify: true },
      ALERT_TTL_SECONDS,
    );
    await deps.sleep(ALERT_GAP_MS);
  }
  await sendToAll({ title: "Missed call from Arthur", body: call.reason, url: `${call.url}&missed=1`, tag });

  return { goneIds: [...goneIds] };
}
