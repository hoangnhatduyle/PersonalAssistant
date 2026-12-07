import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CallPreferences } from "@/components/arthur/CallPreferences";
import { DEFAULT_CALL_SETTINGS } from "@/lib/arthur-calls/settings";

const state = vi.hoisted(() => ({ data: null as unknown, save: vi.fn() }));
vi.mock("@/hooks/useCallSettings", () => ({
  useCallSettings: () => ({ data: state.data, isLoading: false, isError: false, refetch: vi.fn() }),
  useSaveCallSettings: () => ({ mutateAsync: state.save, isPending: false }),
}));
const zone = vi.hoisted(() => ({ value: "" }));
vi.mock("@/hooks/useUserTimezone", () => ({ useUserTimezone: () => zone.value }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

describe("CallPreferences", () => {
  beforeEach(() => {
    zone.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
    state.data = DEFAULT_CALL_SETTINGS;
    state.save.mockReset().mockResolvedValue(undefined);
  });

  it("shows only the main switch while calls are off", () => {
    render(<CallPreferences />);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox", { name: "Arthur may call me" }));
    expect(state.save).toHaveBeenCalledWith({ ...DEFAULT_CALL_SETTINGS, enabled: true });
  });

  it("warns when the saved time zone is not this device's", () => {
    state.data = { ...DEFAULT_CALL_SETTINGS, enabled: true };
    zone.value = "Pacific/Kiritimati";
    render(<CallPreferences />);
    expect(screen.getByText(/check Settings before relying/)).toBeInTheDocument();
  });

  it("says what interview calls read, and saves that switch on its own", () => {
    state.data = { ...DEFAULT_CALL_SETTINGS, enabled: true };
    render(<CallPreferences />);
    expect(screen.getByText(/employer name, and they show on your lock screen/)).toBeInTheDocument();
    const interview = screen.getByRole("checkbox", { name: "Interview tomorrow" });
    expect(interview).not.toBeChecked();
    fireEvent.click(interview);
    expect(state.save.mock.calls[0][0].kinds).toMatchObject({ interview: true, final_warning: true });
  });
});
