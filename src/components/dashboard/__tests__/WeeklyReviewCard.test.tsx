import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import type { WeeklyReviewResponse } from "@/lib/weekly-review/types";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  apiFetch,
}));

const settings = vi.hoisted(() => ({ value: { timezone: "UTC" } as Record<string, unknown> }));
vi.mock("@/hooks/useSettings", () => ({ useSettings: () => ({ data: settings.value }) }));

import { ApiError } from "@/lib/http/client";
import { WeeklyReviewCard } from "@/components/dashboard/WeeklyReviewCard";
import { resetPersistedCollapseMemory } from "@/hooks/usePersistedCollapse";

function day(weekday: string, total: number, index: number) {
  return { dateKey: `2026-10-${12 + index}`, weekday, deadlineCount: total, taskCount: 0, sessionCount: 0, total, titles: total ? ["Thing"] : [] };
}

function makeReview(overrides: Partial<WeeklyReviewResponse> = {}): WeeklyReviewResponse {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, index) => day(name, index === 1 ? 3 : 0, index));
  return {
    generatedAt: "2026-10-11T20:00:00.000Z",
    weekKey: "2026-10-11",
    narrative: "You finished 5 items last week.",
    recommendations: ["Clear or reschedule 2 past-due items, starting with \"Homework 3\"."],
    data: {
      timezone: "UTC",
      weekKey: "2026-10-11",
      lastWeek: { completedCount: 5, dueCount: 6, completedOnTime: 4, completedLate: 1, stillOpen: 1, onTimeRate: 80, sessions: { done: 2, skipped: 0, planned: 0 } },
      pending: { pastDueCount: 2, pastDueItems: [], dueTodayCount: 1 },
      nextWeek: { days, total: 3, busiestDay: days[1], collisionDays: [days[1]], items: [], deadlinesWithoutSessions: [] },
    },
    ...overrides,
  };
}

beforeEach(() => {
  apiFetch.mockReset();
  localStorage.clear();
  resetPersistedCollapseMemory();
  settings.value = { timezone: "UTC" };
  vi.useRealTimers();
});

