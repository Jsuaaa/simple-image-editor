import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useRef, type RefObject } from "react";

import { CropOverlay, type CropOverlayProps } from "./CropOverlay";
import type { Rect } from "../../lib/selection";
import { EditorProvider } from "../../state/EditorContext";

function renderWithEditor(ui: React.ReactElement) {
  return render(<EditorProvider>{ui}</EditorProvider>);
}

// jsdom no calcula layout: forzamos un getBoundingClientRect estable para que
// las conversiones cliente→imagen del overlay sean predecibles.
const FIXED_CANVAS_BOX = { x: 0, y: 0, top: 0, left: 0, right: 200, bottom: 200, width: 200, height: 200 };

beforeEach(() => {
  HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({
    ...FIXED_CANVAS_BOX,
    toJSON: () => ({}),
  })) as unknown as HTMLCanvasElement["prototype"]["getBoundingClientRect"];
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface HarnessProps {
  imgWidth?: number;
  imgHeight?: number;
  onConfirm?: CropOverlayProps["onConfirm"];
  onCancel?: CropOverlayProps["onCancel"];
  refOut?: (ref: RefObject<HTMLCanvasElement | null>) => void;
}

function Harness({
  imgWidth = 100,
  imgHeight = 100,
  onConfirm = () => {},
  onCancel = () => {},
  refOut,
}: HarnessProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (refOut) refOut(canvasRef);
  }, [refOut]);
  // El canvas debe existir antes de que el overlay se monte para que
  // `canvasRef.current` resuelva. Renderizamos un canvas con resolución
  // 200x200 (coincide con el getBoundingClientRect mockeado).
  return (
    <div style={{ position: "relative", width: 200, height: 200 }}>
      <canvas
        ref={(el) => {
          canvasRef.current = el;
          if (el) {
            el.width = 200;
            el.height = 200;
          }
        }}
      />
      <CropOverlay
        canvasRef={canvasRef}
        rendered={{ x: 0, y: 0, width: 200, height: 200 }}
        imgWidth={imgWidth}
        imgHeight={imgHeight}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </div>
  );
}

describe("CropOverlay", () => {
  it("sin interacción, el rect inicial cubre toda la imagen", () => {
    const onConfirm = vi.fn();
    renderWithEditor(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByTestId("crop-apply"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith({ x: 0, y: 0, width: 100, height: 100 });
  });

  it("renderiza 8 handles, 4 paneles de dimming y 4 líneas de tercios", () => {
    renderWithEditor(<Harness />);
    const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
    for (const id of handles) {
      expect(screen.getByTestId(`crop-handle-${id}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId("crop-dim-top")).toBeInTheDocument();
    expect(screen.getByTestId("crop-dim-bottom")).toBeInTheDocument();
    expect(screen.getByTestId("crop-dim-left")).toBeInTheDocument();
    expect(screen.getByTestId("crop-dim-right")).toBeInTheDocument();
    expect(screen.getByTestId("crop-thirds-v1")).toBeInTheDocument();
    expect(screen.getByTestId("crop-thirds-v2")).toBeInTheDocument();
    expect(screen.getByTestId("crop-thirds-h1")).toBeInTheDocument();
    expect(screen.getByTestId("crop-thirds-h2")).toBeInTheDocument();
  });

  it("click en Cancelar llama onCancel", () => {
    const onCancel = vi.fn();
    renderWithEditor(<Harness onCancel={onCancel} />);
    fireEvent.click(screen.getByTestId("crop-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Esc llama onCancel y Enter llama onConfirm", () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    renderWithEditor(<Harness onCancel={onCancel} onConfirm={onConfirm} />);
    const overlay = screen.getByTestId("crop-overlay");
    fireEvent.keyDown(overlay, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(overlay, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("drag del handle SE redimensiona el rect (en coords de imagen)", () => {
    const onConfirm = vi.fn<(r: Rect) => void>();
    renderWithEditor(<Harness onConfirm={onConfirm} />);
    const handle = screen.getByTestId("crop-handle-se");
    // Empezamos en la esquina inferior derecha (canvas px 200,200 = image px 100,100)
    fireEvent.mouseDown(handle, { clientX: 200, clientY: 200 });
    // Movemos hacia adentro: 100 canvas px → 50 image px
    fireEvent.mouseMove(window, { clientX: 100, clientY: 100 });
    fireEvent.mouseUp(window);
    fireEvent.click(screen.getByTestId("crop-apply"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const r = onConfirm.mock.calls[0][0];
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
    expect(r.width).toBe(50);
    expect(r.height).toBe(50);
  });

  it("ratio 1:1 fuerza dimensiones cuadradas tras un resize", () => {
    const onConfirm = vi.fn<(r: Rect) => void>();
    renderWithEditor(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByTestId("crop-ratio-1:1"));
    // El initial es 100x100 (ya cuadrado), forzamos un resize asimétrico
    // para confirmar que el ratio lo reconstruye.
    const handle = screen.getByTestId("crop-handle-se");
    fireEvent.mouseDown(handle, { clientX: 200, clientY: 200 });
    // 60×120 → con 1:1 anchor=se debería resolverse manteniendo el lado
    // mayor (120 image px ≈ 60 image px en cada eje).
    fireEvent.mouseMove(window, { clientX: 80, clientY: 40 });
    fireEvent.mouseUp(window);
    fireEvent.click(screen.getByTestId("crop-apply"));
    const r = onConfirm.mock.calls[0][0];
    expect(r.width).toBe(r.height);
  });

  it("el botón de ratio activo lleva aria-pressed=true", () => {
    renderWithEditor(<Harness />);
    expect(screen.getByTestId("crop-ratio-free")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("crop-ratio-4:3"));
    expect(screen.getByTestId("crop-ratio-4:3")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("crop-ratio-free")).toHaveAttribute("aria-pressed", "false");
  });

  it("el region tiene aria-label correcto", () => {
    renderWithEditor(<Harness />);
    expect(screen.getByRole("region", { name: "Selección de recorte" })).toBeInTheDocument();
  });
});
