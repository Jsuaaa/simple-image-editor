import { useEditor } from "../../state/EditorContext";
import { IconChevronDown } from "../icons";

export function StatusBar() {
  const { currentImage, zoom } = useEditor();
  const dims = currentImage
    ? `${currentImage.width} × ${currentImage.height}`
    : "— × —";
  const zoomPct = Math.round(zoom * 100);
  return (
    <footer
      role="contentinfo"
      aria-label="Estado"
      className="flex h-[26px] shrink-0 items-center gap-3 border-t border-separator bg-surface-alt px-3 font-mono text-[11px] tracking-[-0.1px] text-muted"
    >
      <span aria-label="dimensiones">{dims}</span>
      <div className="flex-1" />
      <span className="text-muted">Zoom</span>
      <div className="flex items-center gap-1.5">
        <span className="text-faint">−</span>
        <span className="min-w-[36px] text-center text-text">{zoomPct}%</span>
        <span className="text-faint">+</span>
      </div>
      <button
        type="button"
        aria-label="Ajustes de zoom"
        className="inline-flex h-5 w-5 items-center justify-center rounded-control text-muted hover:bg-surface-raised"
      >
        <IconChevronDown size={11} />
      </button>
    </footer>
  );
}
