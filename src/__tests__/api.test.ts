// Tests del contrato de `src/lib/api.ts`. Tauri 2.x serializa `Vec<u8>`
// como `Array<number>` JSON: los wrappers deben normalizar ese array a
// `Uint8Array` para que el resto del frontend (Blob, createImageBitmap)
// pueda tratarlo como bytes binarios. Cubre también el caso idempotente
// en el que `invoke()` ya devolviera un `Uint8Array`.

import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import {
  applyShapeMask,
  cropImage,
  loadImage,
  removeBackground,
  resizeImage,
} from "../lib/api";

const PNG_BYTES = [137, 80, 78, 71, 13, 10, 26, 10];

beforeEach(() => {
  invokeMock.mockReset();
});

describe("loadImage", () => {
  it("normaliza `data: number[]` a Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce({
      width: 2,
      height: 3,
      format: "png",
      data: [1, 2, 3, 4],
    });

    const result = await loadImage("/tmp/foo.png");

    expect(invokeMock).toHaveBeenCalledWith("load_image", { path: "/tmp/foo.png" });
    expect(result.width).toBe(2);
    expect(result.height).toBe(3);
    expect(result.format).toBe("png");
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual([1, 2, 3, 4]);
  });

  it("es idempotente cuando `data` ya es Uint8Array", async () => {
    const source = new Uint8Array(PNG_BYTES);
    invokeMock.mockResolvedValueOnce({
      width: 1,
      height: 1,
      format: "jpg",
      data: source,
    });

    const result = await loadImage("/tmp/foo.jpg");

    expect(result.format).toBe("jpg");
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual(PNG_BYTES);
  });
});

describe("resizeImage", () => {
  it("normaliza `data: number[]` a Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce({
      width: 100,
      height: 50,
      format: "png",
      data: [9, 8, 7],
    });

    const result = await resizeImage(new Uint8Array([1, 2, 3]), 100, 50, true);

    expect(invokeMock).toHaveBeenCalledWith("resize_image", {
      data: expect.any(Uint8Array),
      width: 100,
      height: 50,
      keepAspect: true,
    });
    expect(result.width).toBe(100);
    expect(result.height).toBe(50);
    expect(result.format).toBe("png");
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual([9, 8, 7]);
  });

  it("es idempotente cuando `data` ya es Uint8Array", async () => {
    const source = new Uint8Array(PNG_BYTES);
    invokeMock.mockResolvedValueOnce({
      width: 10,
      height: 20,
      format: "png",
      data: source,
    });

    const result = await resizeImage(new Uint8Array([0]), 10, 20, false);

    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual(PNG_BYTES);
  });
});

describe("cropImage", () => {
  it("normaliza `data: number[]` a Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce({
      width: 30,
      height: 40,
      format: "png",
      data: [11, 22, 33],
    });

    const result = await cropImage(new Uint8Array([0]), 5, 6, 30, 40);

    expect(invokeMock).toHaveBeenCalledWith("crop_image", {
      data: expect.any(Uint8Array),
      x: 5,
      y: 6,
      width: 30,
      height: 40,
    });
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual([11, 22, 33]);
  });

  it("es idempotente cuando `data` ya es Uint8Array", async () => {
    const source = new Uint8Array(PNG_BYTES);
    invokeMock.mockResolvedValueOnce({
      width: 1,
      height: 1,
      format: "png",
      data: source,
    });

    const result = await cropImage(new Uint8Array([0]), 0, 0, 1, 1);
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual(PNG_BYTES);
  });
});

describe("removeBackground", () => {
  it("normaliza `data: number[]` a Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce({
      width: 8,
      height: 8,
      format: "png",
      data: [0, 1, 2, 3, 4],
    });

    const result = await removeBackground(new Uint8Array([42]));

    expect(invokeMock).toHaveBeenCalledWith("remove_background", {
      data: expect.any(Uint8Array),
    });
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual([0, 1, 2, 3, 4]);
  });

  it("es idempotente cuando `data` ya es Uint8Array", async () => {
    const source = new Uint8Array(PNG_BYTES);
    invokeMock.mockResolvedValueOnce({
      width: 4,
      height: 4,
      format: "png",
      data: source,
    });

    const result = await removeBackground(new Uint8Array([0]));
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual(PNG_BYTES);
  });
});

describe("applyShapeMask", () => {
  it("normaliza `data: number[]` a Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce({
      width: 50,
      height: 50,
      format: "png",
      data: [255, 128, 64],
    });

    const result = await applyShapeMask(new Uint8Array([0]), "circle", {
      cx: 25,
      cy: 25,
      radius: 20,
    });

    expect(invokeMock).toHaveBeenCalledWith("apply_shape_mask", {
      data: expect.any(Uint8Array),
      shape: "circle",
      params: { cx: 25, cy: 25, radius: 20 },
    });
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual([255, 128, 64]);
  });

  it("es idempotente cuando `data` ya es Uint8Array", async () => {
    const source = new Uint8Array(PNG_BYTES);
    invokeMock.mockResolvedValueOnce({
      width: 5,
      height: 5,
      format: "png",
      data: source,
    });

    const result = await applyShapeMask(new Uint8Array([0]), "ellipse", {});
    expect(result.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.data)).toEqual(PNG_BYTES);
  });
});
