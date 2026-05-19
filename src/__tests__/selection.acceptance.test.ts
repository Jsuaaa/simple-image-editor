import { describe, expect, it } from "vitest";

import type { RenderedRect } from "../lib/preview";
import {
  canvasToImage,
  clampRectToImage,
  normalizeRect,
  toCanvasCoords,
} from "../lib/selection";

// ---------------------------------------------------------------------------
// Helpers — fixtures puras (sin spies, sin globals).
// ---------------------------------------------------------------------------

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

// ---------------------------------------------------------------------------
// 1, 2. toCanvasCoords — escalado por ratio canvas-backing/clientWidth.
// ---------------------------------------------------------------------------

describe("toCanvasCoords (acceptance)", () => {
  it("canvas 400x200 con rect 200x100 → factor 2 en cada eje", () => {
    const canvas = makeCanvas(400, 200);
    const rect = makeRect(10, 20, 200, 100);

    // clientX=110 cae a x = (110 - 10) * (400/200) = 200
    // clientY=70  cae a y = (70 - 20) * (200/100) = 100
    expect(toCanvasCoords(canvas, 110, 70, rect)).toEqual({ x: 200, y: 100 });
  });

  it("canvas 400x200 con rect 100x50 → factor 4 (display dense pixel ratio)", () => {
    const canvas = makeCanvas(400, 200);
    const rect = makeRect(0, 0, 100, 50);

    // Cualquier (cx,cy) sufre escalado x4.
    expect(toCanvasCoords(canvas, 25, 12.5, rect)).toEqual({ x: 100, y: 50 });
    expect(toCanvasCoords(canvas, 50, 25, rect)).toEqual({ x: 200, y: 100 });
  });
});

// ---------------------------------------------------------------------------
// 3, 4. canvasToImage — mapea coords del canvas al espacio imagen original.
// ---------------------------------------------------------------------------

describe("canvasToImage (acceptance)", () => {
  const rendered: RenderedRect = { x: 50, y: 50, width: 100, height: 100 };

  it("centro del rendered cae en el centro de la imagen (imgW/imgH = 400)", () => {
    // (100,100) está en el centro del rendered (50..150), luego fx=fy=0.5
    // y la imagen es 400x400 → centro = (200, 200).
    expect(canvasToImage({ x: 100, y: 100 }, rendered, 400, 400)).toEqual({
      x: 200,
      y: 200,
    });
  });

  it("origen del rendered se traduce a (0,0) en imagen", () => {
    expect(canvasToImage({ x: 50, y: 50 }, rendered, 400, 400)).toEqual({
      x: 0,
      y: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// 5, 6, 7. normalizeRect — devuelve siempre width/height >= 0.
// ---------------------------------------------------------------------------

describe("normalizeRect (acceptance)", () => {
  it("drag invertido: start=(80,60), current=(20,30) → {x:20,y:30,w:60,h:30}", () => {
    expect(normalizeRect({ x: 80, y: 60 }, { x: 20, y: 30 })).toEqual({
      x: 20,
      y: 30,
      width: 60,
      height: 30,
    });
  });

  it("drag normal: start=(10,10), current=(50,40) → {x:10,y:10,w:40,h:30}", () => {
    expect(normalizeRect({ x: 10, y: 10 }, { x: 50, y: 40 })).toEqual({
      x: 10,
      y: 10,
      width: 40,
      height: 30,
    });
  });

  it("punto idéntico: start=current=(50,50) → rect 0x0", () => {
    expect(normalizeRect({ x: 50, y: 50 }, { x: 50, y: 50 })).toEqual({
      x: 50,
      y: 50,
      width: 0,
      height: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// 8, 9, 10, 11. clampRectToImage — recorta el rect a los bounds.
// La firma admite `number`, así que x/y negativos son inputs válidos.
// ---------------------------------------------------------------------------

describe("clampRectToImage (acceptance)", () => {
  it("rect totalmente dentro: {x:10,y:10,w:50,h:50} con 200x200 → sin cambios", () => {
    expect(clampRectToImage({ x: 10, y: 10, width: 50, height: 50 }, 200, 200)).toEqual({
      x: 10,
      y: 10,
      width: 50,
      height: 50,
    });
  });

  it("rect parcialmente fuera (derecha+abajo): {x:150,y:150,w:100,h:100} con 200x200 → {x:150,y:150,w:50,h:50}", () => {
    expect(clampRectToImage({ x: 150, y: 150, width: 100, height: 100 }, 200, 200)).toEqual({
      x: 150,
      y: 150,
      width: 50,
      height: 50,
    });
  });

  it("rect con x/y negativos: {x:-10,y:-10,w:50,h:50} con 200x200 → {x:0,y:0,w:40,h:40}", () => {
    // La firma usa `number`, así que negativos son válidos como input.
    expect(clampRectToImage({ x: -10, y: -10, width: 50, height: 50 }, 200, 200)).toEqual({
      x: 0,
      y: 0,
      width: 40,
      height: 40,
    });
  });

  it("rect completamente fuera: {x:300,y:300,w:50,h:50} con 200x200 → width=0, height=0", () => {
    // El research solo exige que el rect sea vacío. La implementación actual
    // devuelve {x: imgW, y: imgH, w:0, h:0} (clamp del origen a 200 + width 0).
    // Aceptamos ambas convenciones — lo importante es width==0 && height==0.
    const out = clampRectToImage({ x: 300, y: 300, width: 50, height: 50 }, 200, 200);
    expect(out.width).toBe(0);
    expect(out.height).toBe(0);
    // Documentamos el origen real para que el reviewer vea la convención.
    expect([0, 200]).toContain(out.x);
    expect([0, 200]).toContain(out.y);
  });
});
