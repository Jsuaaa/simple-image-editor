# Informe del implementer — Sub-feature `react_theme_tokens` (parent #11 `react_ui_revamp`)

## Archivos creados

- `src/theme/tokens.ts` — `ThemeName`, `ThemeTokens`, `TOKENS` (light + dark) portados literal del `tokens(theme)` del diseño.
- `src/state/ThemeContext.tsx` — `ThemeProvider`, `useTheme`, constante `THEME_STORAGE_KEY = "sie-theme"`. Persiste en `localStorage`, aplica/quita clase `dark` sobre `document.documentElement`, respeta `prefers-color-scheme` solo si no hay valor guardado.
- `src/components/icons.tsx` — Componente base `Icon` + 24 iconos nombrados (lista abajo).
- `src/theme/tokens.test.ts` — Tests del shape y valores exactos (acentos, fondos, sidebar).
- `src/state/ThemeContext.test.tsx` — Tests RTL: monta light/dark, toggle alterna y muta `<html>.classList`, persistencia en `sie-theme`, hidratación desde `localStorage`, `useTheme` fuera del provider lanza, callbacks estables.
- `src/components/icons.test.tsx` — Verifica los 24 nombres, render SVG 24×24 con `stroke=currentColor`, `fill=none`, default `size=16`/`strokeWidth=1.6`, props `size`/`strokeWidth`/`className`/`title` honradas.

## Archivos modificados

- `src/App.tsx` — envuelto con `<ThemeProvider>`, demo mínimo: botón `Toggle theme (actual: light|dark)` + grid 4 col de muestras de color (`bg-surface`, `bg-surface-alt`, `bg-accent`, `border-border-strong + text-muted`) + grid 6 col con 6 iconos (`crop`, `resize`, `wand`, `brush`, `adjust`, `export`) sobre `bg-surface-alt`. **Demo provisional**; lo reemplaza `react_layout_shell`.
- `tailwind.config.ts` — `theme.extend`:
  - `colors`: `surface`, `surface-alt`, `surface-raised`, `panel`, `border`, `border-strong`, `text`, `muted`, `faint`, `accent`, `accent-soft`, `accent-stroke`, `sidebar`, `separator` → todos `var(--<name>)`.
  - `fontFamily.sans`: `['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', 'Helvetica', 'Arial', 'sans-serif']`.
  - `borderRadius`: `control: 7px`, `panel: 8px`, `section: 18px`, `window: 26px`.
- `src/styles.css` — Tras las 3 directivas `@tailwind`, añadido `@layer base` con `:root { --surface, --surface-alt, --surface-raised, --panel, --border, --border-strong, --text, --muted, --faint, --accent, --accent-soft, --accent-stroke, --sidebar, --separator }` y un bloque equivalente para `html.dark`. `body { @apply bg-surface text-text font-sans antialiased }`.
- `vitest.config.ts` — `include` añade `*.test.tsx` para que vitest descubra los nuevos tests RTL colocalizados con los módulos.

## Diseño

### Estrategia de tokens
Se usan CSS variables en `:root` / `html.dark` y se exponen como utilidades Tailwind (`bg-surface`, `text-text`, `border-border`, etc.). Esto evita la necesidad de duplicar `dark:bg-X` en cada componente: alternar la clase `dark` en `<html>` redefine las variables y todo lo construido sobre estas utilidades se actualiza solo. La fuente de verdad de valores hex/rgba sigue siendo `src/theme/tokens.ts` (consumido en runtime por componentes que necesitan el valor literal, p. ej. SVG inline). Las CSS vars y los tokens están **sincronizados manualmente**; ambos coinciden píxel a píxel con el diseño.

### Estructura final de `ThemeTokens` (claves)
`windowBg, titlebarBg, titlebarBorder, surface, surfaceAlt, surfaceRaised, panel, stroke, strokeStrong, text, textMuted, textFaint, btnBg, btnBgHover, btnStroke, btnInsetTop, btnShadow, btnPressed, accent, accentSoft, accentStroke, canvasGrid1, canvasGrid2, title, separator, sidebarBg`

Muestra (valores exactos del diseño):

| Token         | light                              | dark                               |
|---------------|------------------------------------|------------------------------------|
| `windowBg`    | `#fafafa`                          | `#1d1d1f`                          |
| `surface`     | `#ffffff`                          | `#222224`                          |
| `surfaceAlt`  | `#f5f5f7`                          | `#2a2a2c`                          |
| `text`        | `rgba(0,0,0,0.88)`                 | `rgba(255,255,255,0.92)`           |
| `accent`      | `#10B981`                          | `#30D158`                          |
| `accentSoft`  | `rgba(16,185,129,0.14)`            | `rgba(48,209,88,0.18)`             |
| `sidebarBg`   | `#f4f4f6`                          | `#1a1a1c`                          |

