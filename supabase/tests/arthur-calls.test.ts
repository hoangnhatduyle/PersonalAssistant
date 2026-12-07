import { beforeAll, describe, expect, it } from "vitest";
import { adminClient, createAuthenticatedUser, type TestUser } from "./helpers";

const row = (userId: string, extra: Record<string, unknown> = {}) => ({
  user_id: userId,
  local_day: "2026-06-15",
  slot: 1,
  status: "answered",
  kind: "no_study",
  item_key: "study:a",
  urgent: false,
  reason: "Nothing booked.",
  opening_line: "Nothing is booked, sir.",
  ...extra,
});

describe("arthur_calls", () => {
  let owner: TestUser;
  let other: TestUser;
  const admin = adminClient();

  beforeAll(async () => {
    [owner, other] = await Promise.all([createAuthenticatedUser(), createAuthenticatedUser()]);
    const { error } = await admin.from("arthur_calls").insert(row(owner.userId));
    if (error) throw new Error(error.message);
  });

  it("lets the owner read their calls and nobody else", async () => {
    expect((await owner.client.from("arthur_calls").select("id")).data).toHaveLength(1);
    expect((await other.client.from("arthur_calls").select("id")).data).toHaveLength(0);
  });

  it("lets only the server write", async () => {
    const insert = await owner.client.from("arthur_calls").insert(row(owner.userId, { local_day: "2026-06-16" }));
    expect(insert.error).not.toBeNull();
    const update = await owner.client.from("arthur_calls").update({ opening_line: "anything" }).eq("user_id", owner.userId);
    expect(update.error).not.toBeNull();
  });

  it.each([
    ["the same item twice in a day", { slot: 2, urgent: true }],
    ["a second call that is not urgent", { slot: 2, item_key: "study:c" }],
    ["a third call", { slot: 3, urgent: true, item_key: "study:d" }],
  ])("refuses %s", async (_label, extra) => {
    const { error } = await admin.from("arthur_calls").insert(row(owner.userId, extra));
    expect(error).not.toBeNull();
  });

  it("lets only one call ring at a time, and a missed one gives its slot back", async () => {
    const day = { local_day: "2026-06-17" };
    expect((await admin.from("arthur_calls").insert(row(owner.userId, { ...day, status: "ringing", item_key: "study:r1" }))).error).toBeNull();
    expect((await admin.from("arthur_calls").insert(row(owner.userId, { ...day, status: "ringing", item_key: "study:r2" }))).error).not.toBeNull();
    await admin.from("arthur_calls").update({ status: "missed" }).eq("user_id", owner.userId).eq("item_key", "study:r1");
    expect((await admin.from("arthur_calls").insert(row(owner.userId, { ...day, status: "ringing", item_key: "study:r2" }))).error).toBeNull();
  });

  it("allows one urgent second call", async () => {
    const { error } = await admin.from("arthur_calls").insert(row(owner.userId, { slot: 2, urgent: true, kind: "final_warning", item_key: "final:a" }));
    expect(error).toBeNull();
  });
});
