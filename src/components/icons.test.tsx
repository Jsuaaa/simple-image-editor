import { render } from "@testing-library/react";
import type { FC } from "react";
import { describe, expect, it } from "vitest";

import * as Icons from "./icons";

const NAMED_ICONS = [
  "IconOpen",
  "IconCrop",
  "IconWand",
  "IconShape",
  "IconResize",
  "IconText",
  "IconBrush",
  "IconAdjust",
  "IconMove",
  "IconExport",
  "IconUndo",
  "IconRedo",
  "IconUpload",
  "IconImage",
  "IconSparkles",
  "IconCheck",
  "IconX",
  "IconChevron",
  "IconChevronDown",
  "IconLayers",
  "IconInfo",
  "IconLock",
  "IconHand",
  "IconPlus",
] as const;

describe("icons.tsx", () => {
  it("exporta los 24 iconos del diseño + el componente Icon base", () => {
    for (const name of NAMED_ICONS) {
      expect(typeof (Icons as Record<string, unknown>)[name]).toBe("function");
    }
    expect(typeof Icons.Icon).toBe("function");
    expect(NAMED_ICONS.length).toBe(24);
  });

  it("cada icono renderiza un <svg> 24x24 con stroke=currentColor", () => {
    for (const name of NAMED_ICONS) {
      const Component = (Icons as Record<string, FC<Icons.IconProps>>)[name];
      const { container, unmount } = render(<Component />);
      const svg = container.querySelector("svg");
      expect(svg, `${name} debe renderizar <svg>`).not.toBeNull();
      expect(svg?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg?.getAttribute("stroke")).toBe("currentColor");
      expect(svg?.getAttribute("fill")).toBe("none");
      expect(svg?.getAttribute("width")).toBe("16");
      expect(svg?.getAttribute("stroke-width")).toBe("1.6");
      unmount();
    }
  });

  it("respeta size y strokeWidth personalizados", () => {
    const { container } = render(<Icons.IconCrop size={32} strokeWidth={2} />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("32");
    expect(svg?.getAttribute("height")).toBe("32");
    expect(svg?.getAttribute("stroke-width")).toBe("2");
  });

  it("propaga className y title (accesible)", () => {
    const { container, getByLabelText } = render(
      <Icons.IconWand className="text-accent" title="varita" />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("class")).toBe("text-accent");
    expect(getByLabelText("varita")).toBe(svg);
  });
});
