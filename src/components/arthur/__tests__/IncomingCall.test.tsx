import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { IncomingCall } from "@/components/arthur/IncomingCall";

const call = vi.hoisted(() => ({ answer: vi.fn() }));
const router = vi.hoisted(() => ({ replace: vi.fn() }));
const ringtone = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock("@/components/assistant/RealtimeCallProvider", () => ({ useCall: () => call }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ fetch: vi.fn(async () => ({ data: null })) }));
vi.mock("@/lib/http/client", () => ({ apiFetch: api.fetch }));
vi.mock("@/lib/voice/ringtone", () => ({ startRingtone: ringtone.start }));

const rings = (allowed: boolean) => ringtone.start.mockReturnValue({ started: Promise.resolve(allowed), stop: ringtone.stop });
const open = async (props: Partial<React.ComponentProps<typeof IncomingCall>> = {}) => {
  await act(async () => void render(<IncomingCall sentAt={Date.now()} missed={false} urgent={false} {...props} />));
};

describe("IncomingCall", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rings(true);
  });

  it("rings at once and starts no call on its own", async () => {
    await open();
    expect(ringtone.start).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Tap for sound")).toBeNull();
    expect(call.answer).not.toHaveBeenCalled();
    expect(api.fetch).toHaveBeenCalledWith("/api/arthur/calls/ack", { method: "POST" });
  });

  it("asks for a tap when sound is refused, and a tap anywhere rings", async () => {
    rings(false);
    await open();
    expect(screen.getByText("Tap for sound")).toBeInTheDocument();
    rings(true);
    await act(async () => void fireEvent.click(screen.getByRole("dialog")));
    expect(ringtone.start).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Tap for sound")).toBeNull();
  });

  it("stops ringing and starts the call from the Answer tap", async () => {
    rings(false);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Answer" }));
    expect(ringtone.stop).toHaveBeenCalled();
    expect(ringtone.start).toHaveBeenCalledTimes(1);
    expect(call.answer).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  it("shows a real call's reason, answers about it and records the choice", async () => {
    await open({ callId: "c-1", reason: "Essay is due in 6 hours" });
    expect(screen.getByText("Essay is due in 6 hours")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Answer" }));
    expect(call.answer).toHaveBeenCalledWith("c-1");
    expect(api.fetch).toHaveBeenCalledWith("/api/arthur/calls/c-1", { method: "PATCH", body: { status: "answered" } });
  });

  it("leaves quietly on Not now", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(ringtone.stop).toHaveBeenCalled();
    expect(call.answer).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith("/");
  });

  it.each([{ missed: true }, { sentAt: Date.now() - 11 * 60_000 }])("offers a call back without ringing when opened late %o", async (props) => {
    await open(props);
    expect(ringtone.start).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Call back" })).toBeInTheDocument();
  });
});
