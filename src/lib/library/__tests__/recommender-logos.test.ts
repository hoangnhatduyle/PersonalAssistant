import { describe, expect, it } from "vitest";
import { getRecommenderLogo } from "@/lib/library/recommender-logos";

describe("getRecommenderLogo", () => {
  it.each([
    ["Chief Solutions Architect, Siemens Digital Industries Software", "Siemens"],
    ["Software Engineer III, First Solar", "First Solar"],
    ["President of Software Department, Nysus Solutions", "Nysus Solutions"],
    ["Head of Department of Computer Science, University of Cincinnati", "University of Cincinnati"],
  ])("matches %s", (affiliation, name) => {
    expect(getRecommenderLogo(affiliation)?.name).toBe(name);
  });

  it("returns null when nothing matches", () => {
    expect(getRecommenderLogo("Acme Corp")).toBeNull();
    expect(getRecommenderLogo(null)).toBeNull();
  });
});
