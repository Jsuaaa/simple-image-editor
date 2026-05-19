import type { ComponentType } from "react";

import {
  IconAdjust,
  IconBrush,
  IconCrop,
  IconExport,
  IconMove,
  IconResize,
  IconShape,
  IconText,
  IconWand,
  type IconProps,
} from "../icons";
import type { ToolId } from "./types";

interface ToolRailItemConfig {
  id: ToolId;
  label: string;
  icon: ComponentType<IconProps>;
}

const ITEMS: ToolRailItemConfig[] = [
  { id: "move", label: "Mover", icon: IconMove },
  { id: "crop", label: "Recortar", icon: IconCrop },
  { id: "resize", label: "Tamaño", icon: IconResize },
  { id: "remove_bg", label: "Fondo", icon: IconWand },
  { id: "shape", label: "Forma", icon: IconShape },
  { id: "text", label: "Texto", icon: IconText },
  { id: "brush", label: "Pincel", icon: IconBrush },
  { id: "adjust", label: "Ajustes", icon: IconAdjust },
  { id: "export", label: "Exportar", icon: IconExport },
];

const SEPARATOR_AFTER: ReadonlySet<ToolId> = new Set(["resize", "adjust"]);

interface ToolRailItemProps {
  config: ToolRailItemConfig;
  active: boolean;
  onSelect: (id: ToolId) => void;
}

function ToolRailItem({ config, active, onSelect }: ToolRailItemProps) {
  const Icon = config.icon;
  const base =
    "w-full flex flex-col items-center gap-[3px] rounded-panel px-1 py-2 text-[9.5px] font-medium tracking-[-0.1px] border";
  const visual = active
    ? "bg-accent-soft text-accent border-accent-stroke"
    : "text-text border-transparent hover:bg-surface-alt";
  return (
    <button
      type="button"
      aria-label={config.label}
      aria-pressed={active}
      data-tool-id={config.id}
      onClick={() => onSelect(config.id)}
      className={`${base} ${visual}`}
    >
      <Icon size={18} />
      <span className="leading-[1.1]">{config.label}</span>
    </button>
  );
}

interface ToolRailProps {
  activeTool: ToolId | null;
  onSelect: (id: ToolId) => void;
}

export function ToolRail({ activeTool, onSelect }: ToolRailProps) {
  return (
    <nav
      aria-label="Herramientas"
      className="flex w-[72px] shrink-0 flex-col gap-1 border-r border-border bg-sidebar px-2 py-2.5"
    >
      {ITEMS.map((item) => (
        <div key={item.id} className="contents">
          <ToolRailItem
            config={item}
            active={activeTool === item.id}
            onSelect={onSelect}
          />
          {SEPARATOR_AFTER.has(item.id) ? (
            <div
              aria-hidden="true"
              className="my-2 h-px w-full bg-separator"
            />
          ) : null}
        </div>
      ))}
    </nav>
  );
}
