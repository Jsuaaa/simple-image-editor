import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToolRail } from "./ToolRail";
import type { ToolId } from "./types";

const EXPECTED_TOOLS: { id: ToolId; label: string }[] = [
  { id: "move", label: "Mover" },
  { id: "crop", label: "Recortar" },
  { id: "resize", label: "Tamaño" },
  { id: "remove_bg", label: "Fondo" },
  { id: "shape", label: "Forma" },
  { id: "text", label: "Texto" },
  { id: "brush", label: "Pincel" },
  { id: "adjust", label: "Ajustes" },
  { id: "export", label: "Exportar" },
];

describe("ToolRail", () => {
  it("renderiza los 9 items con sus aria-labels", () => {
    render(<ToolRail activeTool={null} onSelect={() => {}} />);
    for (const item of EXPECTED_TOOLS) {
      expect(screen.getByRole("button", { name: item.label })).toBeInTheDocument();
    }
  });

  it("click en cada item invoca onSelect con el id correcto", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ToolRail activeTool={null} onSelect={onSelect} />);

    for (const item of EXPECTED_TOOLS) {
      await user.click(screen.getByRole("button", { name: item.label }));
    }
    expect(onSelect).toHaveBeenCalledTimes(EXPECTED_TOOLS.length);
    EXPECTED_TOOLS.forEach((item, i) => {
      expect(onSelect).toHaveBeenNthCalledWith(i + 1, item.id);
    });
  });

  it("el item activo lleva aria-pressed=true y el resto false", () => {
    render(<ToolRail activeTool="crop" onSelect={() => {}} />);
    const crop = screen.getByRole("button", { name: "Recortar" });
    expect(crop).toHaveAttribute("aria-pressed", "true");
    for (const item of EXPECTED_TOOLS.filter((t) => t.id !== "crop")) {
      expect(screen.getByRole("button", { name: item.label })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }
  });

  it("sin tool activa, ningún item está pressed", () => {
    render(<ToolRail activeTool={null} onSelect={() => {}} />);
    for (const item of EXPECTED_TOOLS) {
      expect(screen.getByRole("button", { name: item.label })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }
  });

  it("click en `Tamaño` invoca onSelect('resize') sin asumir side-effects", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<ToolRail activeTool={null} onSelect={onSelect} />);
    await user.click(screen.getByRole("button", { name: "Tamaño" }));
    expect(onSelect).toHaveBeenCalledWith("resize");
  });
});
