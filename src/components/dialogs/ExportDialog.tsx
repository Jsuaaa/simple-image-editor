import { useEffect, useState, type FormEvent } from "react";

import type { ExportFormat, ExportResult } from "../../lib/types";
import { Modal } from "./Modal";

export interface ExportDialogProps {
  open: boolean;
  onConfirm: (result: ExportResult) => void;
  onCancel: () => void;
}

const FORMAT_OPTIONS: ReadonlyArray<{ value: ExportFormat; label: string }> = [
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG" },
  { value: "webp", label: "WebP" },
];

const DEFAULT_QUALITY = 92;

export function ExportDialog({ open, onConfirm, onCancel }: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>("png");
  const [quality, setQuality] = useState<number>(DEFAULT_QUALITY);

  useEffect(() => {
    if (open) {
      setFormat("png");
      setQuality(DEFAULT_QUALITY);
    }
  }, [open]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (format === "png") {
      onConfirm({ format });
    } else {
      onConfirm({ format, quality });
    }
  };

  const showQuality = format !== "png";

  return (
    <Modal open={open} onClose={onCancel} title="Exportar imagen" size="md">
      <form id="export-form" onSubmit={handleSubmit}>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-[12px] text-muted">Formato</legend>
          <div className="flex gap-2">
            {FORMAT_OPTIONS.map((opt) => {
              const checked = format === opt.value;
              return (
                <label
                  key={opt.value}
                  className={`flex h-8 flex-1 cursor-pointer items-center justify-center rounded-control border px-2 text-[12.5px] ${
                    checked
                      ? "border-accent-stroke bg-accent-soft text-text"
                      : "border-border bg-surface-alt text-muted hover:bg-surface-raised"
                  }`}
                >
                  <input
                    id={`export-format-${opt.value}`}
                    type="radio"
                    name="export-format"
                    value={opt.value}
                    checked={checked}
                    onChange={() => setFormat(opt.value)}
                    className="sr-only"
                  />
                  {opt.label}
                </label>
              );
            })}
          </div>
        </fieldset>

        {showQuality ? (
          <label className="mt-4 block">
            <span className="mb-1 flex items-center justify-between text-[12px] text-muted">
              <span>Calidad</span>
              <span className="text-text">{quality}</span>
            </span>
            <input
              id="export-quality"
              type="range"
              min={1}
              max={100}
              step={1}
              value={quality}
              onChange={(event) => setQuality(Number(event.target.value))}
              className="w-full"
              aria-label="Calidad"
            />
          </label>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-8 items-center rounded-control border border-border bg-surface px-3 text-[12.5px] font-medium text-text hover:bg-surface-alt"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex h-8 items-center rounded-control border border-transparent bg-accent px-3 text-[12.5px] font-medium text-white shadow-sm hover:brightness-95"
          >
            Aceptar
          </button>
        </div>
      </form>
    </Modal>
  );
}
