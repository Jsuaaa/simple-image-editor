import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";

// Evita usar createImageBitmap/OffscreenCanvas en jsdom: el contexto delega
// el decode a este mock, suficiente para ejercitar el Inspector.
vi.mock("../../lib/decode", () => ({
  decodePngToImageData: vi.fn(async () => new ImageData(1, 1)),
}));

import { EditorProvider, useEditor } from "../../state/EditorContext";
import type { Rect } from "../../lib/selection";
import type { SupportedImageFormat } from "../../lib/types";
import type { ToolId } from "./types";
import { Inspector } from "./Inspector";

interface SeedConfig {
  loads?: { bytes: Uint8Array; format: SupportedImageFormat; width: number; height: number; label?: string }[];
  jumpTo?: number;
  activeTool?: ToolId | null;
  cropRect?: Rect | null;
}

function Seeder({ config }: { config: SeedConfig }) {
  const editor = useEditor();
  useEffect(() => {
    (async () => {
      for (const load of config.loads ?? []) {
        await editor.loadFromBytes(
          load.bytes,
          load.format,
          load.width,
          load.height,
          load.label,
        );
      }
      if (typeof config.jumpTo === "number") {
        editor.history.jumpTo(config.jumpTo);
      }
      if (config.activeTool !== undefined) {
        editor.setActiveTool(config.activeTool);
      }
      if (config.cropRect !== undefined) {
        editor.setCropRect(config.cropRect);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

async function renderInspector(config: SeedConfig = {}) {
  await act(async () => {
    render(
      <EditorProvider>
        <Seeder config={config} />
        <Inspector />
      </EditorProvider>,
    );
  });
}

function renderInspectorPlain() {
  return render(
    <EditorProvider>
      <Inspector />
    </EditorProvider>,
  );
}

describe("Inspector", () => {
  it("renderiza las secciones Image, History (Crop oculta por defecto)", () => {
    renderInspectorPlain();
    expect(screen.getByRole("region", { name: "Image" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "History" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Crop" })).not.toBeInTheDocument();
  });

  it("la sección Image contiene los placeholders Width/Height/Format/Color Space/Resolution", () => {
    renderInspectorPlain();
    expect(screen.getByText("Width")).toBeInTheDocument();
    expect(screen.getByText("Height")).toBeInTheDocument();
    expect(screen.getByText("Format")).toBeInTheDocument();
    expect(screen.getByText("Color Space")).toBeInTheDocument();
    expect(screen.getByText("Resolution")).toBeInTheDocument();
  });

  it("expone un aria-label `Inspector` en el contenedor", () => {
    renderInspectorPlain();
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeInTheDocument();
  });

  it("muestra 'Sin operaciones todavía' cuando el historial está vacío", () => {
    renderInspectorPlain();
    expect(screen.getByText(/sin operaciones todavía/i)).toBeInTheDocument();
  });

  it("formato JPEG cuando currentImage.format === 'jpg'", async () => {
    await renderInspector({
      loads: [{ bytes: new Uint8Array([1]), format: "jpg", width: 100, height: 80 }],
    });
    expect(screen.getByText("JPEG")).toBeInTheDocument();
    expect(screen.getByText("72")).toBeInTheDocument();
    expect(screen.getByText("ppi")).toBeInTheDocument();
  });

  it("formato WebP cuando currentImage.format === 'webp'", async () => {
    await renderInspector({
      loads: [{ bytes: new Uint8Array([1]), format: "webp", width: 50, height: 50 }],
    });
    expect(screen.getByText("WebP")).toBeInTheDocument();
  });

  it("la sección History muestra todas las entradas con la activa estilada", async () => {
    await renderInspector({
      loads: [
        { bytes: new Uint8Array([1]), format: "png", width: 10, height: 10, label: "Abrir imagen" },
        {
          bytes: new Uint8Array([2]),
          format: "png",
          width: 20,
          height: 20,
          label: "Redimensionar 20×20",
        },
      ],
    });
    const item0 = screen.getByTestId("history-item-0");
    const item1 = screen.getByTestId("history-item-1");
    expect(item0).toHaveAttribute("aria-label", "Estado 1: Abrir imagen");
    expect(item1).toHaveAttribute("aria-label", "Estado 2: Redimensionar 20×20");
    expect(item1).toHaveAttribute("aria-current", "step");
    expect(item1.className).toMatch(/bg-accent-soft/);
    expect(item0).not.toHaveAttribute("aria-current");
  });

  it("click en una entrada del historial llama jumpTo y actualiza el cursor", async () => {
    const user = userEvent.setup();
    await renderInspector({
      loads: [
        { bytes: new Uint8Array([1]), format: "png", width: 10, height: 10, label: "Abrir imagen" },
        {
          bytes: new Uint8Array([2]),
          format: "png",
          width: 20,
          height: 20,
          label: "Redimensionar 20×20",
        },
      ],
    });
    await user.click(screen.getByTestId("history-item-0"));
    const item0 = screen.getByTestId("history-item-0");
    expect(item0).toHaveAttribute("aria-current", "step");
    // El siguiente queda en futuro: estilo muted/opacity.
    const item1 = screen.getByTestId("history-item-1");
    expect(item1.className).toMatch(/opacity-50/);
  });

  it("la sección Crop se oculta si activeTool !== 'crop'", async () => {
    await renderInspector({
      loads: [{ bytes: new Uint8Array([1]), format: "png", width: 10, height: 10 }],
      activeTool: "resize",
    });
    expect(screen.queryByRole("region", { name: "Crop" })).not.toBeInTheDocument();
  });

  it("la sección Crop se muestra con X/Y/Width/Height si activeTool === 'crop' y cropRect está seteado", async () => {
    await renderInspector({
      loads: [{ bytes: new Uint8Array([1]), format: "png", width: 100, height: 100 }],
      activeTool: "crop",
      cropRect: { x: 5, y: 7, width: 30, height: 40 },
    });
    expect(screen.getByRole("region", { name: "Crop" })).toBeInTheDocument();
    expect(screen.getByText("X")).toBeInTheDocument();
    expect(screen.getByText("Y")).toBeInTheDocument();
    // Inspeccionamos los valores en la sección Crop.
    const cropRegion = screen.getByRole("region", { name: "Crop" });
    expect(cropRegion).toHaveTextContent("5");
    expect(cropRegion).toHaveTextContent("7");
    expect(cropRegion).toHaveTextContent("30");
    expect(cropRegion).toHaveTextContent("40");
  });
});
