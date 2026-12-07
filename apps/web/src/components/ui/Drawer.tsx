import { useEffect, useId, useRef, type ReactNode } from "react";
import { CloseIcon } from "../icons";

export type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  side?: "left" | "right";
  modal?: boolean;
  className?: string;
  children: ReactNode;
};

function isOutsideRect(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

// Supports both modal sheet mode (<dialog> at 100svh for narrow screens) and
// non-modal docked lateral inspector mode (<aside> for wide desktop layouts).
export function Drawer({
  open,
  onClose,
  title,
  side = "right",
  modal = true,
  className = "",
  children,
}: DrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    if (!modal) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, modal]);

  useEffect(() => {
    if (!modal) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose, modal]);

  if (!modal) {
    if (!open) return null;
    return (
      <aside className={`inspector-panel ${className}`.trim()} aria-labelledby={titleId}>
        <div className="inspector-head">
          <h2 id={titleId} className="inspector-title">
            {title}
          </h2>
          <button type="button" className="topbar-icon-btn" aria-label="Fermer l'inspecteur" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="inspector-body">{children}</div>
      </aside>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      data-side={side}
      className={`ds-drawer-dialog ${className}`.trim()}
      aria-labelledby={titleId}
      onPointerDown={(e) => {
        if (!dialogRef.current) return;
        pressedOutsideRef.current =
          e.target === dialogRef.current && isOutsideRect(dialogRef.current, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (!dialogRef.current) return;
        if (
          pressedOutsideRef.current &&
          e.target === dialogRef.current &&
          isOutsideRect(dialogRef.current, e.clientX, e.clientY)
        ) {
          dialogRef.current.close();
        }
        pressedOutsideRef.current = false;
      }}
    >
      {open ? (
        <>
          <div className="inspector-head">
            <h2 id={titleId} className="inspector-title">
              {title}
            </h2>
            <button
              type="button"
              className="topbar-icon-btn"
              aria-label="Fermer l'inspecteur"
              onClick={() => dialogRef.current?.close()}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="inspector-body">{children}</div>
        </>
      ) : null}
    </dialog>
  );
}
