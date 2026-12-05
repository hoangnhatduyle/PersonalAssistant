import { describe, expect, it } from "vitest";
import { ACCESS_AREAS, AREA_LEVELS, arthurAccessPatchSchema, canPropose, canRead, DEFAULT_ACCESS, isLowering, resolveAccess } from "../access";

describe("Arthur's access", () => {
  it("defaults to what he could already do when nothing has been saved", () => {
    expect(resolveAccess(null)).toEqual(DEFAULT_ACCESS);
    expect(DEFAULT_ACCESS).toEqual({ schedule: "propose", about: "propose", email: "propose", people: "read", knowledge: "read" });
  });

  it("offers no change level where no change type exists", () => {
    expect(AREA_LEVELS.people).toEqual(["off", "read"]);
    expect(AREA_LEVELS.knowledge).toEqual(["off", "read"]);
    expect(AREA_LEVELS.about).toEqual(["off", "read", "propose"]);
    expect(AREA_LEVELS.schedule).toEqual(["off", "read", "propose"]);
    expect(AREA_LEVELS.email).toEqual(["off", "read", "propose"]);
  });

  it("keeps saved areas and fills the rest with their defaults", () => {
    expect(resolveAccess({ email: "off" })).toEqual({ ...DEFAULT_ACCESS, email: "off" });
  });

  it.each([{ schedule: "everything" }, { schedule: 3 }, { schedule: null }])("treats an unusable saved level as Off, never as access (%o)", (stored) => {
    expect(resolveAccess(stored).schedule).toBe("off");
  });

  it("treats a level an area does not allow as Off", () => {
    expect(resolveAccess({ people: "propose" }).people).toBe("off");
  });

  it.each(["text", 7, []])("shares nothing when the whole saved value is unreadable (%o)", (stored) => {
    const access = resolveAccess(stored);
    for (const area of ACCESS_AREAS) expect(access[area]).toBe("off");
  });

  it("reads from Read upwards, proposes only at Propose", () => {
    const access = resolveAccess({ schedule: "read", email: "off" });
    expect(canRead(access, "schedule")).toBe(true);
    expect(canPropose(access, "schedule")).toBe(false);
    expect(canRead(access, "email")).toBe(false);
    expect(canPropose(resolveAccess(null), "schedule")).toBe(true);
  });

  it("treats no access object at all as the default", () => {
    expect(canPropose(undefined, "schedule")).toBe(true);
    expect(canPropose(undefined, "about")).toBe(true);
    expect(canPropose(undefined, "knowledge")).toBe(false);
  });

  it("accepts only a known area with a level that area allows", () => {
    expect(arthurAccessPatchSchema.safeParse({ area: "email", level: "read" }).success).toBe(true);
    expect(arthurAccessPatchSchema.safeParse({ area: "people", level: "propose" }).success).toBe(false);
    expect(arthurAccessPatchSchema.safeParse({ area: "employers", level: "read" }).success).toBe(false);
  });

  it("knows when a change takes something away", () => {
    expect(isLowering("propose", "read")).toBe(true);
    expect(isLowering("read", "off")).toBe(true);
    expect(isLowering("off", "read")).toBe(false);
    expect(isLowering("read", "read")).toBe(false);
  });
});
