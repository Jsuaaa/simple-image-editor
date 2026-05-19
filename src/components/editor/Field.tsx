interface FieldProps {
  label: string;
  value: string;
  suffix?: string;
}

export function Field({ label, value, suffix }: FieldProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-muted">{label}</span>
      <div className="flex h-[26px] items-center gap-1 rounded-md border border-border bg-surface px-2 text-[12px] text-text">
        <span className="flex-1 tracking-[-0.2px] font-mono">{value}</span>
        {suffix ? <span className="text-[11px] text-faint">{suffix}</span> : null}
      </div>
    </div>
  );
}
