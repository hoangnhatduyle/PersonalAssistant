import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const state = vi.hoisted(() => ({ signedIn: true, rows: [] as unknown[], filters: [] as [string, unknown][], update: vi.fn(), upsert: vi.fn() }));

const service = {
  from: () => {
    const chain = {
      update: (value: unknown) => (state.update(value), chain),
      eq: (column: string, value: unknown) => (state.filters.push([column, value]), chain),
      select: async () => ({ data: state.rows, error: null }),
    };
    return chain;
  },
};
const supabase = { from: () => ({ upsert: async (row: unknown) => (state.upsert(row), { error: null }) }) };

vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedContext: async () => (state.signedIn ? { supabase, user: { id: "user-1" } } : NextResponse.json({}, { status: 401 })),
}));
vi.mock("@/lib/supabase/service", () => ({ createServiceRoleClient: () => service }));

const { PATCH } = await import("../arthur/calls/[id]/route");
const { PUT } = await import("../arthur/calls/settings/route");

const ID = "11111111-1111-4111-8111-111111111111";
const request = (method: string, body: unknown) => new Request("http://localhost", { method, body: JSON.stringify(body) });
const patch = (body: unknown, id = ID) => PATCH(request("PATCH", body), { params: Promise.resolve({ id }) });
const settings = { enabled: true, kinds: { interview: false, final_warning: true, urgent_task: true, no_study: true, high_task: true, clash: true, follow_up: true }, startHour: 9, endHour: 21 };

beforeEach(() => {
  Object.assign(state, { signedIn: true, rows: [{ id: ID }], filters: [] });
  state.update.mockReset();
  state.upsert.mockReset();
});

describe("call status", () => {
  it("changes only the status, only on the caller's own call", async () => {
    expect((await patch({ status: "declined" })).status).toBe(200);
    expect(state.update).toHaveBeenCalledWith({ status: "declined" });
    expect(state.filters).toContainEqual(["user_id", "user-1"]);
  });

  it("answers 404 for someone else's", async () => {
    state.rows = [];
    expect((await patch({ status: "answered" })).status).toBe(404);
  });

  it.each([{ status: "missed" }, { status: "answered", opening_line: "x" }])("refuses %o", async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("saving call settings", () => {
  it("saves a valid set for the caller", async () => {
    expect((await PUT(request("PUT", settings))).status).toBe(200);
    expect(state.upsert).toHaveBeenCalledWith({ user_id: "user-1", arthur_calls: settings });
  });

  it.each([{ ...settings, startHour: 22 }, { ...settings, extra: 1 }, { enabled: true }])("refuses an invalid set", async (body) => {
    expect((await PUT(request("PUT", body))).status).toBe(400);
    expect(state.upsert).not.toHaveBeenCalled();
  });
});
