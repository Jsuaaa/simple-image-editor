import type { ReactNode } from "react";

interface InspectorSectionProps {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}

export function InspectorSection({
  title,
  action,
  children,
}: InspectorSectionProps) {
  return (
    <section
      aria-label={title}
      className="border-b border-separator px-3.5 py-3"
    >
      <header className="mb-2.5 flex items-center justify-between">
        <h3 className="text-[10.5px] font-bold uppercase tracking-[0.6px] text-muted">
          {title}
        </h3>
        {action}
      </header>
      {children}
    </section>
  );
}
