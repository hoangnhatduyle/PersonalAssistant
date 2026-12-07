"use client";

import { Button } from "@/components/ui/Button";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useArthurAccess, useUpdateArthurAccess } from "@/hooks/useArthurAccess";
import { ACCESS_AREAS, AREA_LEVELS, type AccessArea, type AccessLevel } from "@/lib/assistant/access";

const AREAS: Record<AccessArea, { label: string; covers: string }> = {
  schedule: { label: "My schedule", covers: "Deadlines, tasks, courses, events, study sessions, notes and reminders, plus your briefing and weekly review." },
  about: { label: "About me", covers: "What you wrote under About you, with course grades and reflections. With changes, he can offer to save what you ask him to remember. Each entry keeps its own switch." },
  email: { label: "Email results", covers: "Reading your triaged email, checking mail when you ask, and turning a message into a task." },
  people: { label: "Tracked people", covers: "The classes and tasks of the people you track." },
  knowledge: { label: "Knowledge", covers: "The sources you saved to your knowledge library." },
};

const LEVEL_LABELS: Record<AccessLevel, string> = { off: "Off", read: "Read", propose: "Read and propose changes" };

/** One menu per area: what Arthur may read, and where he may offer a change (which still waits for a yes). */
export function AccessPanel() {
  const { data, isLoading, isError, refetch } = useArthurAccess();
  const update = useUpdateArthurAccess();
  const { showToast } = useToast();

  const change = async (area: AccessArea, level: AccessLevel) => {
    try {
      await update.mutateAsync({ area, level });
      showToast(`${AREAS[area].label}: ${LEVEL_LABELS[level]}`, "success");
    } catch {
      showToast("Could not save that change", "error");
    }
  };

  if (isError) {
    return (
      <div className="flex items-center gap-3">
        <p role="alert" className="text-sm text-status-urgent">Couldn&apos;t load his access.</p>
        <Button size="sm" variant="secondary" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">Choose what Arthur may see. Any change he proposes still waits for your yes.</p>
      <GlassPanel className="flex flex-col divide-y divide-panel-border px-4">
        {ACCESS_AREAS.map((area) => (
          <div key={area} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <label htmlFor={`access-${area}`} className="font-display text-sm font-medium text-text-primary">
                {AREAS[area].label}
              </label>
              <p id={`access-${area}-covers`} className="text-xs text-text-secondary">{AREAS[area].covers}</p>
            </div>
            <Select
              id={`access-${area}`}
              aria-describedby={`access-${area}-covers`}
              className="sm:w-64 sm:shrink-0"
              value={data[area]}
              disabled={update.isPending}
              onChange={(event) => change(area, event.target.value as AccessLevel)}
            >
              {AREA_LEVELS[area].map((level) => (
                <option key={level} value={level}>
                  {LEVEL_LABELS[level]}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </GlassPanel>
      <p className="text-xs text-text-secondary">Employers, applications and posts: never shared, except that interview calls (off unless you switch them on under Calls) use the time, round and employer name.</p>
      <p className="text-xs text-text-secondary">Taking access away also starts a fresh conversation, so earlier answers are not carried forward.</p>
    </div>
  );
}
