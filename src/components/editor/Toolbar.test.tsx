import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/decode", () => ({
  decodePngToImageData: vi.fn(async () => new ImageData(1, 1)),
}));

vi.mock("../../lib/api", () => ({
  loadImage: vi.fn(),
}));

import { EditorProvider, useEditor } from "../../state/EditorContext";
import { Toolbar } from "./Toolbar";

function Harness({
  onMount,
  onOpen,
  onExport,
  canExport,
}: {
  onMount?: (api: ReturnType<typeof useEditor>) => void;
  onOpen?: () => void;
  onExport?: () => void;
  canExport?: boolean;
}) {
  const editor = useEditor();
  if (onMount) onMount(editor);
  return <Toolbar onOpen={onOpen} onExport={onExport} canExport={canExport} />;
}

function renderToolbar(opts?: {
  onOpen?: () => void;
  onExport?: () => void;
  canExport?: boolean;
  onMount?: (api: ReturnType<typeof useEditor>) => void;
}) {
  return render(
    <EditorProvider>
      <Harness
        onMount={opts?.onMount}
        onOpen={opts?.onOpen}
        onExport={opts?.onExport}
        canExport={opts?.canExport}
      />
    </EditorProvider>,
  );
}

describe("Toolbar", () => {
  it("click en `Abrir` invoca onOpen", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    renderToolbar({ onOpen });
    await user.click(screen.getByRole("button", { name: "Abrir" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("Undo y Redo están disabled cuando no hay historial", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: "Deshacer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Rehacer" })).toBeDisabled();
  });

  it("tras dos cargas, Undo se habilita; al pulsarlo invoca history.undo", async () => {
    const user = userEvent.setup();
    let api: ReturnType<typeof useEditor> | null = null;
    renderToolbar({
      onMount: (a) => {
        api = a;
      },
    });
    await act(async () => {
      await api!.loadFromBytes(new Uint8Array([1]), "png", 1, 1);
      await api!.loadFromBytes(new Uint8Array([2]), "png", 2, 2);
    });
    const undoBtn = screen.getByRole("button", { name: "Deshacer" });
    expect(undoBtn).not.toBeDisabled();
    await user.click(undoBtn);

    // Tras undo, canRedo debe ser true → botón Redo habilitado.
    expect(screen.getByRole("button", { name: "Rehacer" })).not.toBeDisabled();
  });

  it("muestra el zoom en porcentaje (zoom * 100)", () => {
    renderToolbar();
    // zoom default = 1 → "100%"
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("click en `Exportar` invoca onExport", async () => {
    const user = userEvent.setup();
    const onExport = vi.fn();
    renderToolbar({ onExport });
    await user.click(screen.getByRole("button", { name: "Exportar" }));
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it("Exportar está disabled cuando canExport=false", () => {
    renderToolbar({ canExport: false });
    expect(screen.getByRole("button", { name: "Exportar" })).toBeDisabled();
  });

  it("click en `Aumentar zoom` actualiza el porcentaje mostrado", async () => {
    const user = userEvent.setup();
    renderToolbar();
    await user.click(screen.getByRole("button", { name: "Aumentar zoom" }));
    // 1 * 1.25 = 1.25 → 125%
    expect(screen.getByText("125%")).toBeInTheDocument();
  });

  it("doble click sobre el readout restablece el zoom a 100%", async () => {
    const user = userEvent.setup();
    renderToolbar();
    await user.click(screen.getByRole("button", { name: "Aumentar zoom" }));
    expect(screen.getByText("125%")).toBeInTheDocument();
    await user.dblClick(screen.getByRole("button", { name: "Restablecer zoom" }));
    expect(screen.getByText("100%")).toBeInTheDocument();
  });
});
