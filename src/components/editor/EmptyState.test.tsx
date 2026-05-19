import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("muestra el texto principal y subtexto", () => {
    render(<EmptyState />);
    expect(screen.getByText("Arrastra una imagen aquí")).toBeInTheDocument();
    expect(
      screen.getByText(/PNG, JPG, WebP, HEIC/i),
    ).toBeInTheDocument();
  });

  it("el botón `Abrir` expone un aria-label accesible", () => {
    render(<EmptyState />);
    expect(
      screen.getByRole("button", { name: "Abrir imagen" }),
    ).toBeInTheDocument();
  });
});
