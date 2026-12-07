import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const state = vi.hoisted(() => ({ signedIn: true, recent: 0, devices: [] as unknown[], after: vi.fn(), record: vi.fn(), insertError: null as null | Error }));

const supabase = {
  from: (table: string) => {
    const result = table === "arthur_activity" ? { count: state.recent, error: null } : { data: state.devices, error: null };
    const chain = { insert: async (row: unknown) => (state.record(row), { error: state.insertError }), select: () => chain, eq: () => chain, gte: () => chain, then: (resolve: (value: unknown) => unknown) => resolve(result) };
    return chain;
  },
};

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: state.after }));
vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedContext: async () => (state.signedIn ? { supabase, user: { id: "user-1" } } : NextResponse.json({}, { status: 401 })),
}));
vi.mock("@/lib/push/send-push", () => ({ sendPush: vi.fn() }));

const { POST } = await import("../arthur/calls/test/route");
const post = (body: unknown) => POST(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }));
const good = { urgent: false, stack: false };

beforeEach(() => {
  Object.assign(state, { signedIn: true, recent: 0, devices: [{ id: "s1" }], insertError: null });
  state.after.mockReset();
  state.record.mockReset();
});

describe("test call route", () => {
  it("rings after the response, and records it", async () => {
    expect((await post(good)).status).toBe(200);
    expect(state.after).toHaveBeenCalledTimes(1);
    expect(state.record).toHaveBeenCalledWith(expect.objectContaining({ user_id: "user-1", kind: "call" }));
  });

  it.each([
    ["signed out", () => (state.signedIn = false), good, 401],
    ["a bad body", () => undefined, { urgent: "yes" }, 400],
    ["no devices", () => (state.devices = []), good, 400],
    ["too many tries", () => (state.recent = 5), good, 429],
    ["the attempt cannot be recorded", () => (state.insertError = new Error("no")), good, 500],
  ])("does not ring when %s", async (_label, arrange, body, status) => {
    arrange();
    expect((await post(body)).status).toBe(status);
    expect(state.after).not.toHaveBeenCalled();
  });
});
