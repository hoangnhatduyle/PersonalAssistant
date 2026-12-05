// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/types";
import { VOICE_TURN_RATE_LIMIT_MAX } from "@/lib/voice/constants";
import { checkVoiceTurnRateLimit } from "@/lib/voice/rate-limit";
import { adminClient, createAuthenticatedUser, type TestUser } from "./helpers";

const typed = (user: TestUser) => user.client as unknown as SupabaseClient<Database>;

// Traces: migration 0069_voice_turn_rate_limit, src/lib/voice/rate-limit.ts.
describe("push-to-talk rate limit", () => {
  const admin = adminClient();
  let alice: TestUser;
  let bob: TestUser;

  beforeAll(async () => {
    alice = await createAuthenticatedUser();
    bob = await createAuthenticatedUser();
  });

  it("counts each allowed turn and refuses once the window is full", async () => {
    await admin.from("voice_turn_requests").insert(Array.from({ length: VOICE_TURN_RATE_LIMIT_MAX - 1 }, () => ({ user_id: alice.userId })));
    expect(await checkVoiceTurnRateLimit(typed(alice), alice.userId)).toEqual({ allowed: true });
    expect(await checkVoiceTurnRateLimit(typed(alice), alice.userId)).toEqual({ allowed: false });
    expect(await checkVoiceTurnRateLimit(typed(bob), bob.userId)).toEqual({ allowed: true });
  });

  it("keeps a caller from reading, clearing or forging another's count", async () => {
    expect((await typed(bob).from("voice_turn_requests").select("id").eq("user_id", alice.userId)).data).toEqual([]);
    expect((await typed(alice).from("voice_turn_requests").delete().eq("user_id", alice.userId)).error).not.toBeNull();
    expect((await typed(bob).from("voice_turn_requests").insert({ user_id: alice.userId })).error).not.toBeNull();
  });
});
