import { describe, expect, it } from "vitest";

import type { RenderedRect } from "../lib/preview";
import {
  canvasToImage,
  clampRectToImage,
  normalizeRect,
  toCanvasCoords,
} from "../lib/selection";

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

describe("toCanvasCoords", () => {
  it("escala por ratio canvas/clientWidth y resta el offset del rect", () => {
    const canvas = makeCanvas(200, 100);
    const rect = makeRect(10, 20, 100, 50);

    const point = toCanvasCoords(canvas, 60, 40, rect);

    expect(point).toEqual({ x: 100, y: 40 });
  });

  it("devuelve {0,0} si el DOMRect tiene tamaño cero (canvas oculto)", () => {
    const canvas = makeCanvas(200, 100);
    const rect = makeRect(0, 0, 0, 0);

    expect(toCanvasCoords(canvas, 30, 30, rect)).toEqual({ x: 0, y: 0 });
  });
});

describe("canvasToImage", () => {
  const rendered: RenderedRect = { x: 50, y: 50, width: 100, height: 100 };

  it("traduce el centro del rendered al centro de la imagen", () => {
    expect(canvasToImage({ x: 100, y: 100 }, rendered, 200, 200)).toEqual({
      x: 100,
      y: 100,
    });
  });

  it("traduce el origen del rendered a (0,0) en imagen", () => {
    expect(canvasToImage({ x: 50, y: 50 }, rendered, 200, 200)).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("traduce la esquina inferior-derecha a (imgW, imgH)", () => {
    expect(canvasToImage({ x: 150, y: 150 }, rendered, 200, 200)).toEqual({
      x: 200,
      y: 200,
    });
  });

  it("devuelve {0,0} si el rendered es vacío", () => {
    expect(
      canvasToImage({ x: 10, y: 10 }, { x: 0, y: 0, width: 0, height: 0 }, 100, 100),
    ).toEqual({ x: 0, y: 0 });
  });
});

describe("normalizeRect", () => {
  it("arrastre invertido produce rect con dimensiones positivas", () => {
    expect(normalizeRect({ x: 50, y: 50 }, { x: 10, y: 30 })).toEqual({
      x: 10,
      y: 30,
      width: 40,
      height: 20,
    });
  });

  it("arrastre directo conserva el origen y dimensiones", () => {
    expect(normalizeRect({ x: 10, y: 20 }, { x: 50, y: 80 })).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 60,
    });
  });
});

describe("clampRectToImage", () => {
  it("no modifica un rect dentro de los bounds", () => {
    expect(clampRectToImage({ x: 10, y: 10, width: 50, height: 50 }, 100, 100)).toEqual({
      x: 10,
      y: 10,
      width: 50,
      height: 50,
    });
  });

  it("recorta el rect que excede los bounds derechos/inferiores", () => {
    expect(clampRectToImage({ x: 80, y: 80, width: 50, height: 50 }, 100, 100)).toEqual({
      x: 80,
      y: 80,
      width: 20,
      height: 20,
    });
  });

  it("rect completamente fuera produce width=0, height=0", () => {
    const out = clampRectToImage({ x: 200, y: 200, width: 10, height: 10 }, 100, 100);
    expect(out.width).toBe(0);
    expect(out.height).toBe(0);
  });

  it("origen negativo se recorta a cero conservando el área válida", () => {
    expect(clampRectToImage({ x: -10, y: -10, width: 30, height: 30 }, 100, 100)).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 20,
    });
  });
});
