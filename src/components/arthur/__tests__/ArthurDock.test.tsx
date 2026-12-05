import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useImperativeHandle, type ReactNode, type Ref } from "react";
import type { CaptureChannelHandle } from "@/components/assistant/CaptureChannel";

const ID = "11111111-1111-4111-8111-111111111111";
const pathname = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));
const desktop = vi.hoisted(() => ({ value: true }));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => desktop.value }));
const call = vi.hoisted(() => ({ inCall: false, end: vi.fn() }));
vi.mock("@/components/assistant/RealtimeCallProvider", () => ({ useCall: () => call }));
vi.mock("@/components/arthur/ArthurCallButton", () => ({ ArthurCallButton: () => <button>phone</button> }));
vi.mock("@/lib/voice/play-audio", () => ({ unlockAudioPlayback: vi.fn() }));
const channel = vi.hoisted(() => ({ toggleMic: vi.fn(), ask: vi.fn(), dismiss: vi.fn(), mounts: 0 }));
vi.mock("@/components/assistant/CaptureChannel", () => ({
  CaptureChannel: ({ ref, intro, actions }: { ref?: Ref<CaptureChannelHandle>; intro?: ReactNode; actions?: ReactNode }) => {
    useImperativeHandle(ref, () => channel);
    return (
      <div>
        {intro}
        <textarea aria-label="box" />
        {actions}
      </div>
    );
  },
  MicIcon: () => <svg aria-hidden="true" />,
}));

const { ArthurDock } = await import("../ArthurDock");

const ask = () => screen.getByRole("button", { name: "Ask Arthur" });
const box = () => screen.queryByRole("textbox", { name: "box" });

beforeEach(() => {
  pathname.value = "/";
  desktop.value = true;
  call.inCall = false;
  call.end.mockReset();
  for (const mock of [channel.toggleMic, channel.ask, channel.dismiss]) mock.mockReset();
});

describe("ArthurDock (the left panel's card)", () => {
  it("waits as a small card naming the page, with ask, speak and call", () => {
    render(<ArthurDock />);
    expect(screen.getByRole("region", { name: "Arthur" })).toBeInTheDocument();
    expect(screen.getByText("Looking at Today with you")).toBeInTheDocument();
    expect(ask()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speak to Arthur" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "phone" })).toBeInTheDocument();
    expect(box()).not.toBeInTheDocument();
  });

  it("opens inside the panel, not over the page, ready to type", () => {
    render(<ArthurDock />);
    fireEvent.click(ask());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(box()).toHaveFocus();
    expect(channel.toggleMic).not.toHaveBeenCalled();
  });

  it("starts listening in the same tap from Speak", () => {
    render(<ArthurDock />);
    fireEvent.click(screen.getByRole("button", { name: "Speak to Arthur" }));
    expect(box()).toBeInTheDocument();
    expect(channel.toggleMic).toHaveBeenCalledTimes(1);
  });

  it("stays open from page to page, saying what he is now looking at", () => {
    const view = render(<ArthurDock />);
    fireEvent.click(ask());
    const opened = box();
    pathname.value = `/courses/deadlines/${ID}`;
    view.rerender(<ArthurDock />);
    expect(box()).toBe(opened);
    expect(screen.getByText("Looking at this deadline with you")).toBeInTheDocument();
    expect(channel.dismiss).not.toHaveBeenCalled();
  });

  it("sends a suggestion", () => {
    pathname.value = "/calendar";
    render(<ArthurDock />);
    fireEvent.click(ask());
    fireEvent.click(screen.getByRole("button", { name: "Any clashes this week?" }));
    expect(channel.ask).toHaveBeenCalledWith("Any clashes this week?");
  });

  it("closes on Escape, silences him and returns the focus to Ask", () => {
    render(<ArthurDock />);
    fireEvent.click(ask());
    fireEvent.keyDown(box()!, { key: "Escape" });
    expect(box()).not.toBeInTheDocument();
    expect(channel.dismiss).toHaveBeenCalledTimes(1);
    expect(ask()).toHaveFocus();
  });

  it("shows the call while one is on, and does not reopen itself afterwards", () => {
    const view = render(<ArthurDock />);
    fireEvent.click(ask());
    call.inCall = true;
    view.rerender(<ArthurDock />);
    expect(box()).not.toBeInTheDocument();
    expect(screen.getByText("On the line")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "End call" }));
    expect(call.end).toHaveBeenCalledTimes(1);

    call.inCall = false;
    view.rerender(<ArthurDock />);
    expect(box()).not.toBeInTheDocument();
  });

  it("holds no microphone on a narrow screen, where the bar takes over", () => {
    const view = render(<ArthurDock />);
    fireEvent.click(ask());
    desktop.value = false;
    view.rerender(<ArthurDock />);
    expect(box()).not.toBeInTheDocument();
  });
});
