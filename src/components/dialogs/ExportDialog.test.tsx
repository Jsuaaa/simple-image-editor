import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ExportDialog } from "./ExportDialog";

function setup(props?: Partial<React.ComponentProps<typeof ExportDialog>>) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const utils = render(
    <ExportDialog open={true} onConfirm={onConfirm} onCancel={onCancel} {...props} />,
  );
  return { onConfirm, onCancel, ...utils };
}

describe("ExportDialog", () => {
  it("PNG no muestra slider de calidad", () => {
    setup();
    expect(document.getElementById("export-quality")).toBeNull();
  });

  it("JPG muestra slider con default 92", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(document.getElementById("export-format-jpg")!);
    const slider = document.getElementById("export-quality") as HTMLInputElement;
    expect(slider).toBeTruthy();
    expect(slider.value).toBe("92");
  });

  it("submit con PNG resuelve sin quality", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(onConfirm).toHaveBeenCalledWith({ format: "png" });
  });

  it("submit con WebP resuelve con quality", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(document.getElementById("export-format-webp")!);
    await user.click(screen.getByRole("button", { name: /aceptar/i }));
    expect(onConfirm).toHaveBeenCalledWith({ format: "webp", quality: 92 });
  });

  it("Cancelar invoca onCancel", async () => {
    const user = userEvent.setup();
    const { onCancel } = setup();
    await user.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
