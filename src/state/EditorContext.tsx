import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { loadImage } from "../lib/api";
import { decodePngToImageData } from "../lib/decode";
import { HistoryStack } from "../lib/history";
import type { Rect } from "../lib/selection";
import type { SupportedImageFormat } from "../lib/types";
import type { ToolId } from "../components/editor/types";

export interface EditorImage {
  width: number;
  height: number;
  format: SupportedImageFormat;
  data: Uint8Array;
  imageData: ImageData | null;
}

export interface EditorHistory {
  labels: string[];
  cursor: number;
  canUndo: boolean;
  canRedo: boolean;
  jumpTo: (index: number) => void;
}

interface EditorContextValue {
  currentImage: EditorImage | null;
  activeTool: ToolId | null;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  historySize: number;
  history: EditorHistory;
  cropRect: Rect | null;
  loadFromBytes: (
    bytes: Uint8Array,
    format: SupportedImageFormat,
    width: number,
    height: number,
    label?: string,
  ) => Promise<void>;
  loadFromPath: (path: string, label?: string) => Promise<void>;
  setActiveTool: (tool: ToolId | null) => void;
  setZoom: (zoom: number) => void;
  setCropRect: (rect: Rect | null) => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
}

const EditorContext = createContext<EditorContextValue | null>(null);

interface EditorProviderProps {
  children: ReactNode;
}

function defaultLabelForFormat(format: SupportedImageFormat): string {
  if (format === "png") return "Cargar PNG";
  if (format === "jpg") return "Cargar JPEG";
  return "Cargar WebP";
}

export function EditorProvider({ children }: EditorProviderProps) {
  const historyRef = useRef<HistoryStack<EditorImage>>(new HistoryStack<EditorImage>(20));
  const [currentImage, setCurrentImage] = useState<EditorImage | null>(null);
  const [activeTool, setActiveToolState] = useState<ToolId | null>(null);
  const [zoom, setZoomState] = useState<number>(1);
  const [historyLabels, setHistoryLabels] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  // Espejo síncrono del cursor para que `loadFromBytes` lo lea sin esperar
  // a un re-render entre llamadas consecutivas (jsdom + chains async).
  const historyCursorRef = useRef<number>(-1);
  const [cropRect, setCropRectState] = useState<Rect | null>(null);
  // `version` fuerza recomputar canUndo/canRedo/historySize después de
  // mutar el HistoryStack (que es mutable y no señaliza cambios a React).
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const loadFromBytes = useCallback(
    async (
      bytes: Uint8Array,
      format: SupportedImageFormat,
      width: number,
      height: number,
      label?: string,
    ) => {
      let imageData: ImageData | null = null;
      if (format === "png") {
        try {
          imageData = await decodePngToImageData(bytes);
        } catch {
          imageData = null;
        }
      }
      const next: EditorImage = { width, height, format, data: bytes, imageData };
      const prevCursor = historyCursorRef.current;
      historyRef.current.push(next);
      const stackSize = historyRef.current.size();
      setCurrentImage(next);
      const resolvedLabel = label ?? defaultLabelForFormat(format);
      setHistoryLabels((prev) => {
        // Si estábamos a mitad de un undo, una nueva carga corta el "futuro".
        const truncated = prev.slice(0, prevCursor + 1);
        const appended = [...truncated, resolvedLabel];
        // El HistoryStack descarta la más vieja cuando supera el límite (20).
        // Mantenemos sincronía: si el stack hizo shift, también descartamos.
        if (appended.length > stackSize) {
          return appended.slice(appended.length - stackSize);
        }
        return appended;
      });
      const newCursor = stackSize - 1;
      historyCursorRef.current = newCursor;
      setHistoryCursor(newCursor);
      bump();
    },
    [bump],
  );

  const loadFromPath = useCallback(
    async (path: string, label?: string) => {
      const loaded = await loadImage(path);
      await loadFromBytes(loaded.data, loaded.format, loaded.width, loaded.height, label);
    },
    [loadFromBytes],
  );

  const setActiveTool = useCallback((tool: ToolId | null) => {
    setActiveToolState(tool);
  }, []);

  const setZoom = useCallback((z: number) => {
    setZoomState(z);
  }, []);

  const setCropRect = useCallback((rect: Rect | null) => {
    setCropRectState(rect);
  }, []);

  const undo = useCallback(() => {
    const prev = historyRef.current.undo();
    setCurrentImage(prev);
    const nextCursor = Math.max(-1, historyCursorRef.current - 1);
    historyCursorRef.current = nextCursor;
    setHistoryCursor(nextCursor);
    bump();
  }, [bump]);

  const redo = useCallback(() => {
    const next = historyRef.current.redo();
    if (next) {
      setCurrentImage(next);
      const nextCursor = historyCursorRef.current + 1;
      historyCursorRef.current = nextCursor;
      setHistoryCursor(nextCursor);
      bump();
    }
  }, [bump]);

  const clear = useCallback(() => {
    historyRef.current.clear();
    setCurrentImage(null);
    setHistoryLabels([]);
    historyCursorRef.current = -1;
    setHistoryCursor(-1);
    bump();
  }, [bump]);

  const jumpToHistory = useCallback(
    (index: number) => {
      const size = historyRef.current.size();
      if (index < 0 || index >= size) return;
      let cursor = historyCursorRef.current;
      let lastImage: EditorImage | null = historyRef.current.current();
      while (cursor > index) {
        const prev = historyRef.current.undo();
        cursor -= 1;
        lastImage = prev;
      }
      while (cursor < index) {
        const nxt = historyRef.current.redo();
        if (nxt === null) break;
        cursor += 1;
        lastImage = nxt;
      }
      setCurrentImage(lastImage);
      historyCursorRef.current = cursor;
      setHistoryCursor(cursor);
      bump();
    },
    [bump],
  );

  const value = useMemo<EditorContextValue>(() => {
    const stack = historyRef.current;
    const canUndo = stack.canUndo();
    const canRedo = stack.canRedo();
    return {
      currentImage,
      activeTool,
      zoom,
      canUndo,
      canRedo,
      historySize: stack.size(),
      history: {
        labels: historyLabels,
        cursor: historyCursor,
        canUndo,
        canRedo,
        jumpTo: jumpToHistory,
      },
      cropRect,
      loadFromBytes,
      loadFromPath,
      setActiveTool,
      setZoom,
      setCropRect,
      undo,
      redo,
      clear,
    };
  }, [
    currentImage,
    activeTool,
    zoom,
    historyLabels,
    historyCursor,
    cropRect,
    jumpToHistory,
    loadFromBytes,
    loadFromPath,
    setActiveTool,
    setZoom,
    setCropRect,
    undo,
    redo,
    clear,
  ]);

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) {
    throw new Error("useEditor debe usarse dentro de <EditorProvider>");
  }
  return ctx;
}
