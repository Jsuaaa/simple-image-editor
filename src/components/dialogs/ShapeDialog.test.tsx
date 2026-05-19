import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ShapeDialog } from "./ShapeDialog";

function setup(props?: Partial<React.ComponentProps<typeof ShapeDialog>>) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const utils = render(
    <ShapeDialog
      open={true}
      current={{ width: 200, height: 200 }}
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { onConfirm, onCancel, ...utils };
}

describe("ShapeDialog", () => {
  it("cambio de select cambia los inputs visibles", async () => {
    const user = userEvent.setup();
    setup();
    // Por defecto: circle → cx, cy, radius
    expect(document.getElementById("shape-circle-cx")).toBeTruthy();
    expect(document.getElementById("shape-circle-radius")).toBeTruthy();
    expect(document.getElementById("shape-triangle-x1")).toBeNull();

    const select = document.getElementById("shape-select") as HTMLSelectElement;
    await user.selectOptions(select, "triangle");
    expect(document.getElementById("shape-triangle-x1")).toBeTruthy();
    expect(document.getElementById("shape-triangle-y3")).toBeTruthy();
    expect(document.getElementById("shape-circle-cx")).toBeNull();
  });

  it("triangle parcial (2 de 6 vértices) muestra error y no confirma", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    const select = document.getElementById("shape-select") as HTMLSelectElement;
    await user.selectOptions(select, "triangle");

    await user.type(document.getElementById("shape-triangle-x1") as HTMLInputElement, "10");
    await user.type(document.getElementById("shape-triangle-y1") as HTMLInputElement, "20");
    await user.click(screen.getByRole("button", { name: /aceptar/i }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/6 vértices o ninguno/i);
  });

  it("submit con shape=circle y radius vacío resuelve con { shape:'circle', params:{} }", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(onConfirm).toHaveBeenCalledWith({ shape: "circle", params: {} });
  });

  it("submit con rounded_rect y todos los valores rellena params", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    const select = document.getElementById("shape-select") as HTMLSelectElement;
    await user.selectOptions(select, "rounded_rect");

    await user.type(document.getElementById("shape-rrect-x") as HTMLInputElement, "5");
    await user.type(document.getElementById("shape-rrect-y") as HTMLInputElement, "6");
    await user.type(document.getElementById("shape-rrect-width") as HTMLInputElement, "100");
    await user.type(document.getElementById("shape-rrect-height") as HTMLInputElement, "80");
    await user.type(document.getElementById("shape-rrect-radius") as HTMLInputElement, "12");

    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(onConfirm).toHaveBeenCalledWith({
      shape: "rounded_rect",
      params: { x: 5, y: 6, width: 100, height: 80, radius: 12 },
    });
  });
});
