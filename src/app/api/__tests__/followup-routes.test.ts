import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const state = vi.hoisted(() => ({ signedIn: true, list: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  requireAuthenticatedContext: async () => (state.signedIn ? { supabase: {}, user: { id: "user-1" } } : NextResponse.json({}, { status: 401 })),
}));
vi.mock("@/lib/about/followups", () => ({ listFollowUps: state.list, dismissFollowUp: state.dismiss }));

const { GET } = await import("../about/followups/route");
const { PATCH } = await import("../about/followups/[id]/route");

const ID = "11111111-1111-4111-8111-111111111111";
const patch = (id: string, body: unknown) => PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  state.signedIn = true;
  state.list.mockReset().mockResolvedValue([]);
  state.dismiss.mockReset().mockResolvedValue(true);
});

describe("follow-up routes", () => {
  it("lists the caller's own", async () => {
    await expect((await GET()).json()).resolves.toMatchObject({ data: [] });
    expect(state.list).toHaveBeenCalledWith({}, "user-1");
  });

  it("dismisses one of the caller's own", async () => {
    expect((await patch(ID, { status: "dismissed" })).status).toBe(200);
    expect(state.dismiss).toHaveBeenCalledWith({}, "user-1", ID);
  });

  it("refuses anything else", async () => {
    expect((await patch(ID, { status: "asked" })).status).toBe(400);
    expect((await patch(ID, { status: "dismissed", question: "changed" })).status).toBe(400);
    expect((await patch("nope", { status: "dismissed" })).status).toBe(404);
    expect(state.dismiss).not.toHaveBeenCalled();
    state.dismiss.mockResolvedValue(false);
    expect((await patch(ID, { status: "dismissed" })).status).toBe(404);
  });

  it("needs a signed-in user", async () => {
    state.signedIn = false;
    expect((await GET()).status).toBe(401);
    expect((await patch(ID, { status: "dismissed" })).status).toBe(401);
  });
});
