import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { CourseForm } from "@/components/courses/CourseForm";
import type { CourseRow } from "@/lib/api/entity-types";

vi.mock("@/hooks/usePeople", () => ({ usePeople: () => ({ data: { rows: [{ id: "55555555-5555-4555-8555-555555555555", name: "Sam" }] } }) }));
vi.mock("@/hooks/useUserTimezone", () => ({ useUserTimezone: () => "UTC" }));

const course = {
  id: "c1",
  name: "Algorithms",
  code: null,
  term: "Fall 2026",
  meeting_blocks: [],
  recurrence_start_date: null,
  recurrence_end_date: null,
  location: null,
  instructor: null,
  reminders_enabled: false,
  reminder_lead_minutes: 60,
  person_id: null,
  grade: "A-",
  reflection: "Hard but worth it.",
} as unknown as CourseRow;

describe("CourseForm grade and reflection", () => {
  const onSubmit = vi.fn();
  beforeEach(() => onSubmit.mockReset().mockResolvedValue(undefined));

  const submit = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    return onSubmit.mock.calls[0][0];
  };

  const withBlock = { ...course, meeting_blocks: [{ days: [1], startMinutes: 540, endMinutes: 600 }] } as CourseRow;

  it("shows the saved grade and reflection", () => {
    renderWithProviders(<CourseForm course={withBlock} onSubmit={onSubmit} />);
    expect(screen.getByLabelText("Grade")).toHaveValue("A-");
    expect(screen.getByLabelText("How it went")).toHaveValue("Hard but worth it.");
  });

  it("saves a new grade", async () => {
    renderWithProviders(<CourseForm course={withBlock} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Grade"), { target: { value: "A" } });
    expect(await submit()).toMatchObject({ grade: "A", reflection: "Hard but worth it." });
  });

  it("clears both when emptied", async () => {
    renderWithProviders(<CourseForm course={withBlock} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Grade"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("How it went"), { target: { value: "  " } });
    expect(await submit()).toMatchObject({ grade: null, reflection: null });
  });

  it("does not ask for a grade on a tracked person's course", () => {
    renderWithProviders(<CourseForm course={withBlock} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("For"), { target: { value: "55555555-5555-4555-8555-555555555555" } });
    expect(screen.queryByLabelText("Grade")).not.toBeInTheDocument();
  });
});
