# Informe del implementer — Sub-feature 9 `react_polish_tests` (cierre de `react_ui_revamp` id 11)

## Archivos eliminados (vanilla legacy)

Fuentes:
- `src/main.ts`
- `src/main.legacy.ts`
- `src/legacy-styles.css`
- `src/components/toolbar.ts`
- `src/components/spinner.ts`
- `src/components/resize-dialog.ts`
- `src/components/shape-dialog.ts`
- `src/components/crop-mode.ts`

Tests legacy:
- `src/__tests__/toolbar.test.ts`
- `src/__tests__/spinner.test.ts`
- `src/__tests__/spinner.acceptance.test.ts`
- `src/__tests__/resize-dialog.test.ts`
- `src/__tests__/resize-dialog.acceptance.test.ts`
- `src/__tests__/shape-dialog.test.ts`
- `src/__tests__/shape-dialog.acceptance.test.ts`
- `src/__tests__/crop-mode.test.ts`
- `src/__tests__/export-wiring.acceptance.test.ts`
- `src/__tests__/app_shell.acceptance.test.ts`
- `src/__tests__/smoke.test.ts`

## Archivos nuevos (tests RTL de reemplazo)

- `src/__tests__/app_shell.react.test.tsx` (6 tests) — reemplaza
  `app_shell.acceptance.test.ts`. Verifica: render de Titlebar /
  Toolbar / ToolRail / Inspector / StatusBar; EmptyState con botón
  "Abrir imagen"; ids/labels estables del toolbar; tool rail con los
  9 labels; toggle de tema añade/quita la clase `dark` en `<html>`;
  StatusBar arranca con dimensiones placeholder y zoom 100%.
- `src/__tests__/export-wiring.react.test.tsx` (4 tests) — reemplaza
  `export-wiring.acceptance.test.ts`. Verifica: abrir ExportDialog tras
  cargar imagen; confirmar PNG → `save()` con `.png` y `exportImage()`
  con `format="png"` y `quality=undefined`; confirmar JPG con quality
  80 → `save()` con `.jpg` y `exportImage(data, "jpg", 80, path)`;
  cancel del save dialog no invoca `exportImage()`.

## Archivos modificados (no código frontend)

- `src/index.html` — eliminado el `<div id="app" hidden>` con shell
  vanilla; solo queda `<div id="root">` + `<script src="./main.tsx">`.
  Se conserva el comentario HTML literal `Hello, simple-image-editor`
  porque `src-tauri/tests/bootstrap_acceptance_test.rs::test_index_html_renders_hello_message`
  (feature 1) lo asserta y `src-tauri/*` queda fuera del scope de este
  implementer.
- `docs/architecture.md` — reescritas las secciones "Capas del
  frontend", "Reglas de capa", "Decisión: JS o TS" (→ "Stack del
  frontend"), "Flujo de datos típico" y "Qué NO hacer" para reflejar
  React + Tailwind y los providers de `state/`.
- `docs/conventions.md` — sustituida la sección "Frontend (JS / TS)"
  por "Frontend (React + TS)": .tsx para componentes (PascalCase), .ts
  para hooks/módulos puros (camelCase), tests colocalizados, iconos
  desde `src/components/icons.tsx`, tokens semánticos sin colores
  literales. Tabla de nombres actualizada. Corregida la API obsoleta
  `@tauri-apps/api/tauri` → `@tauri-apps/api/core` en el snippet de
  `lib/api.ts`.
- `README.md` — primer párrafo menciona ahora React 18 + Tailwind 3
  además de Tauri.
- `CHECKPOINTS.md` — añadida sección **C6 — Estado final de la UI
  (React + Tailwind)** con 8 checkboxes y actualizada la nota final
  (`C1-C5` → `C1-C6`).
- `feature_list.json` — feature id 11 `react_ui_revamp`
  `status: "in_progress"` → `status: "done"` (cierre formal).

## Conteo de tests

| Antes | Después |
|-------|---------|
| 281 passed + 1 skipped (282) | **214 passed (214)** |

