import { describe, expect, it } from "vitest";
import { findVariant, LAB_VARIANTS } from "../variants";

describe("voice lab variants", () => {
  it("offers CPU thread counts and the smaller GPU models, each once", () => {
    const ids = LAB_VARIANTS.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(LAB_VARIANTS.filter((v) => v.device === "wasm").map((v) => v.threads))).toEqual(new Set([undefined, 1, 4]));
    expect(LAB_VARIANTS.filter((v) => v.device === "webgpu").map((v) => v.dtype)).toEqual(["fp16", "q4f16", "q4"]);
  });

  it("no longer offers the full GPU model that crashes the iPhone", () => {
    expect(LAB_VARIANTS.some((v) => v.device === "webgpu" && v.dtype === "fp32")).toBe(false);
  });

  it("rejects an unknown id", () => {
    expect(() => findVariant("nope")).toThrow(/unknown/i);
  });
});
