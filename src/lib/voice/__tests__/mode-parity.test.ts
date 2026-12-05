import { describe, expect, it } from "vitest";
import { buildRealtimeTools, CALL_ONLY_TOOLS, EXCLUDED_FROM_CALL } from "@/lib/voice/realtime/tools";
import { CONVERSATION_TOOLS } from "@/lib/voice/tools";

describe("calls and push-to-talk offer the same abilities", () => {
  it("a call's tools are push-to-talk's, less the ones it cannot use, plus its own", () => {
    const shared = CONVERSATION_TOOLS.map((tool) => tool.name).filter((name) => !(EXCLUDED_FROM_CALL as readonly string[]).includes(name));
    expect(buildRealtimeTools().map((tool) => tool.name).sort()).toEqual([...shared, ...CALL_ONLY_TOOLS].sort());
  });

  it("both can save what the user asks him to remember", () => {
    const propose = buildRealtimeTools().find((tool) => tool.name === "propose_mutation");
    const properties = propose?.parameters.properties as Record<string, { enum?: string[] }>;
    expect(properties.target_type.enum).toContain("about_entry");
    for (const field of ["details", "about_category", "about_status", "grade", "reflection"]) expect(properties).toHaveProperty(field);
  });
});