### Iconos portados (24)
`IconOpen, IconResize, IconCrop, IconWand, IconShape, IconExport, IconUndo, IconRedo, IconImage, IconUpload, IconChevron, IconChevronDown, IconLayers, IconInfo, IconLock, IconMove, IconHand, IconText, IconBrush, IconAdjust, IconCheck, IconX, IconPlus, IconSparkles`.

Cada uno usa `Icon` base con `viewBox="0 0 24 24"`, `stroke="currentColor"`, `fill="none"`, `strokeWidth` por defecto 1.6, `size` por defecto 16 (px). Soporta `title` (atributo `aria-label`) para accesibilidad sin alterar el render visual. No hay estilos inline; el color se hereda con `currentColor`, así un padre con `text-accent` tiñe el trazo.

### ThemeContext
- Lectura inicial: `localStorage.getItem('sie-theme')` (acepta `"light"` o `"dark"`); si no hay, evalúa `prefers-color-scheme: dark`. La prop `initialTheme` permite a los tests determinismo.
- Aplicar/escribir: `useEffect` sobre `theme` alterna `documentElement.classList` y guarda en `localStorage`. Storage envuelto en `try/catch` (sandboxes sin storage).
- API: `theme`, `toggle()`, `setTheme(t)`. `useTheme()` lanza si está fuera del `Provider`.
- Callbacks memoizados con `useCallback` y `value` con `useMemo` para evitar invalidar el árbol entero al hacer hot re-renders.

## Verificación

| Comando | Resultado |
|---|---|
| `pnpm test` | 189 passed, 1 skipped, 22 archivos. +14 tests nuevos (tokens 4 / ThemeContext 6 / icons 4). |
| `./init.sh` | `[OK] Entorno listo`. |
| `pnpm dev` + curl | Server arriba en ~2s. `curl /` devuelve el `index.html`. `curl /styles.css` emite las CSS vars (`--surface`, `--accent`, etc.) y las utilidades Tailwind generadas (`bg-surface`, `text-accent`, `rounded-control`, `rounded-panel`, `font-sans`…). `curl /main.tsx` muestra la transpilación React/JSX correcta. Proceso terminado limpiamente. |

### Verificación manual del toggle de tema (descripción)

1. Abrir `pnpm dev` → http://localhost:1420.
2. Inspector → `<html>` debe **no** tener clase `dark` por defecto (asumiendo `prefers-color-scheme: light`).
3. Click en "Toggle theme (actual: light)". El botón pasa a "Toggle theme (actual: dark)", el fondo del documento conmuta al tono `#222224`, los iconos siguen visibles con el acento `#30D158`, y `<html>` ahora tiene `class="dark"`.
4. Devtools → Application → Local Storage → `sie-theme: "dark"`.
5. Refrescar la pestaña: la página vuelve a montar con clase `dark` activa y el botón muestra `actual: dark`. Persistencia confirmada.

(En jsdom esto está cubierto por `src/state/ThemeContext.test.tsx`: tres tests verifican respectivamente alternancia + clase `dark`, escritura a `sie-theme`, y hidratación desde `localStorage`.)

## Output del último `./init.sh` (últimas 30 líneas)

```
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests) 8ms
 ✓ src/__tests__/resize-dialog.test.ts (7 tests) 10ms
 ✓ src/__tests__/spinner.test.ts (7 tests) 13ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 40ms
 ✓ src/components/icons.test.tsx (4 tests) 30ms
 ✓ src/state/ThemeContext.test.tsx (6 tests) 119ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 8ms
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms
 ✓ src/__tests__/export.test.ts (9 tests) 1ms
 ✓ src/theme/tokens.test.ts (4 tests) 1ms

 Test Files  22 passed (22)
      Tests  189 passed | 1 skipped (190)
   Start at  18:39:14
   Duration  2.04s (transform 474ms, setup 1.16s, collect 808ms, tests 597ms, environment 9.30s, prepare 1.20s)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Desviaciones del plan

1. **`vitest.config.ts` ampliado** con `*.test.tsx` en `include`. El plan no lo prohíbe explícitamente (las restricciones duras son `src/lib/*`, `src/components/*.ts` legacy, `src/__tests__/*`, `src-tauri/*`). Sin este cambio, los tests RTL colocalizados (`ThemeContext.test.tsx`, `icons.test.tsx`) quedan invisibles para vitest y no podríamos cumplir Nivel 3 de `docs/verification.md`.
2. **`Icon` base accesible** — añadí `role="img"`/`aria-label` solo cuando se pasa `title`. El diseño original no lo contemplaba; aporta a11y sin coste visual ni cambio de API.
3. **`ThemeProvider` acepta una prop opcional `initialTheme`** que el plan no pide. Es exclusivamente para inyección desde tests (determinismo); en producción `App.tsx` la omite y mantiene la detección descrita.

Ninguna desviación requiere dependencias nuevas ni toca archivos prohibidos.

## Estado final en `feature_list.json`
Feature #11 `react_ui_revamp` → sigue `status: "in_progress"` (la entrada padre no se mueve hasta cerrar las 9 sub-features; esta sub-feature 2 queda esperando review del leader).
