import { afterEach, describe, expect, it, vi } from "vitest";
import { purgeVoiceLabStorage } from "../purge-voice-lab-storage";

describe("purgeVoiceLabStorage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("deletes only the caches the voice test filled, and its leftover flag", async () => {
    const remove = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("caches", { delete: remove });
    localStorage.setItem("voice-lab:stage", "speaking");
    localStorage.setItem("unrelated", "kept");

    await purgeVoiceLabStorage();

    expect(remove.mock.calls.map(([name]) => name)).toEqual(["transformers-cache", "kokoro-voices"]);
    expect(localStorage.getItem("voice-lab:stage")).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("kept");
  });

  it("does nothing where the browser has no cache storage", async () => {
    vi.stubGlobal("caches", undefined);
    await expect(purgeVoiceLabStorage()).resolves.toBeUndefined();
  });

  it("never lets a storage failure reach the page", async () => {
    vi.stubGlobal("caches", { delete: vi.fn().mockRejectedValue(new Error("denied")) });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(purgeVoiceLabStorage()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
