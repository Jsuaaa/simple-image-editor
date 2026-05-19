import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  THEME_STORAGE_KEY,
  ThemeProvider,
  useTheme,
} from "./ThemeContext";

function Consumer() {
  const { theme, toggle, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="value">{theme}</span>
      <button type="button" onClick={toggle}>
        toggle
      </button>
      <button type="button" onClick={() => setTheme("dark")}>
        set-dark
      </button>
      <button type="button" onClick={() => setTheme("light")}>
        set-light
      </button>
    </div>
  );
}

describe("ThemeContext", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    document.documentElement.classList.remove("dark");
  });

  it("monta con tema light por defecto y NO añade clase dark", () => {
    render(
      <ThemeProvider initialTheme="light">
        <Consumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("value").textContent).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("toggle alterna entre light y dark y refleja la clase en <html>", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initialTheme="light">
        <Consumer />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.getByTestId("value").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await user.click(screen.getByRole("button", { name: "toggle" }));
    expect(screen.getByTestId("value").textContent).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("persiste el tema elegido en localStorage bajo `sie-theme`", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initialTheme="light">
        <Consumer />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole("button", { name: "set-dark" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    await user.click(screen.getByRole("button", { name: "set-light" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("respeta el valor previo en localStorage al montar", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(
      <ThemeProvider>
        <Consumer />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("value").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("useTheme lanza error si se usa fuera del Provider", () => {
    const prev = console.error;
    console.error = () => {};
    try {
      expect(() => renderHook(() => useTheme())).toThrow(
        /ThemeProvider/i,
      );
    } finally {
      console.error = prev;
    }
  });

  it("setTheme y toggle son estables entre renders", () => {
    const { result, rerender } = renderHook(() => useTheme(), {
      wrapper: ({ children }) => (
        <ThemeProvider initialTheme="light">{children}</ThemeProvider>
      ),
    });
    const firstToggle = result.current.toggle;
    const firstSetTheme = result.current.setTheme;
    rerender();
    expect(result.current.toggle).toBe(firstToggle);
    expect(result.current.setTheme).toBe(firstSetTheme);

    act(() => result.current.toggle());
    expect(result.current.theme).toBe("dark");
  });
});
