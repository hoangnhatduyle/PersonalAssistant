"use client";

import { GlassPanel } from "@/components/ui/GlassPanel";
import { Checkbox } from "@/components/ui/Checkbox";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCallDiagnostics } from "@/hooks/useCallDiagnostics";
import { useSettings, useUpdateSettings } from "@/hooks/useSettings";
import { useToast } from "@/components/ui/Toast";

/**
 * The saved switch writes both stored columns together
 * (hands_free_voice_enabled and speak_suggestions_aloud) so they never
 * disagree, but only hands_free_voice_enabled is read.
 */
function HandsFreeSetting() {
  const { data, isLoading, isError, refetch } = useSettings();
  const updateSettings = useUpdateSettings();
  const { showToast } = useToast();

  const handleChange = async (checked: boolean) => {
    try {
      await updateSettings.mutateAsync({ hands_free_voice_enabled: checked, speak_suggestions_aloud: checked });
      showToast(checked ? "Hands-free voice enabled" : "Hands-free voice disabled", "success");
    } catch {
      showToast("Could not save that change", "error");
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      {isError ? (
        <div className="flex items-center gap-2">
          <p className="text-sm text-status-urgent">Couldn&apos;t load this setting.</p>
          <Button size="sm" variant="secondary" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      ) : isLoading || !data ? (
        <Skeleton className="h-5 w-32" />
      ) : (
        <Checkbox
          label="Hands-free voice"
          checked={data.hands_free_voice_enabled}
          onChange={(event) => handleChange(event.target.checked)}
          disabled={updateSettings.isPending}
        />
      )}
      <p className="text-xs text-text-secondary">
        Keep the mic open after each spoken reply for a continuous conversation. When you ask Arthur for your suggestions,
        he reads them and listens for a yes or no on each.
      </p>
    </div>
  );
}

function CallDiagnosticsSetting() {
  const [enabled, setEnabled] = useCallDiagnostics();

  return (
    <div className="flex flex-col gap-1.5">
      <Checkbox label="Call diagnostics" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
      <p className="text-xs text-text-secondary">
        Show connection details, reply latency and token use on the Driving Mode call. For testing; this device only.
      </p>
    </div>
  );
}

export function VoiceSettingsCard() {
  return (
    <GlassPanel className="flex flex-col gap-4 p-4">
      <p className="font-display text-sm font-medium text-text-primary">Voice and diagnostics</p>
      <HandsFreeSetting />
      <CallDiagnosticsSetting />
    </GlassPanel>
  );
}
