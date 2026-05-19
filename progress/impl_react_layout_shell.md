# Informe del implementer — Sub-feature `react_layout_shell` (parent #11 `react_ui_revamp`)

## Árbol de archivos creados

```
src/components/editor/
├── Canvas.tsx
├── EmptyState.tsx
├── EmptyState.test.tsx
├── Field.tsx
├── Inspector.tsx
├── Inspector.test.tsx
├── InspectorSection.tsx
├── StatusBar.tsx
├── Titlebar.tsx
├── Titlebar.test.tsx
├── Toolbar.tsx
├── ToolRail.tsx
├── ToolRail.test.tsx
├── TrafficLights.tsx
└── types.ts
```

## Archivos modificados

- `src/App.tsx` — reemplazado el demo de tokens por el layout Pro real (estructura
  `Titlebar / Toolbar / [ToolRail · main(Canvas) · Inspector] / StatusBar` envuelta
  en `<ThemeProvider>` y con estado local `useState<ToolId | null>("move")`).
- `src/styles.css` — añadidas tres CSS vars semánticas que faltaban en la
  sub-feature 2 (`--window-bg`, `--canvas-grid-1`, `--canvas-grid-2`) tanto en
  `:root` como en `html.dark`, sincronizadas con `theme/tokens.ts`.
- `tailwind.config.ts` — expuestos como utilidades `bg-window-bg`,
  `bg-canvas-grid-1`, `bg-canvas-grid-2` (vía `cssVar`).

## JSX final de `src/App.tsx`

```tsx
import { useState } from "react";

import { Canvas } from "./components/editor/Canvas";
import { Inspector } from "./components/editor/Inspector";
import { StatusBar } from "./components/editor/StatusBar";
import { Titlebar } from "./components/editor/Titlebar";
import { Toolbar } from "./components/editor/Toolbar";
import { ToolRail } from "./components/editor/ToolRail";
import type { ToolId } from "./components/editor/types";
import { ThemeProvider } from "./state/ThemeContext";

function EditorPro() {
  const [tool, setTool] = useState<ToolId | null>("move");

  return (
    <div className="flex h-screen flex-col bg-window-bg font-sans text-text">
      <Titlebar title="simple-image-editor" />
      <Toolbar />
      <div className="flex flex-1 overflow-hidden">
        <ToolRail activeTool={tool} onSelect={setTool} />
        <main className="relative flex flex-1 bg-surface-alt">
          <Canvas />
        </main>
        <Inspector />
      </div>
      <StatusBar />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <EditorPro />
    </ThemeProvider>
  );
}
```

## Diseño

### Mapeo del JSX original a clases Tailwind

| Pieza del diseño              | Implementación                                                                                  |
|-------------------------------|------------------------------------------------------------------------------------------------|
| `Titlebar` (`height: 36`)     | `h-9` + `bg-surface-alt border-b border-border` + traffic lights + título absoluto centrado    |
| Traffic lights (rojo/ámbar/verde) | `TrafficLights.tsx` — tres `<span>` 12×12 con colores fijos del diseño (no token, son macOS) |
| Botones de undo/redo + theme  | `<button>` 24×24 con `IconUndo`/`IconRedo`/`IconSparkles` (proxy a sol/luna)                    |
| `Toolbar` (action bar 44px)   | `Toolbar.tsx` — `h-11 bg-surface border-b border-border`, grupos: FileActions, HistoryActions, ZoomReadout |
| `ToolRail` (72px de ancho)    | `ToolRail.tsx` — `w-[72px] bg-sidebar border-r`, 9 items con `aria-pressed`, separadores tras `resize` y `adjust` |
| Item activo del rail          | `bg-accent-soft text-accent border-accent-stroke` (token consistente con el diseño)            |
| `Inspector` (248px)           | `aside w-[248px] bg-panel border-l`, secciones `Image / History / Crop`                        |
| `InspectorSection`            | header con título uppercase `text-[10.5px] tracking-[0.6px] text-muted` + border-bottom        |
| `Field`                       | label `text-[11px] text-muted` + value `text-[12px] text-text` con monoespaciado y suffix       |
| `StatusBar` (26px)            | `footer h-[26px] bg-surface-alt border-t border-separator`, dimensiones placeholder + zoom     |
| `Canvas` checkerboard         | `Canvas.tsx` — pattern con 4 `linear-gradient` usando `--canvas-grid-1/2` vía `style` inline    |
| `EmptyState`                  | dashed border, icono `IconUpload` 26px, título+subtítulo+CTA `Abrir…`                          |

