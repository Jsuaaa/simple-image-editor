import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ResizeDialog } from "./ResizeDialog";

function setup(props?: Partial<React.ComponentProps<typeof ResizeDialog>>) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const utils = render(
    <ResizeDialog
      open={true}
      current={{ width: 800, height: 400 }}
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { onConfirm, onCancel, ...utils };
}

describe("ResizeDialog", () => {
  it("renderiza con las dimensiones iniciales", () => {
    setup();
    expect((screen.getByLabelText(/ancho/i) as HTMLInputElement).value).toBe("800");
    expect((screen.getByLabelText(/alto/i) as HTMLInputElement).value).toBe("400");
  });

  it("escribir nuevo ancho con keepAspect=true actualiza el alto proporcionalmente", async () => {
    const user = userEvent.setup();
    setup();
    const widthInput = screen.getByLabelText(/ancho/i) as HTMLInputElement;
    const heightInput = screen.getByLabelText(/alto/i) as HTMLInputElement;
    await user.clear(widthInput);
    await user.type(widthInput, "400");
    // ratio 800/400 = 2 → 400 / 2 = 200
    expect(heightInput.value).toBe("200");
  });

  it("submit con valores válidos llama onConfirm con keepAspect", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    const widthInput = screen.getByLabelText(/ancho/i) as HTMLInputElement;
    await user.clear(widthInput);
    await user.type(widthInput, "640");
    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const arg = onConfirm.mock.calls[0][0];
    expect(arg.width).toBe(640);
    expect(arg.keepAspect).toBe(true);
    expect(typeof arg.height).toBe("number");
  });

  it("submit con ancho 0 muestra error y no llama onConfirm", () => {
    const { onConfirm } = setup();
    const widthInput = screen.getByLabelText(/ancho/i) as HTMLInputElement;
    fireEvent.change(widthInput, { target: { value: "0" } });
    const form = document.getElementById("resize-form") as HTMLFormElement;
    fireEvent.submit(form);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/enteros positivos/i);
  });

  it("'Cancelar' llama onCancel", async () => {
    const user = userEvent.setup();
    const { onCancel } = setup();
    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("Escape (evento cancel del dialog) llama onCancel", () => {
    const { onCancel } = setup();
    const dlg = document.querySelector("dialog.app-dialog") as HTMLDialogElement;
    expect(dlg).toBeTruthy();
    dlg.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
