export interface SpinnerProps {
  visible: boolean;
  label?: string;
}

const DEFAULT_LABEL = "Procesando…";

export function Spinner({ visible, label }: SpinnerProps) {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/30 backdrop-blur-sm"
    >
      <svg
        aria-hidden="true"
        className="h-8 w-8 animate-spin text-white"
        viewBox="0 0 24 24"
        fill="none"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="3"
        />
        <path
          d="M21 12a9 9 0 0 1-9 9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[13px] font-medium text-white">{label ?? DEFAULT_LABEL}</span>
    </div>
  );
}
