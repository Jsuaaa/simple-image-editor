import { useCallback, useMemo } from "react";

import {
  applyShapeMask,
  cropImage,
  exportImage as exportImageApi,
  removeBackground as removeBackgroundApi,
  resizeImage,
} from "../lib/api";
import type { Rect } from "../lib/selection";
import type { SupportedImageFormat } from "../lib/types";
import { useDialogs } from "./DialogsContext";
import { useEditor } from "./EditorContext";

export interface ToolActions {
  openImage: () => Promise<void>;
  resize: () => Promise<void>;
  removeBackground: () => Promise<void>;
  applyShape: () => Promise<void>;
  applyCrop: (rectImage: Rect) => Promise<void>;
  exportImage: () => Promise<void>;
}

function inferFormatFromName(name: string): SupportedImageFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".webp")) return "webp";
  return "png";
}

async function readFileWithDimensions(file: File): Promise<{
  bytes: Uint8Array;
  width: number;
  height: number;
  format: SupportedImageFormat;
}> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = inferFormatFromName(file.name);
  let width = 0;
  let height = 0;
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } catch {
      // Sin decode disponible: dims quedan en 0; el inspector lo reflejará.
    }
  }
  return { bytes, width, height, format };
}

function pickFileViaInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.addEventListener("change", () => {
      const file = input.files?.[0] ?? null;
      resolve(file);
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

function reportError(message: string, err: unknown): void {
  // eslint-disable-next-line no-console
  console.error(`[ToolActions] ${message}`, err);
  // Toast pendiente: la sub-feature 9 (`react_polish_tests`) introducirá una
  // UI de notificaciones. Mientras tanto, `alert` evita fallos silenciosos.
  const detail = err instanceof Error ? err.message : String(err);
  try {
    // No queremos romper jsdom en tests: si alert no está, fallamos a console.
    if (typeof window !== "undefined" && typeof window.alert === "function") {
      window.alert(`${message}: ${detail}`);
    }
  } catch {
    // ignorado: alert no disponible (jsdom).
  }
}

export function useToolActions(): ToolActions {
  const editor = useEditor();
  const dialogs = useDialogs();

  const openImage = useCallback(async () => {
    try {
      try {
        const mod = (await import("@tauri-apps/plugin-dialog")) as {
          open: (opts: {
            multiple?: boolean;
            directory?: boolean;
            filters?: { name: string; extensions: string[] }[];
          }) => Promise<string | string[] | null>;
        };
        const selected = await mod.open({
          multiple: false,
          directory: false,
          filters: [{ name: "Imagen", extensions: ["png", "jpg", "jpeg", "webp"] }],
        });
        if (typeof selected === "string") {
          await editor.loadFromPath(selected, "Abrir imagen");
          return;
        }
        if (selected !== null) return;
      } catch {
        // Sin Tauri: caemos al input HTML5.
      }

      const file = await pickFileViaInput();
      if (!file) return;
      const info = await readFileWithDimensions(file);
      await editor.loadFromBytes(
        info.bytes,
        info.format,
        info.width,
        info.height,
        "Abrir imagen",
      );
    } catch (err) {
      reportError("No se pudo abrir la imagen", err);
    }
  }, [editor]);

  const resize = useCallback(async () => {
    const image = editor.currentImage;
    if (!image) return;
    const result = await dialogs.openResize({ width: image.width, height: image.height });
    if (!result) return;
    try {
      await dialogs.withSpinner("Redimensionando…", async () => {
        const out = await resizeImage(image.data, result.width, result.height, result.keepAspect);
        await editor.loadFromBytes(
          out.data,
          "png",
          out.width,
          out.height,
          `Redimensionar ${out.width}×${out.height}`,
        );
      });
    } catch (err) {
      reportError("No se pudo redimensionar la imagen", err);
    }
  }, [editor, dialogs]);

  const removeBackground = useCallback(async () => {
    const image = editor.currentImage;
    if (!image) return;
    try {
      await dialogs.withSpinner("Quitando fondo…", async () => {
        const out = await removeBackgroundApi(image.data);
        await editor.loadFromBytes(out.data, "png", out.width, out.height, "Quitar fondo");
      });
    } catch (err) {
      reportError("No se pudo quitar el fondo", err);
    }
  }, [editor, dialogs]);

  const applyCrop = useCallback(
    async (rectImage: Rect) => {
      const image = editor.currentImage;
      if (!image) return;
      if (rectImage.width <= 0 || rectImage.height <= 0) return;
      try {
        await dialogs.withSpinner("Recortando…", async () => {
          const out = await cropImage(
            image.data,
            Math.round(rectImage.x),
            Math.round(rectImage.y),
            Math.round(rectImage.width),
            Math.round(rectImage.height),
          );
          await editor.loadFromBytes(
            out.data,
            "png",
            out.width,
            out.height,
            `Recortar ${out.width}×${out.height}`,
          );
        });
      } catch (err) {
        reportError("No se pudo recortar la imagen", err);
      }
    },
    [editor, dialogs],
  );

  const applyShape = useCallback(async () => {
    const image = editor.currentImage;
    if (!image) return;
    const choice = await dialogs.openShape({ width: image.width, height: image.height });
    if (!choice) return;
    try {
      await dialogs.withSpinner("Aplicando forma…", async () => {
        const out = await applyShapeMask(image.data, choice.shape, choice.params);
        await editor.loadFromBytes(
          out.data,
          "png",
          out.width,
          out.height,
          `Aplicar ${choice.shape}`,
        );
      });
    } catch (err) {
      reportError("No se pudo aplicar la forma", err);
    }
  }, [editor, dialogs]);

  const exportImage = useCallback(async () => {
    const image = editor.currentImage;
    if (!image) return;
    const result = await dialogs.openExport();
    if (!result) return;

    let path: string | null = null;
    try {
      const mod = (await import("@tauri-apps/plugin-dialog")) as {
        save: (opts: {
          defaultPath?: string;
          filters?: { name: string; extensions: string[] }[];
        }) => Promise<string | null>;
      };
      const extension = result.format === "jpeg" ? "jpg" : result.format;
      path = await mod.save({
        defaultPath: `imagen.${extension}`,
        filters: [{ name: result.format.toUpperCase(), extensions: [extension] }],
      });
    } catch (err) {
      reportError("No se pudo abrir el diálogo de guardado", err);
      return;
    }

    if (!path) return;
    try {
      await dialogs.withSpinner("Exportando…", async () => {
        await exportImageApi(image.data, result.format, result.quality, path!);
      });
    } catch (err) {
      reportError("No se pudo exportar la imagen", err);
    }
  }, [editor, dialogs]);

  return useMemo(
    () => ({ openImage, resize, removeBackground, applyShape, applyCrop, exportImage }),
    [openImage, resize, removeBackground, applyShape, applyCrop, exportImage],
  );
}
