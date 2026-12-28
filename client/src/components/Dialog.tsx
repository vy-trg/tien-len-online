import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "../i18nContext";

interface Props {
  title: string;
  /** Gets focus back on close. Passed in because Safari does not focus a clicked button. */
  returnTo: HTMLElement;
  onClose(): void;
  /** Long content: a header with a Close button, full width from the bottom on phones. */
  sheet?: boolean;
  /** In the sheet's header, before Close. */
  actions?: ReactNode;
  children: ReactNode;
}

/** Modal. Focus starts on the first element with data-autofocus and stays inside until it closes. */
export function Dialog({ title, returnTo, onClose, sheet, actions, children }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const start = box.current?.querySelector<HTMLElement>("[data-autofocus]") ?? box.current;
    start?.focus();
    return () => returnTo.focus();
  }, [returnTo]);

  // A focused button that disappears would leave the keyboard outside the dialog.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus();
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") return onClose();
    if (event.key !== "Tab") return;
    const items = [
      ...(box.current?.querySelectorAll<HTMLElement>('button, input, [tabindex="0"]') ?? []),
    ];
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
    <div
      className="backdrop"
      data-sheet={sheet}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={box}
        className={sheet ? "dialog sheet" : "dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {sheet ? (
          <header className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            {actions}
            <button
              type="button"
              className="bar-button"
              aria-label={t("dialog.close")}
              data-autofocus
              onClick={onClose}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
        ) : (
          <h2 id={titleId}>{title}</h2>
        )}
        {children}
      </div>
    </div>
  );
}
