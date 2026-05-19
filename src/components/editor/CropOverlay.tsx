import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";

import type { RenderedRect } from "../../lib/preview";
import { clampRectToImage, type Point, type Rect } from "../../lib/selection";
import { useEditor } from "../../state/EditorContext";

export type CropRatio = "free" | "1:1" | "4:3" | "16:9";

const RATIO_VALUE: Record<CropRatio, number | null> = {
  free: null,
  "1:1": 1,
  "4:3": 4 / 3,
  "16:9": 16 / 9,
};

const RATIO_OPTIONS: { id: CropRatio; label: string }[] = [
  { id: "free", label: "Libre" },
  { id: "1:1", label: "1:1" },
  { id: "4:3", label: "4:3" },
  { id: "16:9", label: "16:9" },
];

type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

const HANDLES: { id: HandleId; label: string }[] = [
  { id: "nw", label: "Esquina superior izquierda" },
  { id: "n", label: "Lado superior" },
  { id: "ne", label: "Esquina superior derecha" },
  { id: "e", label: "Lado derecho" },
  { id: "se", label: "Esquina inferior derecha" },
  { id: "s", label: "Lado inferior" },
  { id: "sw", label: "Esquina inferior izquierda" },
  { id: "w", label: "Lado izquierdo" },
];

const HANDLE_CURSOR: Record<HandleId, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

type DragMode =
  | { kind: "none" }
  | { kind: "move"; startRect: Rect; startPoint: Point }
  | { kind: "resize"; handle: HandleId; startRect: Rect; startPoint: Point }
  | { kind: "draw"; startPoint: Point };

export interface CropOverlayProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  rendered: RenderedRect;
  imgWidth: number;
  imgHeight: number;
  onConfirm: (rectImg: Rect) => void;
  onCancel: () => void;
}

