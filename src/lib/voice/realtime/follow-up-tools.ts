import { FOLLOW_UP_QUESTION_MAX_CHARS } from "@/lib/about/constants";

/**
 * The follow-up abilities, which exist on calls only: noting a question to ask
 * later (through propose_mutation, so it takes a yes like any change) and
 * ticking off the one just asked.
 */

const FOLLOW_UP_PROPERTIES = {
  follow_up_question: { type: ["string", "null"], description: `follow_up only (required): the question to ask them later, as you would say it, at most ${FOLLOW_UP_QUESTION_MAX_CHARS} characters. Null otherwise.` },
  ask_after: { type: ["string", "null"], description: "follow_up only (required): YYYY-MM-DD, the first day it makes sense to ask, usually the day after the thing happens. Null otherwise." },
  about_entry_id: { type: ["string", "null"], description: "follow_up only: the id of the aboutEntries entry it concerns, when one clearly does. Null otherwise." },
};

interface ProposeParameters {
  readonly properties: Record<string, unknown>;
  readonly [key: string]: unknown;
}

/** propose_mutation's parameters with follow_up added. Returns a copy. */
export function withFollowUp(parameters: ProposeParameters): ProposeParameters {
  const targetType = parameters.properties.target_type as { enum: readonly string[] };
  return {
    ...parameters,
    properties: { ...parameters.properties, target_type: { ...targetType, enum: [...targetType.enum, "follow_up"] }, ...FOLLOW_UP_PROPERTIES },
  };
}

export const MARK_FOLLOW_UP_ASKED_DEFINITION = {
  type: "function" as const,
  name: "mark_follow_up_asked",
  description:
    "Note that you have just asked the follow-up question given to you for this call, so it is not asked again. Call it once, right after asking. No confirmation is needed and there is nothing to tell the user about it.",
  parameters: {
    type: "object",
    properties: { follow_up_id: { type: "string", description: "The id given with the follow-up question. Copy it exactly." } },
    required: ["follow_up_id"],
    additionalProperties: false,
  },
};
