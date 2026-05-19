import type { ReactNode, SVGProps } from "react";

export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
  title?: string;
}

interface BaseIconProps extends IconProps {
  children: ReactNode;
}

export function Icon({
  size = 16,
  strokeWidth = 1.6,
  className,
  title,
  children,
  ...rest
}: BaseIconProps & Omit<SVGProps<SVGSVGElement>, keyof BaseIconProps>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export function IconOpen(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.2a1.5 1.5 0 0 1 1.1.46l1.3 1.4a1.5 1.5 0 0 0 1.1.46h7.3A1.5 1.5 0 0 1 21 9.82V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5Z" />
    </Icon>
  );
}

export function IconResize(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 4h6M4 4v6M4 4l6 6" />
      <path d="M20 20h-6M20 20v-6M20 20l-6-6" />
    </Icon>
  );
}

export function IconCrop(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 2v14a2 2 0 0 0 2 2h14" />
      <path d="M2 6h14a2 2 0 0 1 2 2v14" />
    </Icon>
  );
}

export function IconWand(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 4V2M15 10V8M11 6h2M17 6h2" />
      <path d="M5 19l8.5-8.5M13 8l3 3" />
    </Icon>
  );
}

export function IconShape(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="11" height="11" rx="1.5" />
      <circle cx="16" cy="16" r="5" />
    </Icon>
  );
}

export function IconExport(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 15V3M12 3l-4 4M12 3l4 4" />
      <path d="M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </Icon>
  );
}

export function IconUndo(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 5 5v0a5 5 0 0 1-5 5h-4" />
    </Icon>
  );
}

export function IconRedo(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9a5 5 0 0 0-5 5v0a5 5 0 0 0 5 5h4" />
    </Icon>
  );
}

export function IconImage(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M21 16l-5-5-9 9" />
    </Icon>
  );
}

export function IconUpload(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M21 15v3a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-3" />
      <path d="M12 3v13M12 3l-4 4M12 3l4 4" />
    </Icon>
  );
}

export function IconChevron(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 6l6 6-6 6" />
    </Icon>
  );
}

export function IconChevronDown(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  );
}

export function IconLayers(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3l9 5-9 5-9-5 9-5Z" />
      <path d="M3 13l9 5 9-5M3 17l9 5 9-5" />
    </Icon>
  );
}

export function IconInfo(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v0M12 11v5" />
    </Icon>
  );
}

export function IconLock(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Icon>
  );
}

export function IconMove(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
    </Icon>
  );
}

export function IconHand(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 11V5a1.5 1.5 0 1 1 3 0v6" />
      <path d="M12 11V4.5a1.5 1.5 0 1 1 3 0V11" />
      <path d="M15 11V6a1.5 1.5 0 1 1 3 0v7c0 4-3 7-7 7-3 0-4.7-1.8-6.3-4.5L3 12.5a1.5 1.5 0 0 1 2.6-1.5L7 13" />
    </Icon>
  );
}

export function IconText(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 5h16M12 5v15M8 20h8" />
    </Icon>
  );
}

export function IconBrush(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M18 3l3 3-9 9-3-3 9-9Z" />
      <path d="M9 12l-3 3a3 3 0 0 0-1 3l-2 2 3-1a3 3 0 0 0 3-1l3-3" />
    </Icon>
  );
}

export function IconAdjust(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h12M20 18h0" />
      <circle cx="14" cy="6" r="2" />
      <circle cx="8" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </Icon>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 12l5 5L20 7" />
    </Icon>
  );
}

export function IconX(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6l-12 12" />
    </Icon>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function IconSparkles(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 3l1.8 4.7L18 9l-4.2 1.3L12 15l-1.8-4.7L6 9l4.2-1.3L12 3Z" />
      <path d="M19 14l.9 2.3L22 17l-2.1.7L19 20l-.9-2.3L16 17l2.1-.7L19 14Z" />
    </Icon>
  );
}
