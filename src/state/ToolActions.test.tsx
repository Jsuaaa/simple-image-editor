import { act, render } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResizeDialogResult, ShapeChoice, ExportResult } from "../lib/types";

vi.mock("../lib/decode", () => ({
  decodePngToImageData: vi.fn(async () => new ImageData(1, 1)),
}));

vi.mock("../lib/api", () => ({
  loadImage: vi.fn(),
  resizeImage: vi.fn(),
  cropImage: vi.fn(),
  removeBackground: vi.fn(),
  applyShapeMask: vi.fn(),
  exportImage: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
  save: vi.fn(),
}));

import {
  applyShapeMask,
  cropImage,
  exportImage as exportImageApi,
  removeBackground as removeBackgroundApi,
  resizeImage,
} from "../lib/api";
import { DialogsProvider, useDialogs } from "./DialogsContext";
import { EditorProvider, useEditor } from "./EditorContext";
import { useToolActions, type ToolActions } from "./ToolActions";

const samplePng = new Uint8Array([1, 2, 3, 4]);

interface HarnessRef {
  actions: ToolActions;
  editor: ReturnType<typeof useEditor>;
  dialogs: ReturnType<typeof useDialogs>;
}

function Harness({ onRender }: { onRender: (ref: HarnessRef) => void }) {
  const editor = useEditor();
  const dialogs = useDialogs();
  const actions = useToolActions();
  // Notificamos en cada render: el test debe leer la referencia más reciente
  // a través del getter, ya que React re-genera estos objetos al cambiar el
  // estado.
  onRender({ editor, dialogs, actions });
  return null;
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <EditorProvider>
      <DialogsProvider>{children}</DialogsProvider>
    </EditorProvider>
  );
}

interface HarnessHandle {
  get current(): HarnessRef;
}

function renderHarness(): HarnessHandle {
  const slot: { value: HarnessRef | null } = { value: null };
  render(
    <Wrapper>
      <Harness onRender={(r) => (slot.value = r)} />
    </Wrapper>,
  );
  return {
    get current() {
      if (!slot.value) throw new Error("Harness no inicializado");
      return slot.value;
    },
  };
}

async function seedImage(handle: HarnessHandle) {
  await act(async () => {
    await handle.current.editor.loadFromBytes(samplePng, "png", 100, 50);
  });
}

