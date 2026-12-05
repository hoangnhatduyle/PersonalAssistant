"use client";

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArthurSuggestions } from "@/components/arthur/ArthurSuggestions";
import { ArthurPortrait } from "@/components/arthur/ArthurPortrait";
import { CaptureChannel, type CaptureChannelHandle } from "@/components/assistant/CaptureChannel";
import { Button } from "@/components/ui/Button";
import { PAGE_PRESENTATION, type PageContext } from "@/lib/assistant/page-context";
import { ASSISTANT_NAME } from "@/lib/brand";

type Props = {
  channel: RefObject<CaptureChannelHandle | null>;
  /** The page behind the sheet, when it is one he is told about. */
  page: PageContext | null;
  /** The line under his name (assistant/page-context.ts). */
  looking: string;
  onClose: () => void;
};

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled])';

/** The sheet that rises from Arthur's bar: what he is looking at, a few suggestions, and the usual mic and text box. */
export function ArthurSheet({ channel, page, looking, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const presentation = page ? PAGE_PRESENTATION[page.kind] : null;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => opener?.focus();
  }, []);

  const close = () => {
    channel.current?.dismiss();
    onClose();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const keepFocusInside = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab") return;
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const edge = event.shiftKey ? items[0] : items.at(-1);
    if (!edge || document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? items.at(-1) : items[0])?.focus();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-bg-void/80" aria-hidden="true" onClick={close} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="arthur-sheet-title"
        onKeyDown={keepFocusInside}
        className="arthur-sheet relative flex max-h-[85dvh] w-full max-w-xl flex-col gap-4 rounded-t-3xl border border-b-0 border-accent-teal/35 bg-bg-void-elevated px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-5 shadow-panel"
      >
        <header className="flex shrink-0 items-center gap-5 pl-3">
          <ArthurPortrait size="sm" />
          <div className="min-w-0 flex-1">
            <h2 id="arthur-sheet-title" className="font-display text-lg font-semibold text-text-primary">
              {ASSISTANT_NAME}
            </h2>
            <p className="text-xs text-text-secondary">{looking}</p>
          </div>
          <Button ref={closeButton} size="sm" variant="ghost" onClick={close}>
            Close
          </Button>
        </header>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          {presentation && <ArthurSuggestions suggestions={presentation.chips} onAsk={(text) => channel.current?.ask(text)} />}
          <CaptureChannel ref={channel} compact />
        </div>
      </div>
    </div>,
    document.body,
  );
}