describe("WeeklyReviewCard", () => {
  it("starts empty with a Generate button and no request", () => {
    renderWithProviders(<WeeklyReviewCard />);
    expect(screen.getByText(/how last week went/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask Arthur for the weekly review" })).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("generates a review, shows stats, narrative, next-week strip and recommendations, and caches it", async () => {
    apiFetch.mockResolvedValueOnce({ data: makeReview() });
    renderWithProviders(<WeeklyReviewCard />);

    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));

    expect(await screen.findByText("You finished 5 items last week.")).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith("/api/weekly-review", { method: "POST" });
    expect(screen.getByText("5/6 due items done")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("4 on time · 1 late")).toBeInTheDocument();
    expect(screen.getByText("1 due today")).toBeInTheDocument();
    expect(screen.getByText(/Clear or reschedule 2 past-due items/)).toBeInTheDocument();
    expect(screen.getByTestId("next-week-strip").children).toHaveLength(7);
    expect(localStorage.getItem("cadence.weeklyReview")).toContain("You finished 5 items last week.");
  });

  it("lists unresolved emails from the latest triage when the review has them, and omits the block otherwise", async () => {
    const withEmails = makeReview();
    withEmails.data.pending.unresolvedEmails = {
      count: 4,
      items: [
        { subject: "Lease renewal", sender: "Ada <ada@x.com>", bucket: "needs_action" },
        { subject: "Interview schedule", sender: "Recruiter <r@co.com>", bucket: "important" },
      ],
    };
    apiFetch.mockResolvedValueOnce({ data: withEmails });
    const { unmount } = renderWithProviders(<WeeklyReviewCard />);
    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));

    expect(await screen.findByText("4 unresolved emails")).toBeInTheDocument();
    expect(screen.getByText("Lease renewal")).toBeInTheDocument();
    expect(screen.getByText("Interview schedule")).toBeInTheDocument();
    unmount();

    // A review cached before this feature has no such field and must still render.
    localStorage.clear();
    apiFetch.mockResolvedValueOnce({ data: makeReview() });
    renderWithProviders(<WeeklyReviewCard />);
    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));
    expect(await screen.findByText("You finished 5 items last week.")).toBeInTheDocument();
    expect(screen.queryByTestId("unresolved-emails")).not.toBeInTheDocument();
  });

  it("restores today's cached review without a request, but ignores a cache from another day", () => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    localStorage.setItem("cadence.weeklyReview", JSON.stringify({ review: makeReview(), cachedOn: key }));
    const { unmount } = renderWithProviders(<WeeklyReviewCard />);
    expect(screen.getByText("You finished 5 items last week.")).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    unmount();

    localStorage.setItem("cadence.weeklyReview", JSON.stringify({ review: makeReview(), cachedOn: "2020-01-01" }));
    renderWithProviders(<WeeklyReviewCard />);
    expect(screen.queryByText("You finished 5 items last week.")).not.toBeInTheDocument();
  });

  it("shows an error with Retry, then recovers", async () => {
    apiFetch.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ data: makeReview() });
    renderWithProviders(<WeeklyReviewCard />);

    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));
    expect(await screen.findByText("I could not prepare your weekly review, sir.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("You finished 5 items last week.")).toBeInTheDocument();
  });

  it("offers no Read aloud: the review is there to be read", async () => {
    apiFetch.mockResolvedValueOnce({ data: makeReview() });
    renderWithProviders(<WeeklyReviewCard />);
    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));

    expect(await screen.findByRole("button", { name: "Refresh" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Read aloud" })).not.toBeInTheDocument();
  });

  it("says it has no access, with where to change it, instead of a failure", async () => {
    apiFetch.mockRejectedValueOnce(new ApiError("no access", 403));
    renderWithProviders(<WeeklyReviewCard />);
    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));
    expect(await screen.findByText(/not given me access to your schedule/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change access" })).toHaveAttribute("href", "/arthur/access");
  });

  it("highlights itself as ready on Sunday evening", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-11T20:00:00Z")); // Sunday 8pm UTC
    renderWithProviders(<WeeklyReviewCard />);
    expect(screen.getByText("Ready for review")).toBeInTheDocument();
  });

  it("does not show the ready badge midweek", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-14T20:00:00Z"));
    renderWithProviders(<WeeklyReviewCard />);
    expect(screen.queryByText("Ready for review")).not.toBeInTheDocument();
  });

  it("dismisses itself and tells the page", () => {
    const onDismiss = vi.fn();
    renderWithProviders(<WeeklyReviewCard onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss weekly review" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Weekly Review")).not.toBeInTheDocument();
  });
});

describe("WeeklyReviewCard collapse", () => {
  it("hides the result body when collapsed, keeps the header, and restores it on expand", async () => {
    apiFetch.mockResolvedValueOnce({ data: makeReview() });
    renderWithProviders(<WeeklyReviewCard />);
    fireEvent.click(screen.getByRole("button", { name: "Ask Arthur for the weekly review" }));
    expect(await screen.findByText("You finished 5 items last week.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse weekly review" }));
    expect(screen.queryByText("You finished 5 items last week.")).not.toBeInTheDocument();
    expect(screen.getByText("Weekly Review")).toBeInTheDocument();
    expect(screen.getByTestId("weekly-collapsed-summary")).toHaveTextContent("Generated today");
    expect(localStorage.getItem("cadence.weeklyReview.collapsed")).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Expand weekly review" }));
    expect(screen.getByText("You finished 5 items last week.")).toBeInTheDocument();
  });

  it("starts collapsed when the choice was remembered", () => {
    localStorage.setItem("cadence.weeklyReview.collapsed", "1");
    renderWithProviders(<WeeklyReviewCard />);
    expect(screen.getByTestId("weekly-collapsed-summary")).toHaveTextContent("Not generated yet");
    expect(screen.queryByRole("button", { name: "Ask Arthur for the weekly review" })).not.toBeInTheDocument();
  });
});
