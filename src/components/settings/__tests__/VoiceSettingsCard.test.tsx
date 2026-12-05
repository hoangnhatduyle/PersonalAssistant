import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { CALL_DIAGNOSTICS_STORAGE_KEY } from "@/hooks/useCallDiagnostics";

const settings = vi.hoisted(() => ({ value: {} as Record<string, unknown> | undefined, isError: false }));
const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useSettings", () => ({
  useSettings: () => ({ data: settings.value, isLoading: false, isError: settings.isError, refetch: vi.fn() }),
  useUpdateSettings: () => ({ mutateAsync, isPending: false }),
}));

import { VoiceSettingsCard } from "../VoiceSettingsCard";

const handsFree = () => screen.getByRole("checkbox", { name: /hands-free voice/i }) as HTMLInputElement;
const diagnostics = () => screen.getByRole("checkbox", { name: /call diagnostics/i }) as HTMLInputElement;

beforeEach(() => {
  mutateAsync.mockReset().mockResolvedValue({});
  settings.value = { hands_free_voice_enabled: false, speak_suggestions_aloud: false };
  settings.isError = false;
});
afterEach(() => window.localStorage.clear());

describe("VoiceSettingsCard: hands-free", () => {
  it("describes the re-armed mic and suggestions asked for by voice, with no reading after briefings", () => {
    renderWithProviders(<VoiceSettingsCard />);
    expect(screen.getByText(/mic open after each spoken reply/i)).toBeTruthy();
    expect(screen.getByText(/when you ask arthur for your suggestions/i)).toBeTruthy();
    expect(screen.queryByText(/briefing/i)).toBeNull();
  });

  it("turns hands-free and speak-suggestions on together", async () => {
    renderWithProviders(<VoiceSettingsCard />);
    fireEvent.click(handsFree());
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ hands_free_voice_enabled: true, speak_suggestions_aloud: true }));
  });

  it("turns both off together", async () => {
    settings.value = { hands_free_voice_enabled: true, speak_suggestions_aloud: true };
    renderWithProviders(<VoiceSettingsCard />);
    expect(handsFree().checked).toBe(true);
    fireEvent.click(handsFree());
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ hands_free_voice_enabled: false, speak_suggestions_aloud: false }));
  });

  it("follows hands-free alone for the checked state, so an old split value reads as a single setting", () => {
    settings.value = { hands_free_voice_enabled: false, speak_suggestions_aloud: true };
    renderWithProviders(<VoiceSettingsCard />);
    expect(handsFree().checked).toBe(false);
  });
});

describe("VoiceSettingsCard: call diagnostics", () => {
  it("starts unchecked and turns the call diagnostics on for this device", () => {
    renderWithProviders(<VoiceSettingsCard />);
    expect(diagnostics().checked).toBe(false);
    fireEvent.click(diagnostics());
    expect(diagnostics().checked).toBe(true);
    expect(window.localStorage.getItem(CALL_DIAGNOSTICS_STORAGE_KEY)).toBe("1");
  });

  it("turns them off again", () => {
    window.localStorage.setItem(CALL_DIAGNOSTICS_STORAGE_KEY, "1");
    renderWithProviders(<VoiceSettingsCard />);
    expect(diagnostics().checked).toBe(true);
    fireEvent.click(diagnostics());
    expect(window.localStorage.getItem(CALL_DIAGNOSTICS_STORAGE_KEY)).toBeNull();
  });

  it("stays usable when the saved settings cannot be loaded, being a device-only choice", () => {
    settings.value = undefined;
    settings.isError = true;
    renderWithProviders(<VoiceSettingsCard />);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(diagnostics()).toBeTruthy();
  });
});
