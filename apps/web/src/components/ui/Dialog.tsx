import { useEffect, useId, useRef, type ReactNode } from "react";
import { CloseIcon } from "../icons";

export type DialogProps = {
  open: boolean;
  onClose: (returnValue?: string) => void;
  title?: ReactNode;
  ariaLabel?: string;
  dismissible?: boolean;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
};

function isOutsideRect(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

// Native <dialog> modal primitive following modern-web-guidance:
// - Opened via showModal(), closed via close() without role="dialog" / aria-modal.
// - Resets dialog.returnValue = "" in the close listener so Escape does not
//   replay a stale action value.
// - Requires BOTH pointerdown and pointerup outside bounds before light-dismiss
//   so a text-selection drag ending on the backdrop never closes the dialog.
export function Dialog({
  open,
  onClose,
  title,
  ariaLabel,
  dismissible = true,
  footer,
  className = "",
  children,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      const value = dialog.returnValue;
      dialog.returnValue = "";
      onClose(value || undefined);
    };
    const handleCancel = (e: Event) => {
      if (!dismissible) e.preventDefault();
    };
    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("cancel", handleCancel);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("cancel", handleCancel);
    };
  }, [onClose, dismissible]);

  return (
    <dialog
      ref={ref}
      className={`ds-dialog ${className}`.trim()}
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel : undefined}
      onPointerDown={(e) => {
        if (!dismissible || !ref.current) return;
        pressedOutsideRef.current = e.target === ref.current && isOutsideRect(ref.current, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (!dismissible || !ref.current) return;
        if (pressedOutsideRef.current && e.target === ref.current && isOutsideRect(ref.current, e.clientX, e.clientY)) {
          ref.current.close();
        }
        pressedOutsideRef.current = false;
      }}
    >
      {open ? (
        <>
          {title ? (
            <div className="ds-dialog-head">
              <h2 id={titleId} className="ds-dialog-title">
                {title}
              </h2>
              {dismissible ? (
                <button type="button" className="topbar-icon-btn" aria-label="Fermer" onClick={() => ref.current?.close()}>
                  <CloseIcon />
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="ds-dialog-body">{children}</div>
          {footer ? <div className="ds-dialog-foot">{footer}</div> : null}
        </>
      ) : null}
    </dialog>
  );
}
