import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArthurPresence } from "@/components/arthur/ArthurPresence";

const call = vi.hoisted(() => ({ start: vi.fn(), setMinimized: vi.fn(), inCall: false }));

vi.mock("@/components/assistant/RealtimeCallProvider", () => ({ useCall: () => call }));
vi.mock("@/hooks/useUserTimezone", () => ({ useUserTimezone: () => "UTC", useUserTimezoneReady: () => true }));

describe("ArthurPresence", () => {
  beforeEach(() => {
    call.start.mockReset();
    call.setMinimized.mockReset();
    call.inCall = false;
  });

  it("greets the user with his portrait and starts no call on its own", () => {
    const { container } = render(<ArthurPresence />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/sir/i);
    expect(container.querySelector("img")?.getAttribute("src")).toContain("arthur-avatar");
    expect(call.start).not.toHaveBeenCalled();
  });

  it("starts a call only when asked", () => {
    render(<ArthurPresence />);
    fireEvent.click(screen.getByRole("button", { name: "Talk to Arthur" }));
    expect(call.start).toHaveBeenCalledTimes(1);
  });

  it("brings a running call back instead of starting another", () => {
    call.inCall = true;
    render(<ArthurPresence />);
    fireEvent.click(screen.getByRole("button", { name: "Return to the call" }));
    expect(call.setMinimized).toHaveBeenCalledWith(false);
    expect(call.start).not.toHaveBeenCalled();
  });

  it("keeps the reports folded until asked for", () => {
    render(
      <ArthurPresence>
        <p>Daily report</p>
      </ArthurPresence>,
    );
    const toggle = screen.getByRole("button", { name: /Arthur's reports/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Daily report")).not.toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Daily report")).toBeVisible();
  });
});
