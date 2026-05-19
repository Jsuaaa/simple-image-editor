import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderPreview } from "../lib/preview";

interface CtxMock {
  clearRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  putImageData: ReturnType<typeof vi.fn>;
}

type GetContextSpy = ReturnType<typeof vi.fn>;

let ctxMock: CtxMock;
let getContextSpy: GetContextSpy;

beforeEach(() => {
  ctxMock = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
  };
  getContextSpy = vi.fn(() => ctxMock as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.getContext =
    getContextSpy as unknown as HTMLCanvasElement["getContext"];
});

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

describe("renderPreview", () => {
  it("pinta un 1x1 rojo centrado en un canvas 100x100 sin upscale", () => {
    const canvas = makeCanvas(100, 100);
    const pixel = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1);

    const rect = renderPreview(canvas, pixel);

    expect(rect).toEqual({ x: 50, y: 50, width: 1, height: 1 });
    expect(ctxMock.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(ctxMock.putImageData).toHaveBeenCalledTimes(1);
    expect(ctxMock.putImageData.mock.calls[0]?.[0]).toBe(pixel);
    expect(ctxMock.drawImage).toHaveBeenCalledTimes(1);
    expect(ctxMock.drawImage.mock.calls[0]?.slice(1)).toEqual([50, 50, 1, 1]);
  });

  it("pinta un 2x2 ajedrez centrado en un canvas 100x100 sin upscale", () => {
    const canvas = makeCanvas(100, 100);
    const checker = new ImageData(
      new Uint8ClampedArray([
        255, 255, 255, 255, 0, 0, 0, 255,
        0, 0, 0, 255, 255, 255, 255, 255,
      ]),
      2,
      2,
    );

    const rect = renderPreview(canvas, checker);

    expect(rect).toEqual({ x: 49, y: 49, width: 2, height: 2 });
    expect(ctxMock.putImageData.mock.calls[0]?.[0]).toBe(checker);
    expect(ctxMock.drawImage.mock.calls[0]?.slice(1)).toEqual([49, 49, 2, 2]);
  });

  it("reduce una imagen 200x100 a 100x50 en un canvas 100x100 (scale=0.5)", () => {
    const canvas = makeCanvas(100, 100);
    const big = new ImageData(200, 100);

    const rect = renderPreview(canvas, big);

    expect(rect).toEqual({ x: 0, y: 25, width: 100, height: 50 });
    expect(ctxMock.drawImage.mock.calls[0]?.slice(1)).toEqual([0, 25, 100, 50]);
  });

  it("centra una imagen 50x50 en un canvas 100x100 sin escalar (no upscale)", () => {
    const canvas = makeCanvas(100, 100);
    const data = new ImageData(50, 50);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 25, y: 25, width: 50, height: 50 });
    expect(ctxMock.drawImage.mock.calls[0]?.slice(1)).toEqual([25, 25, 50, 50]);
  });

  it("no pinta nada cuando el canvas es 0x0 y devuelve un rect vacío", () => {
    const canvas = makeCanvas(0, 0);
    const data = new ImageData(10, 10);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(getContextSpy).not.toHaveBeenCalled();
    expect(ctxMock.clearRect).not.toHaveBeenCalled();
    expect(ctxMock.drawImage).not.toHaveBeenCalled();
    expect(ctxMock.putImageData).not.toHaveBeenCalled();
  });

  it("limpia el canvas (clearRect) antes de pintar (drawImage)", () => {
    const canvas = makeCanvas(80, 60);
    const data = new ImageData(20, 20);

    renderPreview(canvas, data);

    expect(ctxMock.clearRect).toHaveBeenCalledWith(0, 0, 80, 60);
    const clearOrder = ctxMock.clearRect.mock.invocationCallOrder[0];
    const drawOrder = ctxMock.drawImage.mock.invocationCallOrder[0];
    expect(clearOrder).toBeDefined();
    expect(drawOrder).toBeDefined();
    expect(clearOrder).toBeLessThan(drawOrder);
  });
});
