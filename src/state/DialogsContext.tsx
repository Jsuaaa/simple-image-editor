import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ExportDialog } from "../components/dialogs/ExportDialog";
import { ResizeDialog } from "../components/dialogs/ResizeDialog";
import { ShapeDialog } from "../components/dialogs/ShapeDialog";
import { Spinner } from "../components/dialogs/Spinner";
import type {
  ExportResult,
  ResizeDialogResult,
  ShapeChoice,
} from "../lib/types";

interface Dims {
  width: number;
  height: number;
}

interface ResizeState {
  open: boolean;
  current: Dims;
  resolve: ((result: ResizeDialogResult | null) => void) | null;
}

interface ShapeState {
  open: boolean;
  current: Dims;
  resolve: ((choice: ShapeChoice | null) => void) | null;
}

interface ExportState {
  open: boolean;
  resolve: ((result: ExportResult | null) => void) | null;
}

interface SpinnerState {
  visible: boolean;
  label?: string;
}

export interface DialogsContextValue {
  openResize: (current: Dims) => Promise<ResizeDialogResult | null>;
  openShape: (current: Dims) => Promise<ShapeChoice | null>;
  openExport: () => Promise<ExportResult | null>;
  withSpinner: <T>(label: string, fn: () => Promise<T>) => Promise<T>;
}

const DialogsContext = createContext<DialogsContextValue | null>(null);

const DEFAULT_DIMS: Dims = { width: 0, height: 0 };

interface DialogsProviderProps {
  children: ReactNode;
}

export function DialogsProvider({ children }: DialogsProviderProps) {
  const [resize, setResize] = useState<ResizeState>({
    open: false,
    current: DEFAULT_DIMS,
    resolve: null,
  });
  const [shape, setShape] = useState<ShapeState>({
    open: false,
    current: DEFAULT_DIMS,
    resolve: null,
  });
  const [exportState, setExportState] = useState<ExportState>({
    open: false,
    resolve: null,
  });
  const [spinner, setSpinner] = useState<SpinnerState>({ visible: false });
  // `busy` evita aperturas concurrentes de diálogos. Es un ref para que las
  // funciones expuestas mantengan identidad estable (no se reescriben al
  // cambiar el estado del provider).
  const busyRef = useRef<boolean>(false);

  const openResize = useCallback(
    (current: Dims): Promise<ResizeDialogResult | null> => {
      if (busyRef.current) {
        // eslint-disable-next-line no-console
        console.warn("[DialogsContext] dialog ya abierto; openResize devuelve null");
        return Promise.resolve(null);
      }
      busyRef.current = true;
      return new Promise<ResizeDialogResult | null>((resolve) => {
        setResize({ open: true, current, resolve });
      });
    },
    [],
  );

  const handleResizeConfirm = useCallback(
    (result: ResizeDialogResult) => {
      const r = resize.resolve;
      setResize({ open: false, current: DEFAULT_DIMS, resolve: null });
      busyRef.current = false;
      r?.(result);
    },
    [resize.resolve],
  );

  const handleResizeCancel = useCallback(() => {
    const r = resize.resolve;
    setResize({ open: false, current: DEFAULT_DIMS, resolve: null });
    busyRef.current = false;
    r?.(null);
  }, [resize.resolve]);

  const openShape = useCallback(
    (current: Dims): Promise<ShapeChoice | null> => {
      if (busyRef.current) {
        // eslint-disable-next-line no-console
        console.warn("[DialogsContext] dialog ya abierto; openShape devuelve null");
        return Promise.resolve(null);
      }
      busyRef.current = true;
      return new Promise<ShapeChoice | null>((resolve) => {
        setShape({ open: true, current, resolve });
      });
    },
    [],
  );

  const handleShapeConfirm = useCallback(
    (choice: ShapeChoice) => {
      const r = shape.resolve;
      setShape({ open: false, current: DEFAULT_DIMS, resolve: null });
      busyRef.current = false;
      r?.(choice);
    },
    [shape.resolve],
  );

  const handleShapeCancel = useCallback(() => {
    const r = shape.resolve;
    setShape({ open: false, current: DEFAULT_DIMS, resolve: null });
    busyRef.current = false;
    r?.(null);
  }, [shape.resolve]);

  const openExport = useCallback((): Promise<ExportResult | null> => {
    if (busyRef.current) {
      // eslint-disable-next-line no-console
      console.warn("[DialogsContext] dialog ya abierto; openExport devuelve null");
      return Promise.resolve(null);
    }
    busyRef.current = true;
    return new Promise<ExportResult | null>((resolve) => {
      setExportState({ open: true, resolve });
    });
  }, []);

  const handleExportConfirm = useCallback(
    (result: ExportResult) => {
      const r = exportState.resolve;
      setExportState({ open: false, resolve: null });
      busyRef.current = false;
      r?.(result);
    },
    [exportState.resolve],
  );

  const handleExportCancel = useCallback(() => {
    const r = exportState.resolve;
    setExportState({ open: false, resolve: null });
    busyRef.current = false;
    r?.(null);
  }, [exportState.resolve]);

  const withSpinner = useCallback(
    async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
      setSpinner({ visible: true, label });
      try {
        return await fn();
      } finally {
        setSpinner({ visible: false });
      }
    },
    [],
  );

  const value = useMemo<DialogsContextValue>(
    () => ({ openResize, openShape, openExport, withSpinner }),
    [openResize, openShape, openExport, withSpinner],
  );

  return (
    <DialogsContext.Provider value={value}>
      {children}
      <ResizeDialog
        open={resize.open}
        current={resize.current}
        onConfirm={handleResizeConfirm}
        onCancel={handleResizeCancel}
      />
      <ShapeDialog
        open={shape.open}
        current={shape.current}
        onConfirm={handleShapeConfirm}
        onCancel={handleShapeCancel}
      />
      <ExportDialog
        open={exportState.open}
        onConfirm={handleExportConfirm}
        onCancel={handleExportCancel}
      />
      <Spinner visible={spinner.visible} label={spinner.label} />
    </DialogsContext.Provider>
  );
}

export function useDialogs(): DialogsContextValue {
  const ctx = useContext(DialogsContext);
  if (!ctx) {
    throw new Error("useDialogs debe usarse dentro de <DialogsProvider>");
  }
  return ctx;
}
