import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ArthurSectionTabs } from "../ArthurSectionTabs";

const pathname = vi.hoisted(() => ({ value: "/arthur/about" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

describe("ArthurSectionTabs", () => {
  it("offers About you, Access, Activity, Follow-ups and Calls, marking the current one", () => {
    render(<ArthurSectionTabs />);
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["About you", "/arthur/about"],
      ["Access", "/arthur/access"],
      ["Activity", "/arthur/activity"],
      ["Follow-ups", "/arthur/follow-ups"],
      ["Calls", "/arthur/calls"],
    ]);
    expect(screen.getByRole("link", { name: "About you" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Access" })).not.toHaveAttribute("aria-current");
  });
});
