import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markCallHandled, takePendingCall } from "@/lib/arthur-calls/pending";

let stored: string | null = null;
const cache = {
  match: async () => (stored === null ? undefined : new Response(stored)),
  delete: async () => void (stored = null),
};
const put = (entry: object) => (stored = JSON.stringify({ url: "/incoming-call?at=7", savedAt: Date.now(), tapped: false, ...entry }));

describe("takePendingCall", () => {
  beforeEach(() => {
    stored = null;
    localStorage.clear();
    vi.stubGlobal("caches", { open: async () => cache });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("hands over a ringing call once", async () => {
    put({});
    await expect(takePendingCall()).resolves.toBe("/incoming-call?at=7");
    await expect(takePendingCall()).resolves.toBeNull();
  });

  it.each([
    ["it stopped ringing", { savedAt: Date.now() - 61_000 }],
    ["it points elsewhere", { url: "https://evil.example" }],
  ])("ignores one when %s", async (_label, entry) => {
    put(entry);
    await expect(takePendingCall()).resolves.toBeNull();
  });

  it("does not bring back a call already dealt with, unless an alert was tapped", async () => {
    markCallHandled(7);
    put({});
    await expect(takePendingCall()).resolves.toBeNull();
    put({ tapped: true });
    await expect(takePendingCall()).resolves.toBe("/incoming-call?at=7");
  });
});
