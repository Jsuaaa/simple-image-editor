import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/preview", () => ({
  renderPreview: vi.fn(() => ({ x: 0, y: 0, width: 200, height: 200 })),
  computeFitRect: vi.fn(() => ({ x: 0, y: 0, width: 200, height: 200 })),
}));

vi.mock("../../lib/decode", () => ({
  decodePngToImageData: vi.fn(async () => new ImageData(1, 1)),
}));

vi.mock("../../lib/api", () => ({
  loadImage: vi.fn(),
  resizeImage: vi.fn(),
  cropImage: vi.fn(),
  removeBackground: vi.fn(),
  applyShapeMask: vi.fn(),
  exportImage: vi.fn(),
}));

// `@tauri-apps/api/window` no existe en el bundle de tests sin Tauri; el
// import dinámico de `Canvas.tsx` queda capturado para que tire silencioso.
vi.mock("@tauri-apps/api/window", () => {
  throw new Error("no tauri in jsdom");
});

import { DialogsProvider } from "../../state/DialogsContext";
import { EditorProvider, useEditor } from "../../state/EditorContext";
import { Canvas } from "./Canvas";

function Harness({ onMount }: { onMount?: (api: ReturnType<typeof useEditor>) => void }) {
  const editor = useEditor();
  if (onMount) onMount(editor);
  return <Canvas onOpen={() => {}} />;
}

function renderCanvas(onMount?: (api: ReturnType<typeof useEditor>) => void) {
  return render(
    <EditorProvider>
      <DialogsProvider>
        <Harness onMount={onMount} />
      </DialogsProvider>
    </EditorProvider>,
  );
}

describe("Canvas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("sin imagen renderiza el EmptyState y NO el <canvas>", () => {
    renderCanvas();
    expect(screen.getByRole("region", { name: "Estado vacío" })).toBeInTheDocument();
    expect(screen.queryByTestId("editor-canvas-element")).not.toBeInTheDocument();
  });

  it("con imagen renderiza el <canvas> y NO el EmptyState", async () => {
    let api: ReturnType<typeof useEditor> | null = null;
    renderCanvas((a) => {
      api = a;
    });
    await act(async () => {
      await api!.loadFromBytes(new Uint8Array([1]), "png", 4, 4);
    });
    expect(screen.queryByRole("region", { name: "Estado vacío" })).not.toBeInTheDocument();
    expect(screen.getByTestId("editor-canvas-element")).toBeInTheDocument();
  });

  it("dragOver activa el estado de drag (border accent)", () => {
    renderCanvas();
    const dropZone = screen.getByTestId("editor-canvas");
    fireEvent.dragOver(dropZone);
    expect(dropZone).toHaveAttribute("data-drag-active", "true");
  });

  it("con activeTool='crop' e imagen cargada, aparece CropOverlay", async () => {
    let api: ReturnType<typeof useEditor> | null = null;
    renderCanvas((a) => {
      api = a;
    });
    await act(async () => {
      await api!.loadFromBytes(new Uint8Array([1]), "png", 50, 50);
    });
    expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();
    await act(async () => {
      api!.setActiveTool("crop");
    });
    expect(screen.getByTestId("crop-overlay")).toBeInTheDocument();
  });

  it("sin imagen, CropOverlay no aparece aunque activeTool='crop'", async () => {
    let api: ReturnType<typeof useEditor> | null = null;
    renderCanvas((a) => {
      api = a;
    });
    await act(async () => {
      api!.setActiveTool("crop");
    });
    expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();
  });

  it("con imagen pero sin activeTool='crop', CropOverlay no aparece", async () => {
    let api: ReturnType<typeof useEditor> | null = null;
    renderCanvas((a) => {
      api = a;
    });
    await act(async () => {
      await api!.loadFromBytes(new Uint8Array([1]), "png", 50, 50);
    });
    expect(screen.queryByTestId("crop-overlay")).not.toBeInTheDocument();
  });

  it("drop con un File pinta el canvas (currentImage queda set)", async () => {
    let lastApi: ReturnType<typeof useEditor> | null = null;
    renderCanvas((a) => {
      lastApi = a;
    });

    const bytes = new Uint8Array([1, 2, 3, 4]);
    const file = new File([bytes], "test.png", { type: "image/png" });
    // jsdom 25.x no implementa `File.prototype.arrayBuffer`; lo parcheamos
    // sólo en esta instancia para que `handleDrop` lo pueda consumir.
    Object.defineProperty(file, "arrayBuffer", {
      value: () => Promise.resolve(bytes.buffer),
    });
    const dataTransfer = {
      files: [file],
      items: [],
      types: ["Files"],
    } as unknown as DataTransfer;

    const dropZone = screen.getByTestId("editor-canvas");
    await act(async () => {
      fireEvent.drop(dropZone, { dataTransfer });
      // Esperar a que las promesas internas (arrayBuffer + decodificación)
      // se resuelvan.
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(lastApi!.currentImage).not.toBeNull();
    expect(lastApi!.currentImage?.format).toBe("png");
    expect(screen.getByTestId("editor-canvas-element")).toBeInTheDocument();
  });
});
