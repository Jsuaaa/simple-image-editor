import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import type {
  CircleShapeParams,
  EllipseShapeParams,
  RoundedRectShapeParams,
  ShapeChoice,
  ShapeKind,
  TriangleShapeParams,
} from "../../lib/types";
import { Modal } from "./Modal";

export interface ShapeDialogProps {
  open: boolean;
  current: { width: number; height: number };
  onConfirm: (choice: ShapeChoice) => void;
  onCancel: () => void;
}

const SHAPE_OPTIONS: ReadonlyArray<{ value: ShapeKind; label: string }> = [
  { value: "circle", label: "Círculo" },
  { value: "ellipse", label: "Elipse" },
  { value: "triangle", label: "Triángulo" },
  { value: "rounded_rect", label: "Rectángulo redondeado" },
];

export const PARTIAL_TRIANGLE_MSG = "Rellena los 6 vértices o ninguno.";
export const NON_INT_MSG = "Los valores deben ser enteros.";

type FieldKey =
  | "cx"
  | "cy"
  | "radius"
  | "rx"
  | "ry"
  | "x"
  | "y"
  | "width"
  | "height"
  | "x1"
  | "y1"
  | "x2"
  | "y2"
  | "x3"
  | "y3";

type FieldMap = Partial<Record<FieldKey, string>>;

const EMPTY_FIELDS: FieldMap = {};

function readIntOrInvalid(raw: string | undefined): number | undefined | "invalid" {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return "invalid";
  return n;
}

function fieldsForShape(shape: ShapeKind): FieldKey[] {
  switch (shape) {
    case "circle":
      return ["cx", "cy", "radius"];
    case "ellipse":
      return ["cx", "cy", "rx", "ry"];
    case "triangle":
      return ["x1", "y1", "x2", "y2", "x3", "y3"];
    case "rounded_rect":
      return ["x", "y", "width", "height", "radius"];
  }
}

function inputIdFor(shape: ShapeKind, field: FieldKey): string {
  const prefix: Record<ShapeKind, string> = {
    circle: "shape-circle-",
    ellipse: "shape-ellipse-",
    triangle: "shape-triangle-",
    rounded_rect: "shape-rrect-",
  };
  return `${prefix[shape]}${field}`;
}

function buildChoice(
  shape: ShapeKind,
  fields: FieldMap,
): { ok: true; value: ShapeChoice } | { ok: false; error: string } {
  if (shape === "circle") {
    const cx = readIntOrInvalid(fields.cx);
    const cy = readIntOrInvalid(fields.cy);
    const radius = readIntOrInvalid(fields.radius);
    if (cx === "invalid" || cy === "invalid" || radius === "invalid") {
      return { ok: false, error: NON_INT_MSG };
    }
    const params: CircleShapeParams = {};
    if (typeof cx === "number") params.cx = cx;
    if (typeof cy === "number") params.cy = cy;
    if (typeof radius === "number") params.radius = radius;
    return { ok: true, value: { shape: "circle", params } };
  }
  if (shape === "ellipse") {
    const cx = readIntOrInvalid(fields.cx);
    const cy = readIntOrInvalid(fields.cy);
    const rx = readIntOrInvalid(fields.rx);
    const ry = readIntOrInvalid(fields.ry);
    if (cx === "invalid" || cy === "invalid" || rx === "invalid" || ry === "invalid") {
      return { ok: false, error: NON_INT_MSG };
    }
    const params: EllipseShapeParams = {};
    if (typeof cx === "number") params.cx = cx;
    if (typeof cy === "number") params.cy = cy;
    if (typeof rx === "number") params.rx = rx;
    if (typeof ry === "number") params.ry = ry;
    return { ok: true, value: { shape: "ellipse", params } };
  }
  if (shape === "triangle") {
    const order: FieldKey[] = ["x1", "y1", "x2", "y2", "x3", "y3"];
    const values = order.map((k) => readIntOrInvalid(fields[k]));
    if (values.some((v) => v === "invalid")) {
      return { ok: false, error: NON_INT_MSG };
    }
    const filledCount = values.filter((v) => typeof v === "number").length;
    if (filledCount === 0) {
      return { ok: true, value: { shape: "triangle", params: {} } };
    }
    if (filledCount === 6) {
      const nums = values as number[];
      const params: TriangleShapeParams = {
        vertices: [
          [nums[0], nums[1]],
          [nums[2], nums[3]],
          [nums[4], nums[5]],
        ],
      };
      return { ok: true, value: { shape: "triangle", params } };
    }
    return { ok: false, error: PARTIAL_TRIANGLE_MSG };
  }
  // rounded_rect
  const x = readIntOrInvalid(fields.x);
  const y = readIntOrInvalid(fields.y);
  const width = readIntOrInvalid(fields.width);
  const height = readIntOrInvalid(fields.height);
  const radius = readIntOrInvalid(fields.radius);
  if (
    x === "invalid" ||
    y === "invalid" ||
    width === "invalid" ||
    height === "invalid" ||
    radius === "invalid"
  ) {
    return { ok: false, error: NON_INT_MSG };
  }
  const params: RoundedRectShapeParams = {};
  if (typeof x === "number") params.x = x;
  if (typeof y === "number") params.y = y;
  if (typeof width === "number") params.width = width;
  if (typeof height === "number") params.height = height;
  if (typeof radius === "number") params.radius = radius;
  return { ok: true, value: { shape: "rounded_rect", params } };
}

export function ShapeDialog({ open, onConfirm, onCancel }: ShapeDialogProps) {
  const [shape, setShape] = useState<ShapeKind>("circle");
  const [fields, setFields] = useState<FieldMap>(EMPTY_FIELDS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setShape("circle");
      setFields(EMPTY_FIELDS);
      setError(null);
    }
  }, [open]);

  const setField = (key: FieldKey, value: string) => {
    setFields((prev) => ({ ...prev, [key]: value }));
  };

  const handleShapeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setShape(event.target.value as ShapeKind);
    setFields(EMPTY_FIELDS);
    setError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const built = buildChoice(shape, fields);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setError(null);
    onConfirm(built.value);
  };

  const visibleFields = fieldsForShape(shape);

  return (
    <Modal open={open} onClose={onCancel} title="Aplicar forma" size="md">
      <form id="shape-form" onSubmit={handleSubmit}>
        <label className="block">
          <span className="mb-1 block text-[12px] text-muted">Forma</span>
          <select
            id="shape-select"
            value={shape}
            onChange={handleShapeChange}
            className="h-8 w-full rounded-control border border-border bg-surface-alt px-2 text-[13px] text-text outline-none focus:border-accent-stroke"
          >
            {SHAPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {visibleFields.map((key) => (
            <label key={key} className="block">
              <span className="mb-1 block text-[11.5px] text-muted">{key}</span>
              <input
                id={inputIdFor(shape, key)}
                type="number"
                step="1"
                placeholder="auto"
                value={fields[key] ?? ""}
                onChange={(event) => setField(key, event.target.value)}
                className="h-8 w-full rounded-control border border-border bg-surface-alt px-2 text-[13px] text-text outline-none focus:border-accent-stroke"
              />
            </label>
          ))}
        </div>

        <p className="mt-2 text-[11.5px] text-faint">
          Deja los campos vacíos para usar la forma inscrita automáticamente.
        </p>

        {error ? (
          <p role="alert" className="mt-2 text-[12px] text-red-500">
            {error}
          </p>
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