### Tipos compartidos

```ts
// src/components/editor/types.ts
export type ToolId =
  | "move" | "crop" | "resize" | "remove_bg" | "shape"
  | "text" | "brush" | "adjust" | "export";
```

### Decisiones puntuales

1. **Botón toggle de tema en Titlebar** — el plan permitía `IconAdjust/IconSparkles` si no hay
   sun/moon. Elegí `IconSparkles` porque visualmente comunica "cambio mágico" sin chocar con
   `IconAdjust` (que se reserva para la herramienta de ajustes en `ToolRail`). El `aria-label`
   es dinámico: `Cambiar a tema oscuro` / `Cambiar a tema claro` según el tema actual.
2. **Canvas checkerboard mediante CSS vars** — extendí `styles.css` con `--canvas-grid-1`,
   `--canvas-grid-2`, `--window-bg` (faltaban; los tokens TS ya los exponían). El componente
   `Canvas` aplica el patrón con `style={CHECKER_BG}` constante, replicando los 4
   `linear-gradient` y el `background-position` del original. El theme switch funciona porque
   las CSS vars se redefinen bajo `html.dark`.
3. **`ToolRail` con `aria-pressed`** — cumple el acceptance del plan ("el item activo lleva
   `aria-pressed='true'`"). Cada item es un `<button>` con `aria-label` único.
4. **`Inspector` usa `<aside>` + `<section aria-label>`** — los tests usan
   `screen.getByRole("region", { name: "Image" })` lo que mapea a `<section aria-label>`.
   También expone `role="complementary"` (por `<aside>`) con `aria-label="Inspector"`.
5. **Toolbar disabled state** — los botones de undo/redo aparecen `disabled` en esta
   sub-feature (sin estado de historial todavía). El visual coincide con el opacity 0.38 del
   diseño usando `disabled:opacity-40`.

### Restricciones respetadas

- No tocado `src/lib/*`, `src/components/*.ts` legacy, `src/__tests__/*`, `src-tauri/*`.
- No nuevas dependencias.
- Sin conexión a `lib/api` ni `invoke`. Esta sub-feature es **solo visual** + estado local.
- `src/components/icons.tsx`, `src/state/ThemeContext.tsx` reutilizados sin modificar.

## Tests añadidos (RTL, vitest)

| Archivo                                            | Tests | Qué cubren                                                                              |
|----------------------------------------------------|-------|-----------------------------------------------------------------------------------------|
| `src/components/editor/Titlebar.test.tsx`          | 3     | Render del título y botones; toggle theme alterna `<html>.dark`; aria-label dinámico    |
| `src/components/editor/ToolRail.test.tsx`          | 4     | Render de 9 items; `onSelect` recibe el id correcto por click; `aria-pressed` para activo/inactivo; sin tool activa → todos `false` |
| `src/components/editor/Inspector.test.tsx`         | 3     | Las tres secciones `Image / History / Crop` están presentes; `Image` contiene los 4 campos; aria-label `Inspector` en el contenedor |
| `src/components/editor/EmptyState.test.tsx`        | 2     | Texto principal "Arrastra una imagen aquí" + subtítulo "PNG, JPG, WebP, HEIC"; botón con `aria-label="Abrir imagen"` |

Total: **12 tests nuevos**, todos pasando. Total del proyecto: **201 passed + 1 skipped** (era 189+1 antes).

## Output del último `./init.sh` (últimas 30 líneas)

```
 ✓ src/__tests__/crop-mode.test.ts (7 tests) 20ms
 ✓ src/__tests__/shape-dialog.acceptance.test.ts (7 tests) 36ms
 ✓ src/__tests__/export-wiring.acceptance.test.ts (14 tests) 285ms
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests) 8ms
 ✓ src/__tests__/history.test.ts (16 tests) 4ms
 ✓ src/__tests__/preview.test.ts (6 tests) 11ms
 ✓ src/__tests__/selection.test.ts (12 tests) 7ms
 ✓ src/__tests__/resize-dialog.test.ts (7 tests) 51ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 51ms
 ✓ src/__tests__/spinner.test.ts (7 tests) 28ms
 ✓ src/state/ThemeContext.test.tsx (6 tests) 232ms
 ✓ src/components/icons.test.tsx (4 tests) 62ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 21ms
 ✓ src/__tests__/export.test.ts (9 tests) 3ms
 ✓ src/theme/tokens.test.ts (4 tests) 3ms
 ✓ src/components/editor/Inspector.test.tsx (3 tests) 40ms
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms
 ✓ src/components/editor/EmptyState.test.tsx (2 tests) 39ms
 ✓ src/components/editor/Titlebar.test.tsx (3 tests) 89ms
 ✓ src/components/editor/ToolRail.test.tsx (4 tests) 205ms

 Test Files  26 passed (26)
      Tests  201 passed | 1 skipped (202)
   Start at  18:47:17
   Duration  3.09s (transform 590ms, setup 2.10s, collect 1.46s, tests 1.26s, environment 13.70s, prepare 1.54s)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

### Verificación adicional

- `pnpm exec tsc --noEmit` → cero errores en mis archivos nuevos
  (`src/components/editor/*.tsx`, `src/App.tsx`). Los errores TS preexistentes en
  `src/__tests__/*` y `src/components/icons.test.tsx` ya estaban antes de esta
  sub-feature y siguen siendo ignorados por vitest (esbuild).
- `pnpm dev` arranca Vite en `http://localhost:1420/` sin warnings ni errores;
  `curl /` devuelve `index.html` y el HMR de React funciona. Proceso terminado limpio.

## Desviaciones del plan

1. **`src/styles.css` y `tailwind.config.ts` ampliados con `--window-bg`,
   `--canvas-grid-1`, `--canvas-grid-2`**. El plan asumía que estos tokens ya
   estaban en sub-feature 2, pero `theme/tokens.ts` los exponía sin sincronizar
   las CSS vars. Sin esto, `bg-window-bg` y el checkerboard del `Canvas` no
   reaccionarían al toggle de tema. Cambio mínimo y sin afectar a otras
   features.
2. **`Titlebar` recibe la prop opcional `title`** con default
   `"simple-image-editor"`. El plan no lo pedía explícitamente; lo añadí porque
   `EditorPro` del diseño muestra el nombre de archivo y la sub-feature 4
   conectará el título real al estado del editor.
3. **`ToolRail` admite 9 items (incluyendo `export`)**. El diseño original solo
   muestra 8 en la rail (sin export, que vive en la toolbar). El plan listaba
   explícitamente "9 IconRailItems (Move, Crop, Resize, Wand=Quitar fondo,
   Shape, Text, Brush, Adjust, Export)" y el tipo `ToolId` tiene 9 entradas, así
   que respeté el plan. Si el reviewer prefiere 8, se mueve `export` a la
   toolbar fácilmente.
4. **`Toolbar` muestra Abrir, Exportar, Undo/Redo y zoom**. El plan listaba
   `FileActions: Abrir/Guardar` pero el diseño base solo expone "Abrir" y
   "Exportar" (no "Guardar"). Seguí el diseño original.

Ninguna desviación requiere dependencias nuevas ni toca archivos prohibidos.

## Smoke test manual (descripción)

1. `pnpm dev` → `http://localhost:1420/`.
2. Layout visible: traffic lights arriba a la izquierda, título centrado,
   undo/redo + toggle de tema arriba a la derecha. Toolbar con `Abrir`,
   `Exportar` (verde primario), grupo undo/redo (deshabilitado), zoom `100%`.
3. ToolRail vertical a la izquierda (72px) con 9 herramientas; `Mover` activa
   (verde + fondo soft).
4. Canvas central con patrón de tablero de ajedrez y EmptyState ("Arrastra una
   imagen aquí" + botón `Abrir…`).
5. Inspector derecho (248px) con secciones `Image / History / Crop`.
6. StatusBar inferior (26px) con dimensiones `— × —` a la izquierda y zoom
   `100%` a la derecha.
7. Click en el botón sparkles (esquina superior derecha) → todo conmuta a tema
   oscuro (fondos `#1d1d1f` / `#222224`, acento `#30D158`). `<html>` recibe la
   clase `dark`. `localStorage.sie-theme = "dark"`. Refresh: persiste.
8. Click en cualquier item del ToolRail → se vuelve verde, el anterior pierde
   el highlight.

## Estado final en `feature_list.json`

Feature #11 `react_ui_revamp` → sigue `status: "in_progress"` (la entrada padre
no se mueve; esta sub-feature 3 queda esperando review del leader).
