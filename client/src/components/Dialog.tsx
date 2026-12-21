import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";

interface Props {
  title: string;
  /** Gets focus back on close. Passed in because Safari does not focus a clicked button. */
  returnTo: HTMLElement;
  onClose(): void;
  children: ReactNode;
}

/** Modal. Focus starts on the first element with data-autofocus and stays inside until it closes. */
export function Dialog({ title, returnTo, onClose, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const start = box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current;
    start?.focus();
    return () => returnTo.focus();
  }, [returnTo]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") return onClose();
    if (event.key !== "Tab") return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>("button, input") ?? [])];
    const first = items[0];
    const last = items.at(-1);
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === box.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div className="backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
