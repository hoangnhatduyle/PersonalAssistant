import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrivingModePrompt } from "../DrivingModePrompt";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

function stubDevice({ isStandalone, isTouch }: { isStandalone: boolean; isTouch: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(display-mode: standalone)" ? isStandalone : query === "(pointer: coarse)" && isTouch,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe("DrivingModePrompt", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks on an installed app on a touch device", () => {
    stubDevice({ isStandalone: true, isTouch: true });

    render(<DrivingModePrompt />);

    expect(screen.queryByText("Are you driving?")).not.toBeNull();
  });

  it("does not ask on an installed desktop app", () => {
    stubDevice({ isStandalone: true, isTouch: false });

    render(<DrivingModePrompt />);

    expect(screen.queryByText("Are you driving?")).toBeNull();
  });

  it("does not ask in a mobile browser tab", () => {
    stubDevice({ isStandalone: false, isTouch: true });

    render(<DrivingModePrompt />);

    expect(screen.queryByText("Are you driving?")).toBeNull();
  });
});