// `rendered` viene en píxeles del canvas (resolución canvas.width × canvas.height).
// El overlay vive en el DOM con coords CSS. Convertimos `rendered` a CSS px
// usando `canvas.getBoundingClientRect()` para alinearnos exactamente con la
// imagen pintada (que ya está escalada por el browser).
function renderedToCss(canvas: HTMLCanvasElement, rendered: RenderedRect): RenderedRect {
  const cssRect = canvas.getBoundingClientRect();
  if (canvas.width === 0 || canvas.height === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const sx = cssRect.width / canvas.width;
  const sy = cssRect.height / canvas.height;
  return {
    x: rendered.x * sx,
    y: rendered.y * sy,
    width: rendered.width * sx,
    height: rendered.height * sy,
  };
}

function clientToImage(
  canvas: HTMLCanvasElement,
  rendered: RenderedRect,
  imgW: number,
  imgH: number,
  clientX: number,
  clientY: number,
): Point {
  const cssRendered = renderedToCss(canvas, rendered);
  const canvasRect = canvas.getBoundingClientRect();
  if (cssRendered.width === 0 || cssRendered.height === 0) {
    return { x: 0, y: 0 };
  }
  const localX = clientX - canvasRect.left - cssRendered.x;
  const localY = clientY - canvasRect.top - cssRendered.y;
  return {
    x: (localX / cssRendered.width) * imgW,
    y: (localY / cssRendered.height) * imgH,
  };
}

function applyRatio(rect: Rect, ratio: number, anchor: HandleId | "center"): Rect {
  if (rect.width <= 0 || rect.height <= 0) return rect;
  const targetWidth = Math.max(rect.width, rect.height * ratio);
  const targetHeight = targetWidth / ratio;

  let x = rect.x;
  let y = rect.y;

  switch (anchor) {
    case "nw":
      x = rect.x + rect.width - targetWidth;
      y = rect.y + rect.height - targetHeight;
      break;
    case "n":
      x = rect.x + (rect.width - targetWidth) / 2;
      y = rect.y + rect.height - targetHeight;
      break;
    case "ne":
      x = rect.x;
      y = rect.y + rect.height - targetHeight;
      break;
    case "e":
      x = rect.x;
      y = rect.y + (rect.height - targetHeight) / 2;
      break;
    case "se":
      x = rect.x;
      y = rect.y;
      break;
    case "s":
      x = rect.x + (rect.width - targetWidth) / 2;
      y = rect.y;
      break;
    case "sw":
      x = rect.x + rect.width - targetWidth;
      y = rect.y;
      break;
    case "w":
      x = rect.x;
      y = rect.y + (rect.height - targetHeight) / 2;
      break;
    case "center":
      x = rect.x + (rect.width - targetWidth) / 2;
      y = rect.y + (rect.height - targetHeight) / 2;
      break;
  }
  return { x, y, width: targetWidth, height: targetHeight };
}

function resizeFromHandle(
  startRect: Rect,
  startPoint: Point,
  currentPoint: Point,
  handle: HandleId,
): Rect {
  const dx = currentPoint.x - startPoint.x;
  const dy = currentPoint.y - startPoint.y;

  let left = startRect.x;
  let top = startRect.y;
  let right = startRect.x + startRect.width;
  let bottom = startRect.y + startRect.height;

  if (handle === "nw" || handle === "n" || handle === "ne") top = startRect.y + dy;
  if (handle === "sw" || handle === "s" || handle === "se") bottom = startRect.y + startRect.height + dy;
  if (handle === "nw" || handle === "w" || handle === "sw") left = startRect.x + dx;
  if (handle === "ne" || handle === "e" || handle === "se") right = startRect.x + startRect.width + dx;

  if (left > right) {
    const tmp = left;
    left = right;
    right = tmp;
  }
  if (top > bottom) {
    const tmp = top;
    top = bottom;
    bottom = tmp;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

interface OverlayDimsInCss {
  // Posición y tamaño en píxeles CSS del rect de selección (relativo al canvas).
  rectCss: RenderedRect;
  // Posición y tamaño en píxeles CSS del área de la imagen pintada.
  imageCss: RenderedRect;
}

function computeCss(
  canvas: HTMLCanvasElement | null,
  rendered: RenderedRect,
  rect: Rect,
  imgW: number,
  imgH: number,
): OverlayDimsInCss {
  if (!canvas) {
    return {
      rectCss: { x: 0, y: 0, width: 0, height: 0 },
      imageCss: { x: 0, y: 0, width: 0, height: 0 },
    };
  }
  const imageCss = renderedToCss(canvas, rendered);
  if (imgW === 0 || imgH === 0) {
    return { rectCss: { x: 0, y: 0, width: 0, height: 0 }, imageCss };
  }
  const sx = imageCss.width / imgW;
  const sy = imageCss.height / imgH;
  const rectCss: RenderedRect = {
    x: imageCss.x + rect.x * sx,
    y: imageCss.y + rect.y * sy,
    width: rect.width * sx,
    height: rect.height * sy,
  };
  return { rectCss, imageCss };
}

export function CropOverlay({
  canvasRef,
  rendered,
  imgWidth,
  imgHeight,
  onConfirm,
  onCancel,
}: CropOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const { setCropRect } = useEditor();
  const [rect, setRect] = useState<Rect>(() => ({
    x: 0,
    y: 0,
    width: imgWidth,
    height: imgHeight,
  }));
  const [ratio, setRatio] = useState<CropRatio>("free");
  const [drag, setDrag] = useState<DragMode>({ kind: "none" });
  // Forzar repaint cuando cambien dimensiones del canvas (ResizeObserver).
  const [, setTick] = useState(0);
  const dragRef = useRef<DragMode>({ kind: "none" });
  dragRef.current = drag;

  // Si cambia la imagen subyacente, reseteamos el rect a "toda la imagen".
  useEffect(() => {
    setRect({ x: 0, y: 0, width: imgWidth, height: imgHeight });
  }, [imgWidth, imgHeight]);

  // ResizeObserver sobre el canvas para reposicionar el overlay si cambia.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof ResizeObserver === "undefined") {
      const handler = () => setTick((t) => t + 1);
      window.addEventListener("resize", handler);
      return () => window.removeEventListener("resize", handler);
    }
    const observer = new ResizeObserver(() => setTick((t) => t + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [canvasRef]);

  // Auto-focus para que Enter/Esc funcionen sin clic previo.
  useEffect(() => {
    overlayRef.current?.focus();
  }, []);

  // Publica el rect actual al EditorContext para que el Inspector lo muestre.
  useEffect(() => {
    setCropRect({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
  }, [rect, setCropRect]);

  // Al desmontar, limpia el rect del contexto.
  useEffect(() => {
    return () => {
      setCropRect(null);
    };
  }, [setCropRect]);

  const clamp = useCallback(
    (r: Rect) => clampRectToImage(r, imgWidth, imgHeight),
    [imgWidth, imgHeight],
  );

  const setRectClamped = useCallback(
    (r: Rect) => {
      setRect(clamp(r));
    },
    [clamp],
  );

  const dims = useMemo(
    () => computeCss(canvasRef.current, rendered, rect, imgWidth, imgHeight),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canvasRef, rendered, rect, imgWidth, imgHeight, drag],
  );

  const handleConfirm = useCallback(() => {
    const final = clamp(rect);
    if (final.width <= 0 || final.height <= 0) {
      onCancel();
      return;
    }
    onConfirm({
      x: Math.round(final.x),
      y: Math.round(final.y),
      width: Math.round(final.width),
      height: Math.round(final.height),
    });
  }, [rect, clamp, onConfirm, onCancel]);

  const handleCancel = useCallback(() => {
    setCropRect(null);
    onCancel();
  }, [onCancel, setCropRect]);

  // --- Drag handlers ---------------------------------------------------------

  const beginMove = (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = clientToImage(canvas, rendered, imgWidth, imgHeight, e.clientX, e.clientY);
    setDrag({ kind: "move", startRect: rect, startPoint: point });
  };

  const beginResize = (handle: HandleId) => (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = clientToImage(canvas, rendered, imgWidth, imgHeight, e.clientX, e.clientY);
    setDrag({ kind: "resize", handle, startRect: rect, startPoint: point });
  };

  const beginDraw = (e: ReactMouseEvent) => {
    if (e.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const point = clientToImage(canvas, rendered, imgWidth, imgHeight, e.clientX, e.clientY);
    setDrag({ kind: "draw", startPoint: point });
    setRectClamped({ x: point.x, y: point.y, width: 0, height: 0 });
  };

  useEffect(() => {
    if (drag.kind === "none") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onMove = (e: MouseEvent) => {
      const point = clientToImage(canvas, rendered, imgWidth, imgHeight, e.clientX, e.clientY);
      const current = dragRef.current;
      if (current.kind === "move") {
        const dx = point.x - current.startPoint.x;
        const dy = point.y - current.startPoint.y;
        let next: Rect = {
          x: current.startRect.x + dx,
          y: current.startRect.y + dy,
          width: current.startRect.width,
          height: current.startRect.height,
        };
        // Clampear sin reducir tamaño: solo recolocar dentro de la imagen.
        if (next.x < 0) next = { ...next, x: 0 };
        if (next.y < 0) next = { ...next, y: 0 };
        if (next.x + next.width > imgWidth) next = { ...next, x: imgWidth - next.width };
        if (next.y + next.height > imgHeight) next = { ...next, y: imgHeight - next.height };
        setRect(next);
      } else if (current.kind === "resize") {
        let next = resizeFromHandle(current.startRect, current.startPoint, point, current.handle);
        const r = RATIO_VALUE[ratio];
        if (r) next = applyRatio(next, r, current.handle);
        setRectClamped(next);
      } else if (current.kind === "draw") {
        const x = Math.min(current.startPoint.x, point.x);
        const y = Math.min(current.startPoint.y, point.y);
        let next: Rect = {
          x,
          y,
          width: Math.abs(point.x - current.startPoint.x),
          height: Math.abs(point.y - current.startPoint.y),
        };
        const r = RATIO_VALUE[ratio];
        if (r) next = applyRatio(next, r, "se");
        setRectClamped(next);
      }
    };

    const onUp = () => {
      setDrag({ kind: "none" });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [drag.kind, canvasRef, rendered, imgWidth, imgHeight, ratio, setRectClamped]);

  // Cuando cambia el ratio, ajustar el rect existente para respetar la prop.
  useEffect(() => {
    const r = RATIO_VALUE[ratio];
    if (!r) return;
    setRect((curr) => {
      if (curr.width <= 0 || curr.height <= 0) return curr;
      return clamp(applyRatio(curr, r, "center"));
    });
  }, [ratio, clamp]);

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      handleCancel();
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleConfirm();
    }
  };

  // ---- Posicionamiento del overlay ------------------------------------------

  const imageCss = dims.imageCss;
  const rectCss = dims.rectCss;

  const overlayStyle: CSSProperties = {
    position: "absolute",
    left: imageCss.x,
    top: imageCss.y,
    width: imageCss.width,
    height: imageCss.height,
    outline: "none",
  };

  // Rect interno (coords relativas a `overlayStyle`).
  const innerRect = {
    left: rectCss.x - imageCss.x,
    top: rectCss.y - imageCss.y,
    width: rectCss.width,
    height: rectCss.height,
  };

  // Dimming: 4 paneles alrededor del rect.
  const dim = "absolute bg-black/40";
  const dimTop: CSSProperties = {
    left: 0,
    top: 0,
    width: "100%",
    height: Math.max(0, innerRect.top),
  };
  const dimBottom: CSSProperties = {
    left: 0,
    top: innerRect.top + innerRect.height,
    width: "100%",
    height: Math.max(0, imageCss.height - (innerRect.top + innerRect.height)),
  };
  const dimLeft: CSSProperties = {
    left: 0,
    top: innerRect.top,
    width: Math.max(0, innerRect.left),
    height: innerRect.height,
  };
  const dimRight: CSSProperties = {
    left: innerRect.left + innerRect.width,
    top: innerRect.top,
    width: Math.max(0, imageCss.width - (innerRect.left + innerRect.width)),
    height: innerRect.height,
  };

  const HANDLE_POS: Record<HandleId, { left: number; top: number }> = {
    nw: { left: innerRect.left, top: innerRect.top },
    n: { left: innerRect.left + innerRect.width / 2, top: innerRect.top },
    ne: { left: innerRect.left + innerRect.width, top: innerRect.top },
    e: { left: innerRect.left + innerRect.width, top: innerRect.top + innerRect.height / 2 },
    se: { left: innerRect.left + innerRect.width, top: innerRect.top + innerRect.height },
    s: { left: innerRect.left + innerRect.width / 2, top: innerRect.top + innerRect.height },
    sw: { left: innerRect.left, top: innerRect.top + innerRect.height },
    w: { left: innerRect.left, top: innerRect.top + innerRect.height / 2 },
  };

  return (
    <div
      ref={overlayRef}
      data-testid="crop-overlay"
      role="region"
      aria-label="Selección de recorte"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseDown={beginDraw}
      style={overlayStyle}
    >
      {/* Dimming exterior */}
      <div aria-hidden="true" className={dim} style={dimTop} data-testid="crop-dim-top" />
      <div aria-hidden="true" className={dim} style={dimBottom} data-testid="crop-dim-bottom" />
      <div aria-hidden="true" className={dim} style={dimLeft} data-testid="crop-dim-left" />
      <div aria-hidden="true" className={dim} style={dimRight} data-testid="crop-dim-right" />

      {/* Caja de selección */}
      <div
        data-testid="crop-rect"
        onMouseDown={beginMove}
        className="absolute border border-accent"
        style={{
          left: innerRect.left,
          top: innerRect.top,
          width: innerRect.width,
          height: innerRect.height,
          cursor: "move",
        }}
      >
        {/* Grid de tercios */}
        <div
          aria-hidden="true"
          data-testid="crop-thirds-v1"
          className="absolute top-0 bottom-0 border-l border-white/40"
          style={{ left: "33.333%" }}
        />
        <div
          aria-hidden="true"
          data-testid="crop-thirds-v2"
          className="absolute top-0 bottom-0 border-l border-white/40"
          style={{ left: "66.666%" }}
        />
        <div
          aria-hidden="true"
          data-testid="crop-thirds-h1"
          className="absolute left-0 right-0 border-t border-white/40"
          style={{ top: "33.333%" }}
        />
        <div
          aria-hidden="true"
          data-testid="crop-thirds-h2"
          className="absolute left-0 right-0 border-t border-white/40"
          style={{ top: "66.666%" }}
        />
      </div>

      {/* Handles */}
      {HANDLES.map((h) => {
        const pos = HANDLE_POS[h.id];
        return (
          <button
            key={h.id}
            type="button"
            aria-label={h.label}
            data-testid={`crop-handle-${h.id}`}
            data-handle={h.id}
            onMouseDown={beginResize(h.id)}
            className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-[1px] border border-accent bg-white shadow-sm"
            style={{ left: pos.left, top: pos.top, cursor: HANDLE_CURSOR[h.id] }}
          />
        );
      })}

      {/* Toolbar contextual */}
      <div
        data-testid="crop-toolbar"
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute left-1/2 top-2 -translate-x-1/2 flex items-center gap-1 rounded-control border border-border bg-surface/95 px-2 py-1 shadow-sm backdrop-blur"
      >
        <div role="group" aria-label="Proporción" className="flex items-center gap-0.5">
          {RATIO_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-label={`Proporción ${opt.label}`}
              aria-pressed={ratio === opt.id}
              data-testid={`crop-ratio-${opt.id}`}
              onClick={() => setRatio(opt.id)}
              className={`h-6 rounded-control px-2 text-[11.5px] font-medium ${
                ratio === opt.id
                  ? "bg-accent text-white"
                  : "text-text hover:bg-surface-alt"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div aria-hidden="true" className="mx-1 h-4 w-px bg-separator" />
        <button
          type="button"
          aria-label="Cancelar recorte"
          data-testid="crop-cancel"
          onClick={handleCancel}
          className="h-6 rounded-control border border-border bg-surface px-2.5 text-[11.5px] font-medium text-text hover:bg-surface-alt"
        >
          Cancelar
        </button>
        <button
          type="button"
          aria-label="Aplicar recorte"
          data-testid="crop-apply"
          onClick={handleConfirm}
          className="h-6 rounded-control border border-transparent bg-accent px-2.5 text-[11.5px] font-medium text-white hover:brightness-95"
        >
          Aplicar
        </button>
      </div>
    </div>
  );
}
