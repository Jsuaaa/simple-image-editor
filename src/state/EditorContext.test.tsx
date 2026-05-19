import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `decodePngToImageData` depende de `createImageBitmap` / `OffscreenCanvas`,
// que no existen en jsdom. Mockear con un ImageData inerte permite cubrir el
// flujo en unit-tests sin levantar Tauri.
vi.mock("../lib/decode", () => ({
  decodePngToImageData: vi.fn(async (_bytes: Uint8Array) => {
    return new ImageData(1, 1);
  }),
}));

vi.mock("../lib/api", () => ({
  loadImage: vi.fn(),
}));

import { EditorProvider, useEditor } from "./EditorContext";
import { loadImage } from "../lib/api";

function wrapper({ children }: { children: React.ReactNode }) {
  return <EditorProvider>{children}</EditorProvider>;
}

const samplePng = new Uint8Array([1, 2, 3, 4]);

describe("EditorContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("inicializa con currentImage null y history vacío", () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    expect(result.current.currentImage).toBeNull();
    expect(result.current.historySize).toBe(0);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.activeTool).toBeNull();
    expect(result.current.zoom).toBe(1);
  });

  it("loadFromBytes setea currentImage y empuja al history", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
    });
    expect(result.current.currentImage).not.toBeNull();
    expect(result.current.currentImage?.width).toBe(10);
    expect(result.current.currentImage?.height).toBe(20);
    expect(result.current.currentImage?.format).toBe("png");
    expect(result.current.currentImage?.data).toBe(samplePng);
    expect(result.current.historySize).toBe(1);
  });

  it("undo tras una sola carga vuelve a null", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.currentImage).toBeNull();
  });

  it("undo tras dos cargas regresa a la primera imagen", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    const second = new Uint8Array([9, 9]);
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
    });
    await act(async () => {
      await result.current.loadFromBytes(second, "png", 30, 40);
    });
    expect(result.current.currentImage?.data).toBe(second);
    expect(result.current.historySize).toBe(2);
    expect(result.current.canUndo).toBe(true);

    act(() => {
      result.current.undo();
    });
    expect(result.current.currentImage?.data).toBe(samplePng);
    expect(result.current.canRedo).toBe(true);
  });

  it("redo restaura la imagen siguiente tras un undo", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    const second = new Uint8Array([7]);
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
      await result.current.loadFromBytes(second, "png", 30, 40);
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.currentImage?.data).toBe(samplePng);
    act(() => {
      result.current.redo();
    });
    expect(result.current.currentImage?.data).toBe(second);
  });

  it("clear vacía history y currentImage", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
    });
    act(() => {
      result.current.clear();
    });
    expect(result.current.currentImage).toBeNull();
    expect(result.current.historySize).toBe(0);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
  });

  it("setActiveTool y setZoom actualizan estado", () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    act(() => {
      result.current.setActiveTool("crop");
      result.current.setZoom(1.5);
    });
    expect(result.current.activeTool).toBe("crop");
    expect(result.current.zoom).toBe(1.5);
  });

  it("loadFromPath delega en lib/api.loadImage y luego en loadFromBytes", async () => {
    const fakeBytes = new Uint8Array([42]);
    (loadImage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      width: 100,
      height: 50,
      format: "png",
      data: fakeBytes,
    });
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromPath("/tmp/x.png");
    });
    expect(loadImage).toHaveBeenCalledWith("/tmp/x.png");
    expect(result.current.currentImage?.data).toBe(fakeBytes);
    expect(result.current.currentImage?.width).toBe(100);
  });

  it("loadFromBytes con label personalizado lo agrega al historial", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20, "Abrir imagen");
    });
    expect(result.current.history.labels).toEqual(["Abrir imagen"]);
    expect(result.current.history.cursor).toBe(0);
  });

  it("loadFromBytes sin label deriva uno desde el formato", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20);
    });
    expect(result.current.history.labels).toEqual(["Cargar PNG"]);
  });

  it("jumpTo coloca el cursor en el índice y restaura la imagen", async () => {
    const second = new Uint8Array([9, 9]);
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20, "Abrir imagen");
    });
    await act(async () => {
      await result.current.loadFromBytes(second, "png", 30, 40, "Redimensionar 30×40");
    });
    expect(result.current.history.labels).toEqual([
      "Abrir imagen",
      "Redimensionar 30×40",
    ]);
    expect(result.current.history.cursor).toBe(1);
    act(() => {
      result.current.history.jumpTo(0);
    });
    expect(result.current.history.cursor).toBe(0);
    expect(result.current.currentImage?.data).toBe(samplePng);
    expect(result.current.canRedo).toBe(true);
  });

  it("clear vacía también historyLabels y resetea el cursor", async () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    await act(async () => {
      await result.current.loadFromBytes(samplePng, "png", 10, 20, "Abrir imagen");
    });
    expect(result.current.history.labels).toHaveLength(1);
    act(() => {
      result.current.clear();
    });
    expect(result.current.history.labels).toEqual([]);
    expect(result.current.history.cursor).toBe(-1);
  });

  it("setCropRect actualiza cropRect en el contexto", () => {
    const { result } = renderHook(() => useEditor(), { wrapper });
    act(() => {
      result.current.setCropRect({ x: 1, y: 2, width: 3, height: 4 });
    });
    expect(result.current.cropRect).toEqual({ x: 1, y: 2, width: 3, height: 4 });
    act(() => {
      result.current.setCropRect(null);
    });
    expect(result.current.cropRect).toBeNull();
  });

  it("useEditor fuera del provider lanza", () => {
    const prev = console.error;
    console.error = () => {};
    try {
      expect(() => renderHook(() => useEditor())).toThrow(/EditorProvider/i);
    } finally {
      console.error = prev;
    }
  });
});
