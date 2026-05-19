import type { Config } from "tailwindcss";

const cssVar = (name: string) => `var(--${name})`;

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx,html}"],
  theme: {
    extend: {
      colors: {
        surface: cssVar("surface"),
        "surface-alt": cssVar("surface-alt"),
        "surface-raised": cssVar("surface-raised"),
        panel: cssVar("panel"),
        border: cssVar("border"),
        "border-strong": cssVar("border-strong"),
        text: cssVar("text"),
        muted: cssVar("muted"),
        faint: cssVar("faint"),
        accent: cssVar("accent"),
        "accent-soft": cssVar("accent-soft"),
        "accent-stroke": cssVar("accent-stroke"),
        sidebar: cssVar("sidebar"),
        separator: cssVar("separator"),
        "window-bg": cssVar("window-bg"),
        "canvas-grid-1": cssVar("canvas-grid-1"),
        "canvas-grid-2": cssVar("canvas-grid-2"),
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Text"',
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
      },
      borderRadius: {
        control: "7px",
        panel: "8px",
        section: "18px",
        window: "26px",
      },
    },
  },
  plugins: [],
};

export default config;
