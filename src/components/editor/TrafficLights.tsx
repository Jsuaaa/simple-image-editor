interface DotProps {
  color: string;
  label: string;
}

function Dot({ color, label }: DotProps) {
  return (
    <span
      aria-label={label}
      role="presentation"
      className="block h-[12px] w-[12px] rounded-full shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.12)]"
      style={{ background: color }}
    />
  );
}

export function TrafficLights() {
  return (
    <div className="flex items-center gap-2" aria-hidden="true">
      <Dot color="#ff5f57" label="close" />
      <Dot color="#febc2e" label="minimize" />
      <Dot color="#28c840" label="zoom" />
    </div>
  );
}
