import { z } from "zod";

/**
 * What the user lets Arthur see and offer to change, area by area. Pure rules:
 * safe to import from the browser. Anything not listed here is never shared.
 */

export const ACCESS_AREAS = ["schedule", "about", "email", "people", "knowledge"] as const;
export type AccessArea = (typeof ACCESS_AREAS)[number];

export const ACCESS_LEVELS = ["off", "read", "propose"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export type ArthurAccess = Record<AccessArea, AccessLevel>;

/** "propose" is only offered where a change type exists. */
export const AREA_LEVELS: Record<AccessArea, readonly AccessLevel[]> = {
  schedule: ["off", "read", "propose"],
  about: ["off", "read", "propose"],
  email: ["off", "read", "propose"],
  people: ["off", "read"],
  knowledge: ["off", "read"],
};

/** What applies until the user chooses. Every change still waits for their yes. */
export const DEFAULT_ACCESS: ArthurAccess = { schedule: "propose", about: "propose", email: "propose", people: "read", knowledge: "read" };

export const NO_ACCESS: ArthurAccess = { schedule: "off", about: "off", email: "off", people: "off", knowledge: "off" };

const storedSchema = z.record(z.string(), z.unknown());

/**
 * The saved value, made safe. Nothing saved means the default; anything saved
 * that cannot be understood means Off, so a bad value never widens access.
 */
export function resolveAccess(stored: unknown): ArthurAccess {
  if (stored === null || stored === undefined) return DEFAULT_ACCESS;
  const parsed = storedSchema.safeParse(stored);
  if (!parsed.success) return NO_ACCESS;
  const levelOf = (area: AccessArea): AccessLevel => {
    if (!(area in parsed.data)) return DEFAULT_ACCESS[area];
    return AREA_LEVELS[area].find((level) => level === parsed.data[area]) ?? "off";
  };
  return Object.fromEntries(ACCESS_AREAS.map((area) => [area, levelOf(area)])) as ArthurAccess;
}

export function canRead(access: ArthurAccess | undefined, area: AccessArea): boolean {
  return (access ?? DEFAULT_ACCESS)[area] !== "off";
}

export function canPropose(access: ArthurAccess | undefined, area: AccessArea): boolean {
  return (access ?? DEFAULT_ACCESS)[area] === "propose";
}

export function isLowering(from: AccessLevel, to: AccessLevel): boolean {
  return ACCESS_LEVELS.indexOf(to) < ACCESS_LEVELS.indexOf(from);
}

export const arthurAccessPatchSchema = z
  .object({ area: z.enum(ACCESS_AREAS), level: z.enum(ACCESS_LEVELS) })
  .refine(({ area, level }) => AREA_LEVELS[area].includes(level), { message: "That level is not available for this area", path: ["level"] });
export type ArthurAccessPatch = z.infer<typeof arthurAccessPatchSchema>;
