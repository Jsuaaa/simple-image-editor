export type ThemeName = "light" | "dark";

export interface ThemeTokens {
  windowBg: string;
  titlebarBg: string;
  titlebarBorder: string;
  surface: string;
  surfaceAlt: string;
  surfaceRaised: string;
  panel: string;
  stroke: string;
  strokeStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  btnBg: string;
  btnBgHover: string;
  btnStroke: string;
  btnInsetTop: string;
  btnShadow: string;
  btnPressed: string;
  accent: string;
  accentSoft: string;
  accentStroke: string;
  canvasGrid1: string;
  canvasGrid2: string;
  title: string;
  separator: string;
  sidebarBg: string;
}

export const TOKENS: Record<ThemeName, ThemeTokens> = {
  light: {
    windowBg: "#fafafa",
    titlebarBg: "linear-gradient(180deg, #f6f6f6 0%, #ececec 100%)",
    titlebarBorder: "rgba(0,0,0,0.10)",
    surface: "#ffffff",
    surfaceAlt: "#f5f5f7",
    surfaceRaised: "#ffffff",
    panel: "#fbfbfb",
    stroke: "rgba(0,0,0,0.08)",
    strokeStrong: "rgba(0,0,0,0.14)",
    text: "rgba(0,0,0,0.88)",
    textMuted: "rgba(0,0,0,0.55)",
    textFaint: "rgba(0,0,0,0.35)",
    btnBg: "linear-gradient(180deg, #ffffff 0%, #f2f2f2 100%)",
    btnBgHover: "#fafafa",
    btnStroke: "rgba(0,0,0,0.10)",
    btnInsetTop: "rgba(255,255,255,0.9)",
    btnShadow:
      "0 0.5px 0 rgba(255,255,255,0.9) inset, 0 -0.5px 0 rgba(0,0,0,0.06) inset, 0 1px 1.5px rgba(0,0,0,0.08)",
    btnPressed: "#ebebed",
    accent: "#10B981",
    accentSoft: "rgba(16,185,129,0.14)",
    accentStroke: "rgba(16,185,129,0.40)",
    canvasGrid1: "#e9e9eb",
    canvasGrid2: "#dededf",
    title: "rgba(0,0,0,0.82)",
    separator: "rgba(0,0,0,0.06)",
    sidebarBg: "#f4f4f6",
  },
  dark: {
    windowBg: "#1d1d1f",
    titlebarBg: "linear-gradient(180deg, #38383a 0%, #2c2c2e 100%)",
    titlebarBorder: "rgba(255,255,255,0.08)",
    surface: "#222224",
    surfaceAlt: "#2a2a2c",
    surfaceRaised: "#3a3a3c",
    panel: "#1a1a1c",
    stroke: "rgba(255,255,255,0.08)",
    strokeStrong: "rgba(255,255,255,0.14)",
    text: "rgba(255,255,255,0.92)",
    textMuted: "rgba(255,255,255,0.55)",
    textFaint: "rgba(255,255,255,0.35)",
    btnBg: "linear-gradient(180deg, #4a4a4c 0%, #3a3a3c 100%)",
    btnBgHover: "#525254",
    btnStroke: "rgba(255,255,255,0.12)",
    btnInsetTop: "rgba(255,255,255,0.10)",
    btnShadow:
      "0 0.5px 0 rgba(255,255,255,0.12) inset, 0 -0.5px 0 rgba(0,0,0,0.3) inset, 0 1px 1.5px rgba(0,0,0,0.35)",
    btnPressed: "#2c2c2e",
    accent: "#30D158",
    accentSoft: "rgba(48,209,88,0.18)",
    accentStroke: "rgba(48,209,88,0.42)",
    canvasGrid1: "#2a2a2c",
    canvasGrid2: "#232325",
    title: "rgba(255,255,255,0.85)",
    separator: "rgba(255,255,255,0.06)",
    sidebarBg: "#1a1a1c",
  },
};
