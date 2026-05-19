import type { ReactNode } from "react";

import { useTheme } from "../../state/ThemeContext";
import { IconRedo, IconSparkles, IconUndo } from "../icons";
import { TrafficLights } from "./TrafficLights";

interface IconButtonProps {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  testId?: string;
}

function TitlebarIconButton({
  label,
  onClick,
  disabled,
  children,
  testId,
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="inline-flex h-6 w-6 items-center justify-center rounded-control border border-transparent text-text hover:bg-surface-alt disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

interface TitlebarProps {
  title?: string;
}

export function Titlebar({ title = "simple-image-editor" }: TitlebarProps) {
  const { theme, toggle } = useTheme();
  return (
    <div className="relative flex h-9 shrink-0 items-center gap-3 border-b border-border bg-surface-alt px-3">
      <TrafficLights />
      <div className="flex-1" />
      <div
        className="pointer-events-none absolute inset-x-0 text-center text-[13px] font-semibold tracking-[-0.1px] text-text"
        aria-label="document-title"
      >
        {title}
      </div>
      <div className="z-10 flex items-center gap-1.5">
        <TitlebarIconButton label="Deshacer">
          <IconUndo size={13} />
        </TitlebarIconButton>
        <TitlebarIconButton label="Rehacer">
          <IconRedo size={13} />
        </TitlebarIconButton>
        <TitlebarIconButton
          label={`Cambiar a tema ${theme === "dark" ? "claro" : "oscuro"}`}
          onClick={toggle}
          testId="theme-toggle"
        >
          <IconSparkles size={13} />
        </TitlebarIconButton>
      </div>
    </div>
  );
}
