import type { ReactNode } from "react";

import { useEditor } from "../../state/EditorContext";
import {
  IconExport,
  IconOpen,
  IconPlus,
  IconRedo,
  IconUndo,
} from "../icons";

const ZOOM_MIN = 0.1;
const ZOOM_MAX = 8;
const ZOOM_STEP = 1.25;

function clampZoom(z: number): number {
  if (Number.isNaN(z)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

interface ToolbarButtonProps {
  label: string;
  icon: ReactNode;
  primary?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

function ToolbarButton({
  label,
  icon,
  primary,
  disabled,
  onClick,
}: ToolbarButtonProps) {
  const base =
    "inline-flex h-7 items-center gap-1.5 rounded-control border px-2.5 text-[12.5px] font-medium tracking-[-0.05px] whitespace-nowrap disabled:opacity-40";
  const visual = primary
    ? "border-transparent bg-accent text-white shadow-sm hover:brightness-95"
    : "border-border bg-surface text-text hover:bg-surface-alt";
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${visual}`}
    >
      <span className="flex items-center">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

interface IconOnlyButtonProps {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}

function IconOnlyButton({ label, icon, disabled, onClick }: IconOnlyButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-6 w-6 items-center justify-center rounded-control text-text hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {icon}
    </button>
  );
}

interface ToolbarGroupProps {
  children: ReactNode;
}

function ToolbarGroup({ children }: ToolbarGroupProps) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-[9px] border border-border bg-surface-alt p-0.5">
      {children}
    </div>
  );
}

function VerticalSep() {
  return <div aria-hidden="true" className="mx-1 h-4 w-px bg-separator" />;
}

interface ZoomReadoutProps {
  zoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
}

function ZoomReadout({ zoom, onZoomOut, onZoomIn, onReset }: ZoomReadoutProps) {
  return (
    <ToolbarGroup>
      <IconOnlyButton
        label="Reducir zoom"
        icon={<span className="text-muted">−</span>}
        onClick={onZoomOut}
      />
      <span
        role="button"
        tabIndex={0}
        aria-label="Restablecer zoom"
        onDoubleClick={onReset}
        className="min-w-[44px] cursor-pointer select-none px-1 text-center text-[11.5px] text-text"
      >
        {Math.round(zoom * 100)}%
      </span>
      <IconOnlyButton
        label="Aumentar zoom"
        icon={<IconPlus size={13} />}
        onClick={onZoomIn}
      />
    </ToolbarGroup>
  );
}

interface ToolbarProps {
  onOpen?: () => void;
  onExport?: () => void;
  canExport?: boolean;
}

export function Toolbar({ onOpen, onExport, canExport = true }: ToolbarProps) {
  const { zoom, canUndo, canRedo, undo, redo, setZoom } = useEditor();
  const zoomIn = () => setZoom(clampZoom(zoom * ZOOM_STEP));
  const zoomOut = () => setZoom(clampZoom(zoom / ZOOM_STEP));
  const zoomReset = () => setZoom(1);
  return (
    <div
      role="toolbar"
      aria-label="Acciones"
      className="flex h-11 shrink-0 items-center gap-2.5 border-b border-border bg-surface px-3.5"
    >
      <ToolbarButton label="Abrir" icon={<IconOpen size={13} />} onClick={onOpen} />
      <ToolbarButton
        label="Exportar"
        icon={<IconExport size={13} />}
        primary
        disabled={!canExport}
        onClick={onExport}
      />
      <VerticalSep />
      <ToolbarGroup>
        <IconOnlyButton
          label="Deshacer"
          icon={<IconUndo size={13} />}
          disabled={!canUndo}
          onClick={undo}
        />
        <IconOnlyButton
          label="Rehacer"
          icon={<IconRedo size={13} />}
          disabled={!canRedo}
          onClick={redo}
        />
      </ToolbarGroup>
      <VerticalSep />
      <ZoomReadout
        zoom={zoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onReset={zoomReset}
      />
      <div className="flex-1" />
    </div>
  );
}
