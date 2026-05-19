// @vitest-environment jsdom
//
// Tests de aceptación del shell React Pro. Sustituye a `app_shell.acceptance.test.ts`
// (que verificaba el shell vanilla en `src/index.html`). Comprueba que `<App/>`
// monta los seis bloques visibles (Titlebar, Toolbar, ToolRail, Canvas/EmptyState,
// Inspector, StatusBar), que el toggle de tema cambia la clase `dark` en `<html>`,
// y que los botones del toolbar son localizables por aria-label.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import App from "../App";

describe("App shell (React)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("renderiza Titlebar, Toolbar, ToolRail, Inspector y StatusBar", () => {
    render(<App />);

    expect(screen.getByLabelText("document-title")).toHaveTextContent(
      "simple-image-editor",
    );
    expect(screen.getByRole("toolbar", { name: "Acciones" })).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Herramientas" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("complementary", { name: "Inspector" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("contentinfo", { name: "Estado" }),
    ).toBeInTheDocument();
  });

  it("muestra el EmptyState cuando no hay imagen cargada", () => {
    render(<App />);
    expect(
      screen.getByRole("region", { name: "Estado vacío" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir imagen" }),
    ).toBeInTheDocument();
  });

  it("expone los botones del toolbar con labels en español estables", () => {
    render(<App />);
    const toolbar = screen.getByRole("toolbar", { name: "Acciones" });
    expect(
      within(toolbar).getByRole("button", { name: "Abrir" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("button", { name: "Exportar" }),
    ).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Deshacer")).toBeInTheDocument();
    expect(within(toolbar).getByLabelText("Rehacer")).toBeInTheDocument();
  });

  it("expone los items de la tool rail con aria-label estables", () => {
    render(<App />);
    const expected = [
      "Mover",
      "Recortar",
      "Tamaño",
      "Fondo",
      "Forma",
      "Texto",
      "Pincel",
      "Ajustes",
      "Exportar",
    ];
    for (const label of expected) {
      // "Exportar" aparece dos veces (toolbar + rail); basta con que exista al menos uno.
      expect(screen.getAllByLabelText(label).length).toBeGreaterThan(0);
    }
  });

  it("el toggle de tema añade y quita la clase `dark` en <html>", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(document.documentElement.classList.contains("dark")).toBe(false);

    const toggle = screen.getByTestId("theme-toggle");
    await user.click(toggle);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await user.click(toggle);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("la StatusBar arranca con dimensiones placeholder y zoom 100%", () => {
    render(<App />);
    expect(screen.getByLabelText("dimensiones")).toHaveTextContent("— × —");
    const status = screen.getByRole("contentinfo", { name: "Estado" });
    expect(status).toHaveTextContent("100%");
  });
});
