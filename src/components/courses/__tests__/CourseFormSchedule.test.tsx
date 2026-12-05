import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/render";
import { CourseForm } from "@/components/courses/CourseForm";

vi.mock("@/hooks/usePeople", () => ({ usePeople: () => ({ data: { rows: [] } }) }));
vi.mock("@/hooks/useUserTimezone", () => ({ useUserTimezone: () => "UTC" }));

describe("CourseForm without a meeting schedule", () => {
  const onSubmit = vi.fn();
  beforeEach(() => onSubmit.mockReset().mockResolvedValue(undefined));

  const fillName = () => fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Online seminar" } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  it("saves a course with no meeting days as having no meetings", async () => {
    renderWithProviders(<CourseForm onSubmit={onSubmit} />);
    fillName();
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].meeting_blocks).toEqual([]);
  });

  it("still asks for days when one of several time windows has none", async () => {
    renderWithProviders(<CourseForm onSubmit={onSubmit} defaultBlock={{ days: [1], startMinutes: 540, endMinutes: 600 }} />);
    fillName();
    fireEvent.click(screen.getByRole("button", { name: "+ Add another time window" }));
    save();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
