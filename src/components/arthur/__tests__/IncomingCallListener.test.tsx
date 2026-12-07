import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { IncomingCallListener } from "@/components/arthur/IncomingCallListener";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const state = vi.hoisted(() => ({ inCall: false }));
const pending = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
vi.mock("@/lib/arthur-calls/pending", () => ({ takePendingCall: pending.take }));
vi.mock("@/components/assistant/RealtimeCallProvider", () => ({ useIsInCall: () => state.inCall }));

const worker = new EventTarget();
const tell = (data: unknown) => worker.dispatchEvent(new MessageEvent("message", { data }));

describe("IncomingCallListener", () => {
  beforeEach(() => {
    router.push.mockReset();
    state.inCall = false;
    pending.take.mockReset().mockResolvedValue(null);
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: worker });
  });

  it("opens the call screen without reloading", () => {
    render(<IncomingCallListener />);
    tell({ type: "incoming-call", url: "/incoming-call?at=1" });
    expect(router.push).toHaveBeenCalledWith("/incoming-call?at=1");
  });

  it("opens a ringing call when the app comes forward", async () => {
    pending.take.mockResolvedValueOnce("/incoming-call?at=2");
    render(<IncomingCallListener />);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/incoming-call?at=2"));
  });

  it("leaves a call in progress alone", () => {
    state.inCall = true;
    render(<IncomingCallListener />);
    tell({ type: "incoming-call", url: "/incoming-call?at=1" });
    expect(router.push).not.toHaveBeenCalled();
  });

  it("ignores any other destination", () => {
    render(<IncomingCallListener />);
    tell({ type: "incoming-call", url: "https://evil.example" });
    expect(router.push).not.toHaveBeenCalled();
  });
});
