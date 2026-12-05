"use client";

import { useCallback, useEffect, useState } from "react";
import { ArthurNoAccess } from "@/components/arthur/ArthurNoAccess";
import { ArthurByline } from "@/components/arthur/ArthurByline";
import { ArthurWorking } from "@/components/arthur/ArthurWorking";
import { Button } from "@/components/ui/Button";
import { ArthurReport } from "@/components/dashboard/ArthurReport";
import type { ReportProps } from "@/components/dashboard/report-props";
import { PersonalizationSuggestionCard } from "@/components/personalization/PersonalizationSuggestionCard";
import { useCourses } from "@/hooks/useCourses";
import { useTasks } from "@/hooks/useTasks";
import { usePersonalizationSuggestions } from "@/hooks/usePersonalizationSuggestions";
import { resolveTargetTitle } from "@/lib/personalization/target-title";
import { toneClasses } from "@/lib/status-colors";
import { localDateKey } from "@/lib/local-date-key";
import { ApiError, apiFetch } from "@/lib/http/client";
import type { DailyIntelligenceResponse } from "@/app/api/intelligence/route";
import type { StatusTone } from "@/lib/status-colors";

const CACHE_KEY = "cadence.intelligence";

interface CachedIntelligence {
  narrative: string;
  workload: { tone: StatusTone; message: string };
  /** Browser-local YYYY-MM-DD the briefing was generated on (the cache lives until local midnight). */
  cachedOn: string;
}

function getCachedIntelligence(): CachedIntelligence | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedIntelligence;
    if (parsed.cachedOn !== localDateKey(new Date())) return null;
    return parsed;
  } catch {
    return null;
  }
}

function setCachedIntelligence(data: CachedIntelligence) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    // localStorage may be full or disabled
  }
}

function clearCachedIntelligence() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // localStorage may be disabled
  }
}

export function DailyIntelligenceCard({ open, onToggle }: ReportProps) {
  const [narrative, setNarrative] = useState<string | null>(null);
  const [workload, setWorkload] = useState<CachedIntelligence["workload"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [noAccess, setNoAccess] = useState(false);

  const { data: suggestions, refetch: refetchSuggestions } = usePersonalizationSuggestions({ status: ["pending"] });
  const { data: courses } = useCourses();
  const { data: tasks } = useTasks();

  const fetchIntelligence = useCallback(async () => {
    setLoading(true);
    setError(false);
    setNoAccess(false);
    try {
      const { data } = await apiFetch<DailyIntelligenceResponse>("/api/intelligence", { method: "POST" });
      setNarrative(data.narrative);
      setWorkload(data.workload);
      setCachedIntelligence({ narrative: data.narrative, workload: data.workload, cachedOn: localDateKey(new Date()) });

      // Refetch live suggestion list so Apply/Dismiss state is current
      await refetchSuggestions();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 403) {
        // An earlier briefing was made from data that is no longer shared.
        clearCachedIntelligence();
        setNarrative(null);
        setNoAccess(true);
      } else setError(true);
    } finally {
      setLoading(false);
    }
  }, [refetchSuggestions]);

  // The cache lives in localStorage, which can't be read during SSR/hydration without a markup mismatch,
  // so it is adopted once after mount.
  useEffect(() => {
    const cached = getCachedIntelligence();
    if (cached) {
      /* eslint-disable react-hooks/set-state-in-effect */      setNarrative(cached.narrative);
      setWorkload(cached.workload);
    }
  }, []);

  const pendingSuggestions = suggestions?.rows ?? [];

  const summary = loading ? "Preparing…" : noAccess ? "No access" : narrative ? "Generated today" : "Not generated yet";

  return (
    <ArthurReport title="Daily Intelligence" summary={summary} open={open} onToggle={onToggle} testId="daily-report">
      {loading ? (
        <ArthurWorking line="Preparing your briefing, sir." />
      ) : noAccess ? (
        <ArthurNoAccess onRetry={fetchIntelligence} />
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-secondary">I could not prepare your briefing, sir.</p>
          <Button size="sm" variant="secondary" onClick={fetchIntelligence}>
            Retry
          </Button>
        </div>
      ) : narrative ? (
        <>
          <ArthurByline />

          {/* Workload strip */}
          {workload && (
            <div className={`rounded-panel border px-4 py-3 text-sm ${toneClasses(workload.tone)}`}>
              {workload.message}
            </div>
          )}

          {/* Narrative */}
          <p className="whitespace-pre-line text-sm leading-relaxed text-text-primary">{narrative}</p>

          {/* Personalization suggestions */}
          {pendingSuggestions.length > 0 && (
            <div className="flex flex-col gap-3">
              <p className="font-mono text-xs uppercase tracking-wide text-text-eyebrow">Suggestions</p>
              {pendingSuggestions.map((suggestion) => (
                <PersonalizationSuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  targetTitle={resolveTargetTitle(
                    suggestion.scope,
                    suggestion.target_id,
                    courses?.rows ?? [],
                    tasks?.rows ?? [],
                  )}
                />
              ))}
            </div>
          )}

          {/* Action bar */}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={fetchIntelligence}>
              Refresh
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-secondary">Your briefing for today, whenever you like, sir.</p>
          <Button size="sm" variant="secondary" onClick={fetchIntelligence}>
            Ask Arthur for today&apos;s briefing
          </Button>
        </div>
      )}
    </ArthurReport>
  );
}
