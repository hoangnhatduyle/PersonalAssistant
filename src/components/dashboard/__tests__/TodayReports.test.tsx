import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ArthurReport } from "../ArthurReport";

vi.mock("@/lib/env", () => ({ publicEnv: { supabaseUrl: "http://localhost", supabaseAnonKey: "anon" } }));

function Pair() {
  const [open, setOpen] = useState<string | null>(null);
  const props = (name: string) => ({ title: name, summary: "Waiting", open: open === name, onToggle: () => setOpen((current) => (current === name ? null : name)) });
  return (
    <>
      <ArthurReport {...props("First")}>first body</ArthurReport>
      <ArthurReport {...props("Second")}>second body</ArthurReport>
    </>
  );
}

describe("ArthurReport", () => {
  it("opens one report at a time and closes it from its own tab", () => {
    render(<Pair />);
    const first = screen.getByRole("button", { name: /First/ });
    fireEvent.click(first);
    expect(screen.getByRole("region", { name: "First" })).toHaveTextContent("first body");
    expect(first).toHaveAttribute("aria-controls", screen.getByRole("region", { name: "First" }).id);

    fireEvent.click(screen.getByRole("button", { name: /Second/ }));
    expect(screen.queryByRole("region", { name: "First" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Second" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Second/ }));
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});
