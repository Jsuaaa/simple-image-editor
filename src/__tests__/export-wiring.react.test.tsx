// @vitest-environment jsdom
//
// Tests de aceptación del wiring del botón "Exportar" en la UI React.
// Sustituye a `export-wiring.acceptance.test.ts`, que probaba el handler
// vanilla de `src/main.ts`. Se centra en el flujo principal:
//   1. Cargar una imagen (mock de `loadImage`) vía el botón "Abrir".
//   2. Abrir el ExportDialog vía el botón "Exportar".
//   3. Confirmar PNG → `save()` recibe extensión `.png` y `exportImage()`
//      se invoca con `format="png"`.
//   4. Confirmar JPG con calidad 80 → `save()` con extensión `.jpg` y
//      `exportImage()` con `format="jpg"` y `quality=80`.
//
// Se mockea `@tauri-apps/plugin-dialog` (open/save) y `src/lib/api`
// (loadImage + exportImage). `decodePngToImageData` se mockea porque
// jsdom no decodifica PNG real.

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import App from "../App";
import { exportImage as exportImageApi, loadImage } from "../lib/api";

const FAKE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

async function loadImageThroughOpenButton(user: ReturnType<typeof userEvent.setup>) {
  const { open } = await import("@tauri-apps/plugin-dialog");
  (open as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
    "/tmp/input.png",
  );
  (loadImage as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    width: 200,
    height: 100,
    format: "png" as const,
    data: FAKE_PNG,
  });

  const toolbar = screen.getByRole("toolbar", { name: "Acciones" });
  await act(async () => {
    await user.click(within(toolbar).getByRole("button", { name: "Abrir" }));
  });

  // Esperar a que el editor reconozca la imagen y habilite el botón Exportar.
  await waitFor(() => {
    expect(
      within(toolbar).getByRole("button", { name: "Exportar" }),
    ).not.toBeDisabled();
  });
}

function getToolbarExport() {
  const toolbar = screen.getByRole("toolbar", { name: "Acciones" });
  return within(toolbar).getByRole("button", { name: "Exportar" });
}

describe("Export wiring (React)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("Exportar abre el ExportDialog tras tener una imagen cargada", async () => {
    const user = userEvent.setup();
    render(<App />);
    await loadImageThroughOpenButton(user);

    await act(async () => {
      await user.click(getToolbarExport());
    });

    expect(
      await screen.findByRole("dialog", { name: "Exportar imagen" }),
    ).toBeInTheDocument();
  });

  it("confirma PNG → save() recibe defaultPath .png y exportImage() recibe format='png' sin quality", async () => {
    const user = userEvent.setup();
    render(<App />);
    await loadImageThroughOpenButton(user);

    const { save } = await import("@tauri-apps/plugin-dialog");
    (save as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      "/tmp/out.png",
    );
    (exportImageApi as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      path: "/tmp/out.png",
      bytesWritten: 42,
    });

    await act(async () => {
      await user.click(getToolbarExport());
    });

    // PNG es el formato por defecto; basta con confirmar.
    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Aceptar" }));
    });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: expect.stringMatching(/\.png$/),
        filters: [{ name: "PNG", extensions: ["png"] }],
      }),
    );

    await waitFor(() => {
      expect(exportImageApi).toHaveBeenCalledTimes(1);
    });
    const args = (exportImageApi as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0];
    // Firma: (data, format, quality, path, force?)
    expect(args[0]).toBe(FAKE_PNG);
    expect(args[1]).toBe("png");
    expect(args[2]).toBeUndefined();
    expect(args[3]).toBe("/tmp/out.png");
  });

  it("confirma JPG con quality=80 → save() con extensión .jpg y exportImage(data, 'jpg', 80, path)", async () => {
    const user = userEvent.setup();
    render(<App />);
    await loadImageThroughOpenButton(user);

    const { save } = await import("@tauri-apps/plugin-dialog");
    (save as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      "/tmp/out.jpg",
    );
    (exportImageApi as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      path: "/tmp/out.jpg",
      bytesWritten: 99,
    });

    await act(async () => {
      await user.click(getToolbarExport());
    });

    // Cambiar formato a JPG.
    const jpgRadio = await screen.findByRole("radio", { name: "JPG" });
    await act(async () => {
      await user.click(jpgRadio);
    });

    // Ajustar quality a 80 mediante fireEvent sobre el slider (userEvent
    // no maneja bien <input type="range">).
    const quality = (await screen.findByLabelText("Calidad")) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(quality, { target: { value: "80" } });
    });

    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Aceptar" }));
    });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: expect.stringMatching(/\.jpg$/),
        filters: [{ name: "JPG", extensions: ["jpg"] }],
      }),
    );

    await waitFor(() => {
      expect(exportImageApi).toHaveBeenCalledTimes(1);
    });
    const args = (exportImageApi as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0];
    expect(args[0]).toBe(FAKE_PNG);
    expect(args[1]).toBe("jpg");
    expect(args[2]).toBe(80);
    expect(args[3]).toBe("/tmp/out.jpg");
  });

  it("cancelar el save dialog no invoca exportImage", async () => {
    const user = userEvent.setup();
    render(<App />);
    await loadImageThroughOpenButton(user);

    const { save } = await import("@tauri-apps/plugin-dialog");
    (save as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);

    await act(async () => {
      await user.click(getToolbarExport());
    });

    await act(async () => {
      await user.click(screen.getByRole("button", { name: "Aceptar" }));
    });

    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(exportImageApi).not.toHaveBeenCalled();
  });
});
