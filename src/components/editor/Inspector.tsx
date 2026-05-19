import type { ReactNode } from "react";

import type { SupportedImageFormat } from "../../lib/types";
import { useEditor } from "../../state/EditorContext";
import {
  IconCrop,
  IconOpen,
  IconResize,
  IconShape,
  IconWand,
} from "../icons";
import { Field } from "./Field";
import { InspectorSection } from "./InspectorSection";

function formatLabel(format: SupportedImageFormat): string {
  if (format === "png") return "PNG";
  if (format === "jpg") return "JPEG";
  return "WebP";
}

type HistoryIconKind = "open" | "resize" | "crop" | "wand" | "shape";

function pickIconForLabel(label: string): HistoryIconKind {
  const lower = label.toLowerCase();
  if (lower.startsWith("redimensionar")) return "resize";
  if (lower.startsWith("recortar")) return "crop";
  if (lower.startsWith("quitar fondo")) return "wand";
  if (lower.startsWith("aplicar")) return "shape";
  return "open";
}

function HistoryIcon({ kind }: { kind: HistoryIconKind }): ReactNode {
  if (kind === "resize") return <IconResize size={12} />;
  if (kind === "crop") return <IconCrop size={12} />;
  if (kind === "wand") return <IconWand size={12} />;
  if (kind === "shape") return <IconShape size={12} />;
  return <IconOpen size={12} />;
}

export function Inspector() {
  const { currentImage, history, activeTool, cropRect } = useEditor();
  const width = currentImage ? String(currentImage.width) : "—";
  const height = currentImage ? String(currentImage.height) : "—";
  const format = currentImage ? formatLabel(currentImage.format) : "—";
  const colorSpace = currentImage ? "sRGB" : "—";
  const resolution = currentImage ? "72" : "—";

  const cropVisible = activeTool === "crop";

  return (
    <aside
      aria-label="Inspector"
      className="flex w-[248px] shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-border bg-panel"
    >
      <InspectorSection title="Image">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Width" value={width} suffix={currentImage ? "px" : undefined} />
          <Field label="Height" value={height} suffix={currentImage ? "px" : undefined} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="Format" value={format} />
          <Field label="Color Space" value={colorSpace} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field
            label="Resolution"
            value={resolution}
            suffix={currentImage ? "ppi" : undefined}
          />
        </div>
      </InspectorSection>

      <InspectorSection title="History">
        {history.labels.length === 0 ? (
          <p className="text-muted text-[11px]">Sin operaciones todavía</p>
        ) : (
          <ul className="flex flex-col gap-1" data-testid="history-list">
            {history.labels.map((label, index) => {
              const isActive = index === history.cursor;
              const isFuture = index > history.cursor;
              const classes = [
                "flex w-full items-center gap-2 rounded-control px-2 py-1 text-left text-[11.5px]",
                isActive ? "bg-accent-soft text-accent" : "text-text hover:bg-surface-alt",
                isFuture ? "text-muted opacity-50" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <li key={`${index}-${label}`}>
                  <button
                    type="button"
                    aria-label={`Estado ${index + 1}: ${label}`}
                    aria-current={isActive ? "step" : undefined}
                    data-testid={`history-item-${index}`}
                    onClick={() => history.jumpTo(index)}
                    className={classes}
                  >
                    <span className="shrink-0 text-muted" aria-hidden="true">
                      <HistoryIcon kind={pickIconForLabel(label)} />
                    </span>
                    <span className="flex-1 truncate">{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </InspectorSection>

      {cropVisible ? (
        <InspectorSection title="Crop">
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="X"
              value={cropRect ? String(cropRect.x) : "—"}
              suffix={cropRect ? "px" : undefined}
            />
            <Field
              label="Y"
              value={cropRect ? String(cropRect.y) : "—"}
              suffix={cropRect ? "px" : undefined}
            />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Field
              label="Width"
              value={cropRect ? String(cropRect.width) : "—"}
              suffix={cropRect ? "px" : undefined}
            />
            <Field
              label="Height"
              value={cropRect ? String(cropRect.height) : "—"}
              suffix={cropRect ? "px" : undefined}
            />
          </div>
        </InspectorSection>
      ) : null}
    </aside>
  );
}
