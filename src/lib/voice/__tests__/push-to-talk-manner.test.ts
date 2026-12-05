import { describe, expect, it } from "vitest";
import { PUSH_TO_TALK_BUTLER_MANNER } from "../push-to-talk-manner";

describe("push-to-talk wording", () => {
  it("keeps it to a quick errand: polite, brief, no small talk of its own", () => {
    expect(PUSH_TO_TALK_BUTLER_MANNER).toMatch(/"sir"/);
    expect(PUSH_TO_TALK_BUTLER_MANNER).toMatch(/brief/i);
    expect(PUSH_TO_TALK_BUTLER_MANNER).toMatch(/do not start small talk/i);
  });
});
