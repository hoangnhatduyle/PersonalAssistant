import { describe, expect, it, vi } from "vitest";
import { ringDevices, ALERT_TTL_SECONDS, ALERT_GAP_MS } from "@/lib/arthur-calls/ring";
import type { PushPayload, PushSendResult, PushSubscriptionRecord } from "@/lib/push/send-push";

const phone = { id: "s1", endpoint: "https://push.example/1", p256dh: "k", auth: "a" };
const laptop = { ...phone, id: "s2", endpoint: "https://push.example/2" };

function setup(outcome: (endpoint: string) => PushSendResult["status"] = () => "sent") {
  const send = vi.fn<(s: PushSubscriptionRecord, p: PushPayload, ttl?: number) => Promise<PushSendResult>>(async (s) => ({ status: outcome(s.endpoint), reason: "x" }) as PushSendResult);
  const sleep = vi.fn(async () => undefined);
  return { send, sleep };
}
const call = { reason: "A test.", url: "/incoming-call?at=1", callId: "c1", alerts: 3, stack: false };

describe("ringDevices", () => {
  it("sends the alerts with a gap between them, then a missed call", async () => {
    const deps = setup();
    await ringDevices([phone], call, deps);
    expect(deps.send.mock.calls.map(([, p]) => p.title)).toEqual(["\u{1F4DE} Arthur is calling", "\u{1F4DE} Arthur is calling", "\u{1F4DE} Arthur is calling", "Missed call from Arthur"]);
    expect(deps.send.mock.calls[0][2]).toBe(ALERT_TTL_SECONDS);
    expect(deps.send.mock.calls[3][2]).toBeUndefined();
    expect(deps.sleep).toHaveBeenCalledTimes(3);
    expect(deps.sleep).toHaveBeenCalledWith(ALERT_GAP_MS);
  });

  it("replaces one alert with the next, or stacks them when asked", async () => {
    const replacing = setup();
    await ringDevices([phone], call, replacing);
    expect(new Set(replacing.send.mock.calls.map(([, p]) => p.tag)).size).toBe(1);
    expect(replacing.send.mock.calls[1][1].renotify).toBe(true);

    const stacking = setup();
    await ringDevices([phone], { ...call, stack: true }, stacking);
    expect(new Set(stacking.send.mock.calls.slice(0, 3).map(([, p]) => p.tag)).size).toBe(3);
  });

  it("drops a dead device and reports it", async () => {
    const deps = setup((endpoint) => (endpoint === laptop.endpoint ? "gone" : "sent"));
    const result = await ringDevices([phone, laptop], call, deps);
    expect(result.goneIds).toEqual(["s2"]);
    expect(deps.send.mock.calls.filter(([s]) => s.endpoint === laptop.endpoint)).toHaveLength(1);
  });
});
