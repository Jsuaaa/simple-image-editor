import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";

import type { ResizeDialogResult } from "../../lib/types";
import { Modal } from "./Modal";

export interface ResizeDialogProps {
  open: boolean;
  current: { width: number; height: number };
  onConfirm: (result: ResizeDialogResult) => void;
  onCancel: () => void;
}

function isPositiveInt(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value > 0;
}

export function ResizeDialog({ open, current, onConfirm, onCancel }: ResizeDialogProps) {
  const initialRatio = useMemo(() => {
    if (current.height <= 0) return 1;
    return current.width / current.height;
  }, [current.width, current.height]);

  const [widthStr, setWidthStr] = useState<string>(String(current.width));
  const [heightStr, setHeightStr] = useState<string>(String(current.height));
  const [keepAspect, setKeepAspect] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setWidthStr(String(current.width));
      setHeightStr(String(current.height));
      setKeepAspect(true);
      setError(null);
    }
  }, [open, current.width, current.height]);

  const handleWidthChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setWidthStr(raw);
    if (keepAspect && raw !== "") {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0 && initialRatio > 0) {
        const h = Math.round(n / initialRatio);
        setHeightStr(String(h));
      }
    }
  };

  const handleHeightChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setHeightStr(raw);
    if (keepAspect && raw !== "") {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0 && initialRatio > 0) {
        const w = Math.round(n * initialRatio);
        setWidthStr(String(w));
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const w = Number(widthStr);
    const h = Number(heightStr);
    if (!isPositiveInt(w) || !isPositiveInt(h)) {
      setError("Introduce números enteros positivos.");
      return;
    }
    setError(null);
    onConfirm({ width: w, height: h, keepAspect });
  };

  return (
    <Modal open={open} onClose={onCancel} title="Redimensionar imagen" size="md">
      <form id="resize-form" onSubmit={handleSubmit}>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[12px] text-muted">Ancho (px)</span>
            <input
              id="resize-width"
              type="number"
              min={1}
              step={1}
              value={widthStr}
              onChange={handleWidthChange}
              className="h-8 w-full rounded-control border border-border bg-surface-alt px-2 text-[13px] text-text outline-none focus:border-accent-stroke"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-muted">Alto (px)</span>
            <input
              id="resize-height"
              type="number"
              min={1}
              step={1}
              value={heightStr}
              onChange={handleHeightChange}
              className="h-8 w-full rounded-control border border-border bg-surface-alt px-2 text-[13px] text-text outline-none focus:border-accent-stroke"
            />
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-text">
            <input
              id="resize-keep-aspect"
              type="checkbox"
              checked={keepAspect}
              onChange={(event) => setKeepAspect(event.target.checked)}
            />
            <span>Conservar proporción</span>
          </label>
          {error ? (
            <p role="alert" className="text-[12px] text-red-500">
              {error}
            </p>
          ) : null}
        </div>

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
