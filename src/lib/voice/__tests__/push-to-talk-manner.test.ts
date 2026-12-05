import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { loadPushToTalkManner, PUSH_TO_TALK_BUTLER_MANNER } from "../push-to-talk-manner";

function clientReturning(voicePersona: string | null): SupabaseClient<Database> {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: voicePersona ? { voice_persona: voicePersona } : null, error: null }),
  };
  return { from: () => query } as unknown as SupabaseClient<Database>;
}

describe("loadPushToTalkManner", () => {
  afterEach(() => vi.restoreAllMocks());

  it("adds the butler wording when Arthur is the chosen voice", async () => {
    expect(await loadPushToTalkManner(clientReturning("jarvis"), "user")).toBe(PUSH_TO_TALK_BUTLER_MANNER);
  });

  it.each(["classic", "coach", "calm", "direct", null])("adds nothing for %s", async (persona) => {
    expect(await loadPushToTalkManner(clientReturning(persona), "user")).toBe("");
  });

  it("logs and adds nothing when the preference cannot be read, so the turn still runs", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadPushToTalkManner({} as SupabaseClient<Database>, "user")).toBe("");
    expect(log).toHaveBeenCalledOnce();
  });

  it("keeps it to a quick errand: polite, brief, no small talk of its own", () => {
    expect(PUSH_TO_TALK_BUTLER_MANNER).toMatch(/"sir"/);
    expect(PUSH_TO_TALK_BUTLER_MANNER).toMatch(/brief/i);
  });
});
