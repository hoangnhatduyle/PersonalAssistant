// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ intake: vi.fn(), limit: vi.fn(), transcribe: vi.fn() }));

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" }, requireEnv: () => "key" }));
vi.mock("@/lib/api/auth", () => ({ requireAuthenticatedContext: async () => ({ supabase: {}, user: { id: "user-1" } }) }));
vi.mock("@/lib/voice/session", () => ({ intakeVoiceTurn: calls.intake }));
vi.mock("@/lib/voice/deepgram", () => ({ transcribeAudio: calls.transcribe }));
vi.mock("@/lib/voice/rate-limit", () => ({ checkVoiceTurnRateLimit: calls.limit }));

const { POST } = await import("../voice/route");

const ID = "11111111-1111-4111-8111-111111111111";
const post = (query = "") =>
  POST(new Request(`http://localhost/api/voice${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript: "hello" }) }));

beforeEach(() => {
  for (const mock of Object.values(calls)) mock.mockReset();
  calls.limit.mockResolvedValue({ allowed: true });
  calls.intake.mockResolvedValue({ sessionId: "s", state: "Responding", message: "Hello, sir." });
});

describe("POST /api/voice", () => {
  it("refuses over the limit before any paid work", async () => {
    calls.limit.mockResolvedValue({ allowed: false });
    expect((await post()).status).toBe(429);
    expect(calls.intake).not.toHaveBeenCalled();
  });

  it("passes on the page being viewed", async () => {
    expect((await post(`?page=deadline&id=${ID}`)).status).toBe(201);
    expect(calls.intake.mock.calls[0][3]).toMatchObject({ page: { kind: "deadline", id: ID } });
  });

  it("runs the turn without a page when the query makes no sense", async () => {
    await post("?page=deadline&id=drop-table");
    expect(calls.intake.mock.calls[0][3].page).toBeNull();
  });
});
