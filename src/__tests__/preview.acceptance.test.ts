import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderPreview } from "../lib/preview";

interface CtxRecorder {
  clearRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  putImageData: ReturnType<typeof vi.fn>;
}

type GetContextFn = HTMLCanvasElement["getContext"];

let originalGetContext: GetContextFn;
let recorder: CtxRecorder;
let getContextSpy: ReturnType<typeof vi.fn>;

function installRecorder(): CtxRecorder {
  const ctx: CtxRecorder = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
  };
  getContextSpy = vi.fn(() => ctx as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.getContext =
    getContextSpy as unknown as GetContextFn;
  return ctx;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  recorder = installRecorder();
});

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

describe("renderPreview — criterios de aceptación independientes", () => {
  it("preserva aspect ratio reduciendo 400x100 dentro de un canvas 200x200", () => {
    const canvas = makeCanvas(200, 200);
    const data = new ImageData(400, 100);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 0, y: 75, width: 200, height: 50 });
    expect(recorder.drawImage).toHaveBeenCalledTimes(1);
    const drawArgs = recorder.drawImage.mock.calls[0];
    expect(drawArgs.slice(1)).toEqual([0, 75, 200, 50]);
  });

  it("no amplía una imagen 10x10 dentro de un canvas 1000x1000", () => {
    const canvas = makeCanvas(1000, 1000);
    const data = new ImageData(10, 10);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 495, y: 495, width: 10, height: 10 });
    expect(recorder.drawImage).toHaveBeenCalledTimes(1);
    const drawArgs = recorder.drawImage.mock.calls[0];
    expect(drawArgs.slice(1)).toEqual([495, 495, 10, 10]);
  });

  it(
    "pinta un ImageData 1x1 rojo centrado en un canvas 50x50 conservando la referencia original",
    () => {
      const canvas = makeCanvas(50, 50);
      const pixel = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1);

      const rect = renderPreview(canvas, pixel);

      expect(rect).toEqual({ x: 25, y: 25, width: 1, height: 1 });
      expect(recorder.putImageData).toHaveBeenCalledTimes(1);
      expect(recorder.putImageData.mock.calls[0][0]).toBe(pixel);
    },
  );

  it("pinta un ImageData 2x2 ajedrez centrado en un canvas 100x100", () => {
    const canvas = makeCanvas(100, 100);
    const checker = new ImageData(
      new Uint8ClampedArray([
        255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255,
      ]),
      2,
      2,
    );

    const rect = renderPreview(canvas, checker);

    expect(rect).toEqual({ x: 49, y: 49, width: 2, height: 2 });
    expect(recorder.drawImage).toHaveBeenCalledTimes(1);
    const drawArgs = recorder.drawImage.mock.calls[0];
    expect(drawArgs.slice(1)).toEqual([49, 49, 2, 2]);
  });

  it("no pinta ni invoca operaciones de dibujo cuando el canvas tiene width=0", () => {
    const canvas = makeCanvas(0, 200);
    const data = new ImageData(10, 10);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(recorder.drawImage).not.toHaveBeenCalled();
    expect(recorder.putImageData).not.toHaveBeenCalled();
  });

  it("no pinta ni invoca operaciones de dibujo cuando el canvas tiene height=0", () => {
    const canvas = makeCanvas(200, 0);
    const data = new ImageData(10, 10);

    const rect = renderPreview(canvas, data);

    expect(rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(recorder.drawImage).not.toHaveBeenCalled();
    expect(recorder.putImageData).not.toHaveBeenCalled();
  });

  it("invoca clearRect ANTES de drawImage (orden de operaciones)", () => {
    const canvas = makeCanvas(80, 60);
    const data = new ImageData(20, 20);

    renderPreview(canvas, data);

    expect(recorder.clearRect).toHaveBeenCalledTimes(1);
    expect(recorder.drawImage).toHaveBeenCalledTimes(1);
    const clearOrder = recorder.clearRect.mock.invocationCallOrder[0];
    const drawOrder = recorder.drawImage.mock.invocationCallOrder[0];
    expect(clearOrder).toBeLessThan(drawOrder);
  });

  it(
    "preserva la referencia del ImageData en dos renders consecutivos sin corromper píxeles",
    () => {
      const canvas = makeCanvas(60, 60);
      const bytes = new Uint8ClampedArray([255, 0, 0, 255]);
      const snapshot = Array.from(bytes);
      const pixel = new ImageData(bytes, 1, 1);

      renderPreview(canvas, pixel);
      renderPreview(canvas, pixel);

      expect(recorder.putImageData).toHaveBeenCalledTimes(2);
      expect(recorder.putImageData.mock.calls[0][0]).toBe(pixel);
      expect(recorder.putImageData.mock.calls[1][0]).toBe(pixel);
      expect(Array.from(pixel.data)).toEqual(snapshot);
    },
  );
});
