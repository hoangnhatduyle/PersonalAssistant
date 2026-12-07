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
const call = { reason: "A test.", url: "/incoming-call?at=1", callId: "c1", alerts: 3 };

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

  it("gives each alert its own tag in one group, so all buzz and one remains", async () => {
    const deps = setup();
    await ringDevices([phone], call, deps);
    const payloads = deps.send.mock.calls.map(([, p]) => p);
    expect(new Set(payloads.map((p) => p.tag)).size).toBe(4);
    expect(new Set(payloads.map((p) => p.group)).size).toBe(1);
  });

  it("stops as soon as the call is picked up, with no missed call", async () => {
    const deps = setup();
    const isPickedUp = vi.fn(async () => true);
    await ringDevices([phone], call, { ...deps, isPickedUp });
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it("drops a dead device and reports it", async () => {
    const deps = setup((endpoint) => (endpoint === laptop.endpoint ? "gone" : "sent"));
    const result = await ringDevices([phone, laptop], call, deps);
    expect(result.goneIds).toEqual(["s2"]);
    expect(deps.send.mock.calls.filter(([s]) => s.endpoint === laptop.endpoint)).toHaveLength(1);
  });
});
