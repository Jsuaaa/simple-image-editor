import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ThemeProvider } from "../../state/ThemeContext";
import { Titlebar } from "./Titlebar";

function renderWithTheme(initial: "light" | "dark" = "light") {
  return render(
    <ThemeProvider initialTheme={initial}>
      <Titlebar title="simple-image-editor — demo" />
    </ThemeProvider>,
  );
}

describe("Titlebar", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark");
  });

  it("muestra el título y los botones de undo/redo/theme", () => {
    renderWithTheme("light");
    expect(screen.getByLabelText("document-title").textContent).toContain(
      "simple-image-editor",
    );
    expect(screen.getByRole("button", { name: "Deshacer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rehacer" })).toBeInTheDocument();
    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
  });

  it("el toggle alterna la clase `dark` en <html>", async () => {
    const user = userEvent.setup();
    renderWithTheme("light");

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await user.click(screen.getByTestId("theme-toggle"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    await user.click(screen.getByTestId("theme-toggle"));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("el botón de tema expone un aria-label dinámico según el tema activo", async () => {
    const user = userEvent.setup();
    renderWithTheme("light");

    const toggle = screen.getByTestId("theme-toggle");
    expect(toggle).toHaveAttribute("aria-label", "Cambiar a tema oscuro");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-label", "Cambiar a tema claro");
  });
});
