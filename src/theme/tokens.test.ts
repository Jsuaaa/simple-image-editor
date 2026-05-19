import { describe, expect, it } from "vitest";

import { TOKENS } from "./tokens";

describe("theme tokens", () => {
  it("expone los dos temas con todas las claves", () => {
    expect(Object.keys(TOKENS).sort()).toEqual(["dark", "light"]);
    const lightKeys = Object.keys(TOKENS.light).sort();
    const darkKeys = Object.keys(TOKENS.dark).sort();
    expect(darkKeys).toEqual(lightKeys);
  });

  it("conserva los acentos exactos del diseño", () => {
    expect(TOKENS.light.accent).toBe("#10B981");
    expect(TOKENS.dark.accent).toBe("#30D158");
  });

  it("conserva los fondos exactos del diseño", () => {
    expect(TOKENS.light.windowBg).toBe("#fafafa");
    expect(TOKENS.dark.windowBg).toBe("#1d1d1f");
    expect(TOKENS.light.surface).toBe("#ffffff");
    expect(TOKENS.dark.surface).toBe("#222224");
  });

  it("expone canvasGrid y sidebarBg en ambos temas", () => {
    expect(TOKENS.light.canvasGrid1).toBeTruthy();
    expect(TOKENS.dark.canvasGrid1).toBeTruthy();
    expect(TOKENS.light.sidebarBg).toBe("#f4f4f6");
    expect(TOKENS.dark.sidebarBg).toBe("#1a1a1c");
  });
});
