import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import type { UsePushSubscription } from "@/hooks/usePushSubscription";

const push: UsePushSubscription = { status: "off", busy: false, enable: vi.fn(), disable: vi.fn(), sendTest: vi.fn() };
vi.mock("@/hooks/usePushSubscription", () => ({ usePushSubscription: () => push }));

import { ReminderNotificationsCard } from "../ReminderNotificationsCard";

describe("ReminderNotificationsCard", () => {
  beforeEach(() => {
    vi.mocked(push.enable).mockReset().mockResolvedValue(undefined);
    Object.assign(push, { status: "off", busy: false });
  });

  it("offers push only, with no email choice", () => {
    renderWithProviders(<ReminderNotificationsCard />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.queryByText(/email/i)).toBeNull();
  });

  it("enables push for this device from its checkbox", async () => {
    renderWithProviders(<ReminderNotificationsCard />);
    fireEvent.click(screen.getByRole("checkbox", { name: /push notifications enabled on this device/i }));
    await waitFor(() => expect(push.enable).toHaveBeenCalledTimes(1));
  });

  it("explains how to get push where it is not available yet", () => {
    Object.assign(push, { status: "not-installed" });
    renderWithProviders(<ReminderNotificationsCard />);
    expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
  });
});
