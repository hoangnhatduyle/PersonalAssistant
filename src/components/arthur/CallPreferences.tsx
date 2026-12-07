"use client";

import { Button } from "@/components/ui/Button";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useCallSettings, useSaveCallSettings } from "@/hooks/useCallSettings";
import { useUserTimezone } from "@/hooks/useUserTimezone";
import { CALL_KINDS, type CallKind, type CallSettings } from "@/lib/arthur-calls/settings";

const KINDS: Record<CallKind, { label: string; when: string }> = {
  interview: { label: "Interview tomorrow", when: "6 PM the day before. He reads the time, round and employer name, and they show on your lock screen." },
  final_warning: { label: "Final warning", when: "A deadline under 12 hours away and not submitted. May be a second call that day." },
  urgent_task: { label: "Urgent task", when: "Under 12 hours from due. May be a second call that day." },
  no_study: { label: "No study session", when: "A deadline under 48 hours away with nothing booked." },
  high_task: { label: "High-priority task", when: "Under 12 hours from due." },
  clash: { label: "Clash tomorrow", when: "6 PM, when two classes or appointments overlap." },
  follow_up: { label: "Follow-up", when: "6 PM, on the day you agreed he could ask." },
};

const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`;
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Whether Arthur may call, about what, and between which hours. */
export function CallPreferences() {
  const { data, isLoading, isError, refetch } = useCallSettings();
  const save = useSaveCallSettings();
  const { showToast } = useToast();
  const timezone = useUserTimezone();
  // Calls run on the server, which only knows the saved zone.
  const isElsewhere = timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone;

  if (isError) {
    return (
      <div className="flex items-center gap-3">
        <p role="alert" className="text-sm text-status-urgent">Couldn&apos;t load your call settings.</p>
        <Button size="sm" variant="secondary" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-64 w-full max-w-xl" />;

  const change = async (next: CallSettings) => {
    try {
      await save.mutateAsync(next);
    } catch {
      showToast("Could not save that change", "error");
    }
  };

  const toggle = (id: string, label: string, detail: string, checked: boolean, onChange: (checked: boolean) => void) => (
    <label key={id} className="flex items-start gap-3 py-3 text-sm text-text-primary">
      <input type="checkbox" className="mt-1" aria-describedby={`${id}-detail`} aria-label={label} checked={checked} disabled={save.isPending} onChange={(event) => onChange(event.target.checked)} />
      <span>
        <span className="font-display font-medium">{label}</span>
        <span id={`${id}-detail`} className="block text-xs text-text-secondary">{detail}</span>
      </span>
    </label>
  );

  const hourSelect = (id: "startHour" | "endHour", label: string, hours: number[]) => (
    <label className="flex items-center gap-2 text-sm text-text-secondary">
      {label}
      <Select id={id} value={data[id]} disabled={save.isPending} onChange={(event) => change({ ...data, [id]: Number(event.target.value) })}>
        {hours.map((hour) => (
          <option key={hour} value={hour}>
            {hourLabel(hour)}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <GlassPanel className="flex max-w-xl flex-col divide-y divide-panel-border px-5">
      {toggle("calls", "Arthur may call me", "Stops after one answered call a day, plus one more if urgent. Waits an hour after one you miss. Free unless you answer.", data.enabled, (enabled) => change({ ...data, enabled }))}
      {data.enabled && (
        <>
          <div className="flex flex-col">
            {CALL_KINDS.map((kind) =>
              toggle(kind, KINDS[kind].label, KINDS[kind].when, data.kinds[kind], (on) => change({ ...data, kinds: { ...data.kinds, [kind]: on } })),
            )}
          </div>
          <div className="flex flex-wrap gap-4 py-4">
            {hourSelect("startHour", "From", range(0, data.endHour - 1))}
            {hourSelect("endHour", "Until", range(data.startHour + 1, 24))}
            <p className={`w-full text-xs ${isElsewhere ? "text-status-warn" : "text-text-secondary"}`}>
              Times are in {timezone}, your saved time zone.{isElsewhere && " This device is in a different one: check Settings before relying on these hours."}
            </p>
          </div>
        </>
      )}
    </GlassPanel>
  );
}
