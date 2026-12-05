// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAccess } from "@/lib/assistant/access";

const state = vi.hoisted(() => ({ stored: null as unknown, signedIn: true }));
const calls = vi.hoisted(() => ({ openai: vi.fn(), compute: vi.fn(), save: vi.fn(), from: vi.fn(), record: vi.fn(), list: vi.fn(), backup: vi.fn() }));
vi.mock("@/lib/assistant/activity", () => ({ recordActivity: calls.record, listActivity: calls.list, lastBackupVoiceAt: calls.backup }));

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" }, requireEnv: () => "key" }));
vi.mock("@/lib/api/auth", async () => {
  const { unauthorizedResponse } = await import("@/lib/api/response");
  return { requireAuthenticatedContext: async () => (state.signedIn ? { supabase: { from: calls.from }, user: { id: "user-1" } } : unauthorizedResponse()) };
});
vi.mock("@/lib/assistant/access-server", () => ({ loadArthurAccess: async () => resolveAccess(state.stored), saveArthurAccessLevel: calls.save }));
vi.mock("openai", () => ({ default: class { chat = { completions: { create: calls.openai } }; } }));
vi.mock("@/lib/weekly-review/compute-weekly-review", () => ({ computeWeeklyReview: calls.compute }));
vi.mock("@/lib/weekly-review/generate-narrative", () => ({ generateNarrative: async () => "A quiet week." }));

const { POST: intelligence } = await import("../intelligence/route");
const { POST: weeklyReview } = await import("../weekly-review/route");
const { GET, PATCH } = await import("../arthur/access/route");
const { GET: activity } = await import("../arthur/activity/route");

const patch = (body: unknown) => PATCH(new Request("http://localhost/api/arthur/access", { method: "PATCH", body: JSON.stringify(body) }));

beforeEach(() => {
  state.stored = null;
  state.signedIn = true;
  for (const mock of Object.values(calls)) mock.mockReset();
  calls.compute.mockResolvedValue({ data: { weekKey: "2026-10-11" }, recommendations: [] });
  calls.save.mockResolvedValue(resolveAccess({ email: "off" }));
});

describe("the briefing and weekly review respect Arthur's access", () => {
  it.each([
    ["briefing", intelligence],
    ["weekly review", weeklyReview],
  ])("refuses the %s when My schedule is Off, reading nothing and calling no model", async (_name, post) => {
    state.stored = { schedule: "off" };
    const response = await post();
    expect(response.status).toBe(403);
    expect(calls.from).not.toHaveBeenCalled();
    expect(calls.compute).not.toHaveBeenCalled();
    expect(calls.openai).not.toHaveBeenCalled();
  });

  it.each([
    [null, true],
    [{ email: "off" }, false],
  ])("includes email in the weekly review only when shared (%o)", async (stored, includeEmails) => {
    state.stored = stored;
    expect((await weeklyReview()).status).toBe(200);
    expect(calls.compute).toHaveBeenCalledWith(expect.anything(), "user-1", expect.any(Date), { includeEmails });
  });
});

describe("/api/arthur/access", () => {
  it("needs a signed-in user", async () => {
    state.signedIn = false;
    expect((await GET()).status).toBe(401);
    expect((await patch({ area: "email", level: "off" })).status).toBe(401);
    expect(calls.save).not.toHaveBeenCalled();
  });

  it("returns the access in force", async () => {
    state.stored = { people: "off" };
    await expect((await GET()).json()).resolves.toMatchObject({ data: { people: "off", schedule: "propose" } });
  });

  it("saves one valid choice for the caller only", async () => {
    const response = await patch({ area: "email", level: "off", user_id: "someone-else" });
    expect(response.status).toBe(200);
    expect(calls.save).toHaveBeenCalledWith(expect.anything(), "user-1", { area: "email", level: "off" });
  });

  it.each([{ area: "people", level: "propose" }, { area: "employers", level: "read" }, {}, null])("rejects %o", async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(calls.save).not.toHaveBeenCalled();
  });
});

describe("the activity record", () => {
  it("notes a weekly review only once it has been made", async () => {
    calls.compute.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await weeklyReview();
    expect(calls.record).not.toHaveBeenCalled();
    await weeklyReview();
    expect(calls.record).toHaveBeenCalledWith(expect.anything(), "user-1", "weekly_review", expect.any(String));
  });

  it("is served a page at a time to its owner only", async () => {
    calls.list.mockResolvedValue({ rows: [], total: 0 });
    calls.backup.mockResolvedValue(null);
    const response = await activity(new Request("http://localhost/api/arthur/activity?page=2"));
    await expect(response.json()).resolves.toMatchObject({ data: { rows: [], total: 0, backupVoiceAt: null } });
    expect(calls.list).toHaveBeenCalledWith(expect.anything(), "user-1", 2, 20);
    state.signedIn = false;
    expect((await activity(new Request("http://localhost/api/arthur/activity"))).status).toBe(401);
  });

  it.each(["0", "-1", "abc", "1000000"])("falls back to a sensible page for %s", async (page) => {
    calls.list.mockResolvedValue({ rows: [], total: 0 });
    await activity(new Request(`http://localhost/api/arthur/activity?page=${page}`));
    const asked = calls.list.mock.calls.at(-1)?.[2] as number;
    expect(asked).toBeGreaterThanOrEqual(1);
    expect(asked).toBeLessThanOrEqual(1000);
  });
});
