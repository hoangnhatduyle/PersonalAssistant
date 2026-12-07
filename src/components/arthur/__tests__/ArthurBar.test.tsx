import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useImperativeHandle, type Ref } from "react";
import type { CaptureChannelHandle } from "@/components/assistant/CaptureChannel";

const ID = "11111111-1111-4111-8111-111111111111";
const pathname = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));
const desktop = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => desktop.value }));
const inCall = vi.hoisted(() => ({ value: false }));
vi.mock("@/components/assistant/RealtimeCallProvider", () => ({ useIsInCall: () => inCall.value }));
vi.mock("@/components/arthur/ArthurCallButton", () => ({ ArthurCallButton: () => <button>phone</button> }));
const channel = vi.hoisted(() => ({ toggleMic: vi.fn(), ask: vi.fn(), dismiss: vi.fn() }));
vi.mock("@/lib/voice/play-audio", () => ({ unlockAudioPlayback: vi.fn() }));
// The capture UI has its own tests; here it is a marker that records what the bar asks of it.
vi.mock("@/components/assistant/CaptureChannel", () => ({
  CaptureChannel: ({ ref }: { ref?: Ref<CaptureChannelHandle> }) => {
    useImperativeHandle(ref, () => channel);
    return <p>capture channel</p>;
  },
  MicIcon: () => <svg aria-hidden="true" />,
}));

const { ArthurBar } = await import("../ArthurBar");

const ask = () => screen.getByRole("button", { name: "Ask Arthur" });

beforeEach(() => {
  pathname.value = "/";
  inCall.value = false;
  desktop.value = false;
  for (const mock of Object.values(channel)) mock.mockReset();
});

describe("ArthurBar", () => {
  it("offers asking, talking and calling, with nothing open and nothing running", () => {
    render(<ArthurBar />);
    expect(ask()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speak to Arthur" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "phone" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("capture channel")).not.toBeInTheDocument();
  });

  it("is absent from Driving Mode, which has its own controls", () => {
    pathname.value = "/driving";
    const { container } = render(<ArthurBar />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens his sheet saying what he is looking at, without starting the mic", () => {
    pathname.value = `/courses/deadlines/${ID}`;
    render(<ArthurBar />);
    fireEvent.click(ask());
    expect(screen.getByRole("dialog", { name: "Arthur" })).toBeInTheDocument();
    expect(screen.getByText("Looking at this deadline with you")).toBeInTheDocument();
    expect(channel.toggleMic).not.toHaveBeenCalled();
  });

  it("opens and starts listening in the same tap from the mic", () => {
    render(<ArthurBar />);
    fireEvent.click(screen.getByRole("button", { name: "Speak to Arthur" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(channel.toggleMic).toHaveBeenCalledTimes(1);
  });

  it("sends a suggestion for the page when tapped", () => {
    pathname.value = "/calendar";
    render(<ArthurBar />);
    fireEvent.click(ask());
    fireEvent.click(screen.getByRole("button", { name: "Any clashes this week?" }));
    expect(channel.ask).toHaveBeenCalledWith("Any clashes this week?");
  });

  it("offers no suggestions on a page he is told nothing about", () => {
    pathname.value = "/library/employers";
    render(<ArthurBar />);
    fireEvent.click(ask());
    expect(screen.getByText("I don't look at posts or employers from here, sir.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Suggestions" })).not.toBeInTheDocument();
  });

  it("closes on Escape, silences him and gives the focus back", () => {
    render(<ArthurBar />);
    ask().focus();
    fireEvent.click(ask());
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(channel.dismiss).toHaveBeenCalledTimes(1);
    expect(ask()).toHaveFocus();
  });

  it("waits during a call, and closes the sheet if one starts", () => {
    const view = render(<ArthurBar />);
    fireEvent.click(ask());
    inCall.value = true;
    view.rerender(<ArthurBar />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(ask()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Speak to Arthur" })).toBeDisabled();
  });

  it("does not spring back open when the call ends", () => {
    const view = render(<ArthurBar />);
    fireEvent.click(ask());
    inCall.value = true;
    view.rerender(<ArthurBar />);
    inCall.value = false;
    view.rerender(<ArthurBar />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("gives way to the left panel when the screen widens", () => {
    const view = render(<ArthurBar />);
    fireEvent.click(ask());
    desktop.value = true;
    view.rerender(<ArthurBar />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the sheet when the page changes", () => {
    const view = render(<ArthurBar />);
    fireEvent.click(ask());
    pathname.value = "/calendar";
    view.rerender(<ArthurBar />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