describe("useToolActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("resize", () => {
    it("no llama a la API si no hay imagen cargada", async () => {
      const handle = renderHarness();
      await act(async () => {
        await handle.current.actions.resize();
      });
      expect(resizeImage).not.toHaveBeenCalled();
    });

    it("tras confirmar el diálogo, llama a resizeImage y loadFromBytes", async () => {
      const handle = renderHarness();
      await seedImage(handle);

      const dialogResult: ResizeDialogResult = {
        width: 200,
        height: 100,
        keepAspect: true,
      };
      const openResizeSpy = vi
        .spyOn(handle.current.dialogs, "openResize")
        .mockResolvedValue(dialogResult);

      const out = {
        width: 200,
        height: 100,
        format: "png" as const,
        data: new Uint8Array([9, 9]),
      };
      (resizeImage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(out);

      await act(async () => {
        await handle.current.actions.resize();
      });

      expect(openResizeSpy).toHaveBeenCalledWith({ width: 100, height: 50 });
      expect(resizeImage).toHaveBeenCalledWith(samplePng, 200, 100, true);
      expect(handle.current.editor.currentImage?.width).toBe(200);
      expect(handle.current.editor.currentImage?.height).toBe(100);
      expect(handle.current.editor.canUndo).toBe(true);
    });

    it("cancelar el diálogo no invoca la API", async () => {
      const handle = renderHarness();
      await seedImage(handle);
      vi.spyOn(handle.current.dialogs, "openResize").mockResolvedValue(null);

      await act(async () => {
        await handle.current.actions.resize();
      });
      expect(resizeImage).not.toHaveBeenCalled();
    });
  });

  describe("removeBackground", () => {
    it("envuelve la llamada con withSpinner y refresca la imagen", async () => {
      const handle = renderHarness();
      await seedImage(handle);

      const out = {
        width: 100,
        height: 50,
        format: "png" as const,
        data: new Uint8Array([7, 7, 7]),
      };
      (removeBackgroundApi as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(out);
      const spinnerSpy = vi.spyOn(handle.current.dialogs, "withSpinner");

      await act(async () => {
        await handle.current.actions.removeBackground();
      });

      expect(removeBackgroundApi).toHaveBeenCalledWith(samplePng);
      expect(spinnerSpy).toHaveBeenCalledTimes(1);
      expect(spinnerSpy.mock.calls[0][0]).toMatch(/fondo/i);
      expect(handle.current.editor.currentImage?.data).toBe(out.data);
    });

    it("no llama a la API si no hay imagen", async () => {
      const handle = renderHarness();
      await act(async () => {
        await handle.current.actions.removeBackground();
      });
      expect(removeBackgroundApi).not.toHaveBeenCalled();
    });
  });

  describe("applyShape", () => {
    it("cancel del diálogo no llama a la API", async () => {
      const handle = renderHarness();
      await seedImage(handle);
      vi.spyOn(handle.current.dialogs, "openShape").mockResolvedValue(null);

      await act(async () => {
        await handle.current.actions.applyShape();
      });
      expect(applyShapeMask).not.toHaveBeenCalled();
    });

    it("confirmar el diálogo aplica la máscara y refresca", async () => {
      const handle = renderHarness();
      await seedImage(handle);

      const choice: ShapeChoice = { shape: "circle", params: { radius: 25 } };
      vi.spyOn(handle.current.dialogs, "openShape").mockResolvedValue(choice);

      const out = {
        width: 100,
        height: 50,
        format: "png" as const,
        data: new Uint8Array([5]),
      };
      (applyShapeMask as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(out);

      await act(async () => {
        await handle.current.actions.applyShape();
      });

      expect(applyShapeMask).toHaveBeenCalledWith(samplePng, "circle", { radius: 25 });
      expect(handle.current.editor.currentImage?.data).toBe(out.data);
    });
  });

  describe("applyCrop", () => {
    it("no llama a la API si no hay imagen", async () => {
      const handle = renderHarness();
      await act(async () => {
        await handle.current.actions.applyCrop({ x: 0, y: 0, width: 10, height: 10 });
      });
      expect(cropImage).not.toHaveBeenCalled();
    });

    it("no llama a la API si el rect es de área nula", async () => {
      const handle = renderHarness();
      await seedImage(handle);
      await act(async () => {
        await handle.current.actions.applyCrop({ x: 0, y: 0, width: 0, height: 10 });
      });
      expect(cropImage).not.toHaveBeenCalled();
    });

    it("llama a cropImage con los args y refresca via loadFromBytes", async () => {
      const handle = renderHarness();
      await seedImage(handle);
      const out = {
        width: 10,
        height: 10,
        format: "png" as const,
        data: new Uint8Array([4, 4, 4]),
      };
      (cropImage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(out);

      await act(async () => {
        await handle.current.actions.applyCrop({ x: 0, y: 0, width: 10, height: 10 });
      });

      expect(cropImage).toHaveBeenCalledWith(samplePng, 0, 0, 10, 10);
      expect(handle.current.editor.currentImage?.data).toBe(out.data);
      expect(handle.current.editor.currentImage?.width).toBe(10);
    });
  });

  describe("exportImage", () => {
    it("cancel del export dialog no abre el save dialog", async () => {
      const handle = renderHarness();
      await seedImage(handle);
      vi.spyOn(handle.current.dialogs, "openExport").mockResolvedValue(null);
      const { save } = await import("@tauri-apps/plugin-dialog");

      await act(async () => {
        await handle.current.actions.exportImage();
      });
      expect(save).not.toHaveBeenCalled();
      expect(exportImageApi).not.toHaveBeenCalled();
    });

    it("cancel del save dialog no llama a exportImage", async () => {
      const handle = renderHarness();
      await seedImage(handle);

      const exportResult: ExportResult = { format: "png" };
      vi.spyOn(handle.current.dialogs, "openExport").mockResolvedValue(exportResult);

      const { save } = await import("@tauri-apps/plugin-dialog");
      (save as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      await act(async () => {
        await handle.current.actions.exportImage();
      });
      expect(save).toHaveBeenCalledTimes(1);
      expect(exportImageApi).not.toHaveBeenCalled();
    });

    it("confirma y llama a exportImage con el path elegido", async () => {
      const handle = renderHarness();
      await seedImage(handle);

      const exportResult: ExportResult = { format: "jpeg", quality: 80 };
      vi.spyOn(handle.current.dialogs, "openExport").mockResolvedValue(exportResult);

      const { save } = await import("@tauri-apps/plugin-dialog");
      (save as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("/tmp/out.jpg");
      (exportImageApi as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
        path: "/tmp/out.jpg",
        bytesWritten: 1024,
      });

      await act(async () => {
        await handle.current.actions.exportImage();
      });

      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          defaultPath: expect.stringMatching(/\.jpg$/),
          filters: [{ name: "JPEG", extensions: ["jpg"] }],
        }),
      );
      expect(exportImageApi).toHaveBeenCalledWith(samplePng, "jpeg", 80, "/tmp/out.jpg");
    });
  });
});
