import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";

import { decodePngToImageData } from "../../lib/decode";
import { renderPreview, type RenderedRect } from "../../lib/preview";
import type { Rect } from "../../lib/selection";
import type { SupportedImageFormat } from "../../lib/types";
import { useEditor } from "../../state/EditorContext";
import { useToolActions } from "../../state/ToolActions";
import { CropOverlay } from "./CropOverlay";
import { EmptyState } from "./EmptyState";

const CHECKER_BG: React.CSSProperties = {
  backgroundColor: "var(--canvas-grid-1)",
  backgroundImage: `
    linear-gradient(45deg, var(--canvas-grid-2) 25%, transparent 25%),
    linear-gradient(-45deg, var(--canvas-grid-2) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--canvas-grid-2) 75%),
    linear-gradient(-45deg, transparent 75%, var(--canvas-grid-2) 75%)
  `,
  backgroundSize: "18px 18px",
  backgroundPosition: "0 0, 0 9px, 9px -9px, -9px 0px",
};

function extensionToFormat(name: string): SupportedImageFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".webp")) return "webp";
  return "png";
}

async function bytesAndDimensionsFromFile(
  file: File,
): Promise<{ bytes: Uint8Array; width: number; height: number; format: SupportedImageFormat }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = extensionToFormat(file.name);
  let width = 0;
  let height = 0;
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      bitmap.close();
    } catch {
      // Fallback silencioso: si el WebView no logra decodificar, exponemos
      // dimensiones 0 y dejamos que el flujo posterior reaccione.
    }
  }
  return { bytes, width, height, format };
}

interface CanvasProps {
  onOpen?: () => void;
}

export function Canvas({ onOpen }: CanvasProps) {
  const { currentImage, activeTool, loadFromBytes, loadFromPath, setActiveTool } = useEditor();
  const actions = useToolActions();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [lastRect, setLastRect] = useState<RenderedRect | null>(null);

  // Sincroniza el buffer del canvas con el tamaño real del contenedor y
  // redibuja la imagen actual. Idempotente para tolerar StrictMode.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const sync = () => {
      const width = Math.max(1, Math.floor(container.clientWidth));
      const height = Math.max(1, Math.floor(container.clientHeight));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (currentImage?.imageData) {
        const rect = renderPreview(canvas, currentImage.imageData);
        setLastRect(rect);
      } else {
        const ctx = canvas.getContext("2d");
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
        setLastRect(null);
      }
    };

    sync();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", sync);
      return () => window.removeEventListener("resize", sync);
    }
    const observer = new ResizeObserver(() => sync());
    observer.observe(container);
    return () => observer.disconnect();
  }, [currentImage]);

  // Si el currentImage no trae ImageData (formato JPG/WebP en este paso),
  // lo decodificamos perezosamente para que renderPreview tenga píxeles.
  useEffect(() => {
    if (!currentImage || currentImage.imageData) return;
    let cancelled = false;
    (async () => {
      try {
        const decoded = await decodePngToImageData(currentImage.data);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (canvas) {
          const rect = renderPreview(canvas, decoded);
          setLastRect(rect);
        }
      } catch {
        // Sin decode disponible (jsdom o formato no PNG): se queda en blanco.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentImage]);

  // Tauri 2.x emite onDragDropEvent con rutas locales del SO. Importamos
  // perezosamente para no fallar en entornos web (jsdom, vite dev sin Tauri).
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      try {
        const mod = (await import("@tauri-apps/api/window")) as {
          getCurrentWindow: () => {
            onDragDropEvent: (
              cb: (event: { payload: { type: string; paths?: string[] } }) => void,
            ) => Promise<() => void>;
          };
        };
        const win = mod.getCurrentWindow();
        const off = await win.onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === "drop" && payload.paths && payload.paths.length > 0) {
            void loadFromPath(payload.paths[0]);
          }
        });
        if (cancelled) {
          off();
        } else {
          unlisten = off;
        }
      } catch {
        // Entorno sin Tauri: silencioso, el drop HTML5 cubre el caso.
      }
    })();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [loadFromPath]);

  const isTauriRuntime =
    typeof window !== "undefined" &&
    Boolean((window as unknown as { __TAURI__?: unknown }).__TAURI__);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    if (isTauriRuntime) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const info = await bytesAndDimensionsFromFile(file);
    await loadFromBytes(info.bytes, info.format, info.width, info.height);
  };

  const handleCropConfirm = useCallback(
    async (rectImg: Rect) => {
      await actions.applyCrop(rectImg);
      setActiveTool(null);
    },
    [actions, setActiveTool],
  );

  const handleCropCancel = useCallback(() => {
    setActiveTool(null);
  }, [setActiveTool]);

  const showCropOverlay =
    activeTool === "crop" &&
    currentImage !== null &&
    lastRect !== null &&
    lastRect.width > 0 &&
    lastRect.height > 0 &&
    currentImage.width > 0 &&
    currentImage.height > 0;

  return (
    <div
      ref={containerRef}
      data-testid="editor-canvas"
      data-drag-active={dragActive ? "true" : "false"}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex flex-1 items-center justify-center overflow-hidden ${
        dragActive ? "ring-2 ring-accent ring-inset" : ""
      }`}
      style={CHECKER_BG}
    >
      {currentImage ? (
        <>
          <canvas
            ref={canvasRef}
            data-testid="editor-canvas-element"
            className="absolute inset-0 h-full w-full"
          />
          {showCropOverlay ? (
            <CropOverlay
              canvasRef={canvasRef}
              rendered={lastRect!}
              imgWidth={currentImage.width}
              imgHeight={currentImage.height}
              onConfirm={handleCropConfirm}
              onCancel={handleCropCancel}
            />
          ) : null}
        </>
      ) : (
        <EmptyState onOpen={onOpen} dragActive={dragActive} />
      )}
    </div>
  );
}
