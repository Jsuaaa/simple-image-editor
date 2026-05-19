import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Spinner } from "./Spinner";

describe("Spinner", () => {
  it("no renderiza nada si visible=false", () => {
    const { container } = render(<Spinner visible={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renderiza con label custom y role status", () => {
    render(<Spinner visible={true} label="Cargando…" />);
    const status = screen.getByRole("status");
    expect(status).toBeInTheDocument();
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("Cargando…");
  });

  it("usa label por defecto si no se pasa uno", () => {
    render(<Spinner visible={true} />);
    expect(screen.getByRole("status")).toHaveTextContent("Procesando");
  });
});
