import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const access = vi.hoisted(() => ({ schedule: "propose" as string | undefined }));
vi.mock("@/hooks/useArthurAccess", () => ({ useArthurAccess: () => ({ data: access.schedule ? { schedule: access.schedule } : undefined }) }));

import { Observation } from "../Observation";

const found = { id: "past-due" as const, text: "2 items are past due, sir.", href: "/courses/deadlines" };

beforeEach(() => {
  window.localStorage.clear();
  access.schedule = "propose";
});

describe("Observation", () => {
  it("shows one line with a way to look", () => {
    render(<Observation observation={found} />);
    expect(screen.getByRole("link", { name: found.text })).toHaveAttribute("href", "/courses/deadlines");
  });

  it("stays dismissed for the day, and returns the next", () => {
    vi.useFakeTimers({ now: new Date(2026, 5, 15, 9) });
    const first = render(<Observation observation={found} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss for today" }));
    expect(screen.queryByText(found.text)).not.toBeInTheDocument();
    first.unmount();
    const same = render(<Observation observation={found} />);
    expect(screen.queryByText(found.text)).not.toBeInTheDocument();
    same.unmount();
    vi.setSystemTime(new Date(2026, 5, 16, 9));
    render(<Observation observation={found} />);
    expect(screen.getByText(found.text)).toBeInTheDocument();
    vi.useRealTimers();
  });

  it.each([["off"], [undefined]])("says nothing about the schedule when access is %s", (level) => {
    access.schedule = level;
    render(<Observation observation={found} />);
    expect(screen.queryByText(found.text)).not.toBeInTheDocument();
  });

  it("renders nothing with nothing to say", () => {
    const { container } = render(<Observation observation={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
