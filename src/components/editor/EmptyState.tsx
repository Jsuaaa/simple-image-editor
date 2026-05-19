import { IconUpload } from "../icons";

interface EmptyStateProps {
  onOpen?: () => void;
  dragActive?: boolean;
}

export function EmptyState({ onOpen, dragActive }: EmptyStateProps) {
  const borderClass = dragActive
    ? "border-accent bg-accent-soft/40"
    : "border-border-strong bg-surface-alt/50";
  return (
    <div
      role="region"
      aria-label="Estado vacío"
      data-drag-active={dragActive ? "true" : "false"}
      className={`flex max-w-[360px] flex-col items-center gap-3.5 rounded-section border border-dashed px-10 py-8 text-center text-muted ${borderClass}`}
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-[14px] border border-border bg-surface text-muted">
        <IconUpload size={26} />
      </div>
      <div>
        <div className="mb-1 text-[14px] font-semibold text-text">
          Arrastra una imagen aquí
        </div>
        <div className="text-[12px] text-muted">
          o haz clic en <span className="font-semibold text-accent">Abrir</span> para empezar.
          PNG, JPG, WebP, HEIC.
        </div>
      </div>
      <button
        type="button"
        aria-label="Abrir imagen"
        onClick={onOpen}
        className="inline-flex h-7 items-center gap-1.5 rounded-control bg-accent px-3 text-[12.5px] font-medium text-white hover:brightness-95"
      >
        Abrir…
      </button>
    </div>
  );
}
