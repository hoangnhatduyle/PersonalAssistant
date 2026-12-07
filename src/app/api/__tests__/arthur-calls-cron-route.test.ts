import { beforeEach, describe, expect, it, vi } from "vitest";

const dispatch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/arthur-calls/dispatch", () => ({ dispatchArthurCalls: dispatch }));
vi.mock("@/lib/env", () => ({ requireEnv: () => "secret" }));
vi.mock("@/lib/push/send-push", () => ({ sendPush: vi.fn() }));
vi.mock("@/lib/supabase/service", () => ({ createServiceRoleClient: () => ({}) }));

const { POST } = await import("../cron/arthur-calls/route");
const post = (authorization?: string) => POST(new Request("http://localhost", { method: "POST", headers: authorization ? { authorization } : {} }));

describe("Arthur calls cron route", () => {
  beforeEach(() => {
    dispatch.mockReset().mockResolvedValue({ placed: 1, failed: 0 });
  });

  it.each([undefined, "Bearer wrong"])("refuses %s", async (authorization) => {
    expect((await post(authorization)).status).toBe(401);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs the check for the scheduler", async () => {
    await expect((await post("Bearer secret")).json()).resolves.toMatchObject({ data: { placed: 1 } });
  });
});
