import { useEffect, useRef, type ReactNode, type MouseEvent } from "react";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  size?: "sm" | "md";
}

export function Modal({ open, onClose, title, children, size = "md" }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        if (typeof dlg.showModal === "function") {
          try {
            dlg.showModal();
          } catch {
            dlg.setAttribute("open", "");
          }
        } else {
          dlg.setAttribute("open", "");
        }
      }
    } else {
      if (dlg.open) {
        if (typeof dlg.close === "function") {
          try {
            dlg.close();
          } catch {
            dlg.removeAttribute("open");
          }
        } else {
          dlg.removeAttribute("open");
        }
      }
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    dlg.addEventListener("cancel", onCancel);
    return () => {
      dlg.removeEventListener("cancel", onCancel);
    };
  }, [onClose]);

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // Solo cierra cuando el click ocurre sobre el propio <dialog> (backdrop),
    // no sobre el contenido interno.
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const widthClass = size === "sm" ? "w-[320px]" : "w-[440px]";

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      onClick={handleBackdropClick}
      aria-label={title}
    >
      <div
        className={`${widthClass} max-w-full overflow-hidden rounded-section border border-border bg-surface text-text shadow-2xl`}
      >
        <header className="border-b border-separator px-5 py-3.5">
          <h2 className="text-[16px] font-semibold tracking-[-0.1px]">{title}</h2>
        </header>
        <div className="px-5 py-4">{children}</div>
      </div>
    </dialog>
  );
}
