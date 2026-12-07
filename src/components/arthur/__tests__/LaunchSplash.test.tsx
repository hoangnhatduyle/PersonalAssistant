import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { LaunchSplash, LAUNCH_ONCE_SCRIPT } from "@/components/arthur/LaunchSplash";

const sound = vi.hoisted(() => ({ play: vi.fn(), stop: vi.fn() }));
vi.mock("@/lib/voice/launch-sound", () => ({ playLaunchSound: sound.play }));
const standalone = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));

const splash = (container: HTMLElement) => container.querySelector<HTMLElement>("#launch-splash");
// jsdom has no AnimationEvent, so React listens for the prefixed name.
const endAnimation = (element: Element) => fireEvent(element, new Event("webkitAnimationEnd", { bubbles: true }));
const runScript = () => new Function(LAUNCH_ONCE_SCRIPT)();

describe("LaunchSplash", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    sound.play.mockReset().mockReturnValue(sound.stop);
    standalone(false);
  });

  it("sounds only in the installed app, and stops when skipped", () => {
    const inTab = render(<LaunchSplash />);
    expect(sound.play).not.toHaveBeenCalled();
    inTab.unmount();
    standalone(true);
    const { container } = render(<LaunchSplash />);
    expect(sound.play).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector("#launch-splash")!);
    expect(sound.stop).toHaveBeenCalled();
  });

  it("shows his name and statement", () => {
    const { container } = render(<LaunchSplash />);
    expect(splash(container)).toHaveTextContent("Arthur");
    expect(splash(container)).toHaveTextContent("At your service, sir.");
  });

  it("leaves when tapped and is removed once it has faded", () => {
    const { container } = render(<LaunchSplash />);
    fireEvent.click(screen.getByText("Arthur"));
    expect(splash(container)).toHaveAttribute("data-leaving", "true");
    endAnimation(splash(container)!);
    expect(splash(container)).toBeNull();
  });

  it("stays while the animations inside it finish", () => {
    const { container } = render(<LaunchSplash />);
    endAnimation(screen.getByText("Arthur"));
    expect(splash(container)).not.toBeNull();
  });

  it("stays out of the way of an incoming call", () => {
    window.history.pushState({}, "", "/incoming-call");
    const { container } = render(<LaunchSplash />);
    runScript();
    expect(splash(container)).toHaveAttribute("data-seen");
    window.history.pushState({}, "", "/");
  });

  it("plays once per app launch, so a reload does not replay it", () => {
    const { container } = render(<LaunchSplash />);
    runScript();
    expect(splash(container)).not.toHaveAttribute("data-seen");
    runScript();
    expect(splash(container)).toHaveAttribute("data-seen");
  });
});