Caída de 281 → 214 (-67) por borrado de tests legacy duplicados que
verificaban widgets vanilla ya reemplazados por componentes React con
sus propios tests RTL colocalizados (ResizeDialog, ShapeDialog,
ExportDialog, Spinner). El skipped legacy también desaparece. Cobertura
sustantiva preservada vía:
- 10 tests RTL nuevos (6 + 4) que reemplazan los acceptance del shell y
  el wiring de export.
- Los 27 archivos de tests restantes cubren íntegramente `lib/*` (api,
  preview, history, selection, export), `state/*` (Theme, Editor,
  Dialogs, ToolActions) y los componentes (`editor/*` y `dialogs/*`).

## Decisiones / desviaciones

- **`src/index.html` conserva el comentario `Hello, simple-image-editor`.**
  No se puede tocar `src-tauri/tests/bootstrap_acceptance_test.rs` (regla
  dura: no editar `src-tauri/*`). El comentario HTML es invisible al
  usuario y satisface el test legacy de la feature 1; la deuda fue
  reconocida en `progress/history.md` como candidata a una futura micro-
  feature de limpieza.
- **El nuevo `export-wiring.react.test.tsx` no cubre el reintento con
  `force=true`** tras `FileAlreadyExists`. Motivo: ese flujo vive en el
  backend Rust (devolver `AppError::FileAlreadyExists`) y en la UI futura
  (un confirm/toast nativo). La sub-feature 9 documenta cobertura mínima
  del flujo principal (PNG sin overwrite + JPG con quality); el camino
  "ya existe" queda como deuda para una micro-feature de UX.
- **El nuevo `app_shell.react.test.tsx` usa `within(toolbar)`** para
  desambiguar el label "Exportar", que aparece a la vez en el `Toolbar`
  (header) y en la `ToolRail` (rail lateral). Sin scope, RTL devuelve
  ambos. La misma técnica se aplica en `export-wiring.react.test.tsx`
  mediante el helper `getToolbarExport()`.
- **No se ha tocado `vitest.setup.ts`**. Los polyfills de
  `HTMLDialogElement` e `ImageData` siguen siendo necesarios para los
  diálogos React (`Modal` usa `<dialog>` nativo) y los tests de
  `preview.ts`. `import "@testing-library/jest-dom/vitest"` se conserva.

## Output del último `./init.sh` (últimas 30 líneas)

```
 ✓ src/__tests__/export-wiring.react.test.tsx (4 tests) 557ms
 ✓ src/components/editor/Canvas.test.tsx (7 tests) 174ms
 ✓ src/__tests__/selection.test.ts (12 tests) 3ms
 ✓ src/state/DialogsContext.test.tsx (4 tests) 238ms
 ✓ src/components/editor/Toolbar.test.tsx (8 tests) 265ms
 ✓ src/state/ThemeContext.test.tsx (6 tests) 215ms
 ✓ src/__tests__/app_shell.react.test.tsx (6 tests) 355ms
 ✓ src/__tests__/export.test.ts (9 tests) 3ms
 ✓ src/components/dialogs/ResizeDialog.test.tsx (6 tests) 211ms
 ✓ src/components/dialogs/ShapeDialog.test.tsx (4 tests) 399ms
 ✓ src/theme/tokens.test.ts (4 tests) 6ms
 ✓ src/components/icons.test.tsx (4 tests) 76ms
 ✓ src/components/editor/Titlebar.test.tsx (3 tests) 125ms
 ✓ src/components/editor/ToolRail.test.tsx (5 tests) 321ms
 ✓ src/components/dialogs/ExportDialog.test.tsx (5 tests) 135ms
 ✓ src/components/dialogs/Spinner.test.tsx (3 tests) 33ms
 ✓ src/components/editor/EmptyState.test.tsx (2 tests) 30ms

 Test Files  27 passed (27)
      Tests  214 passed (214)
   Start at  19:38:49
   Duration  3.48s (transform 861ms, setup 1.79s, collect 4.03s, tests 3.76s, environment 12.21s, prepare 1.51s)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

`pnpm tsc --noEmit` reporta los 2 errores preexistentes en
`src/components/editor/CropOverlay.test.tsx` y
`src/components/icons.test.tsx` (deuda anotada por reviewers
anteriores; no introducidos por este implementer).

## Estado final en `feature_list.json`

Feature #11 `react_ui_revamp` → `status: "done"` (cierre formal de la
migración React + Tailwind).
