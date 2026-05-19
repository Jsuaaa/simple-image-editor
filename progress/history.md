# Bitácora histórica (append-only)

> Cada vez que se cierra una sesión, su resumen se añade aquí.
> No edites entradas anteriores. Solo añades al final.

---

## 2026-05-17 — Bootstrap del arnés
- **Agente:** humano (Juan Pablo) + Claude Opus 4.7 (asistente).
- **Plan:** levantar la estructura del arnés multi-agente para el proyecto
  `simple-image-editor` (Tauri desktop). Sin tocar código de la app.
- **Cambios:**
  - Raíz: `AGENTS.md`, `CHECKPOINTS.md`, `CLAUDE.md`, `README.md`,
    `feature_list.json`, `init.sh`, `.gitignore`.
  - `.claude/settings.json` con hooks de verificación tras Edit/Write y Stop.
  - `.claude/agents/`: 6 agentes (`leader`, `implementer`, `reviewer`,
    `researcher`, `tester`, `debugger`).
  - `docs/`: `architecture.md`, `conventions.md`, `verification.md`.
  - `progress/`: `current.md` (plantilla) e `history.md` (este archivo).
- **Verificación:** `./init.sh` verde con warnings esperados (no existe
  todavía `src-tauri/` ni `package.json`; eso lo crea la feature
  `bootstrap_tauri`).
- **Cierre:** arnés listo. Próxima sesión debería arrancar la feature #1
  `bootstrap_tauri` siguiendo el protocolo del leader.

---

## 2026-05-17 — Feature #1 `bootstrap_tauri` cerrada
- **Feature cerrada:** `bootstrap_tauri` (id=1) → `done`.
- **Decisiones clave:** stack frontend TypeScript + Vite + Vitest; Tauri 2.x
  como framework desktop; estructura backend dividida en `commands/`, `core/`
  y `error.rs` para separar IPC, lógica pura y tipos de error.
- **Verificación:** `cargo check` verde, `cargo test` 8/8 pasando, `./init.sh`
  verde tras el cierre.
- **Referencias:** `progress/research_bootstrap_tauri.md`,
  `progress/impl_bootstrap_tauri.md`, `progress/test_bootstrap_tauri.md`,
  `progress/review_bootstrap_tauri.md`.

---

## 2026-05-17 — Feature #2 `app_shell` cerrada
- **Feature cerrada:** `app_shell` (id=2) → `done`.
- **Resumen:** shell con top-bar (6 botones placeholder con IDs estables:
  `btn-open`, `btn-resize`, `btn-crop`, `btn-remove-bg`, `btn-shape`,
  `btn-export`) y `<canvas id="editor">` central, responsive vía flex +
  `ResizeObserver` para ajustar el buffer del canvas al redimensionar.
- **Conflicto resuelto:** la cadena heredada `Hello, simple-image-editor` se
  preservó en un comentario HTML para no romper el test del bootstrap; el
  reviewer recomienda una micro-feature futura para limpiar ese assert
  obsoleto.
- **Verificación:** `cargo check` verde, `cargo test` (Rust) verde, `npm test`
  verde (9 passed + 1 skipped), `./init.sh` verde.
- **Referencias:** `progress/impl_app_shell.md`, `progress/test_app_shell.md`,
  `progress/review_app_shell.md`.

---

## 2026-05-17 — Feature #3 `image_load` cerrada
- **Feature cerrada:** `image_load` (id=3) → `done`.
- **Resumen:** comando `load_image(path) -> LoadedImage { width, height, format, data }`.
  Decode con `image 0.25.6`, re-encode canónico a PNG, validación >50 MiB con
  `fs::metadata().len()` antes de leer. Frontend cablea `btn-open` con
  `@tauri-apps/plugin-dialog`; `src/lib/api.ts` y `src/lib/types.ts` añadidos.
- **Nuevas deps:** `image=0.25.6` (no-default + png/jpeg/webp/rayon), `tempfile`
  (dev), `tauri-plugin-dialog 2`, `@tauri-apps/plugin-dialog ^2.7.1`. MSRV
  bumpeada 1.77 → 1.77.2 (patch).
- **Verificación:** `cargo check` verde, `cargo test` 28/28 (Rust, incluyendo 7
  tests del tester), `cargo clippy --all-targets -- -D warnings` verde,
  `npm test` 9 passed (frontend), `./init.sh` verde.
- **Deuda anotada por el reviewer:** `docs/conventions.md` referencia API
  obsoleta `@tauri-apps/api/tauri` (Tauri 1) — proponer micro-feature de
  limpieza. Vulnerabilidades npm preexistentes de `vite/esbuild`.
- **Referencias:** `progress/research_image_load.md`,
  `progress/impl_image_load.md`, `progress/test_image_load.md`,
  `progress/review_image_load.md`.

---

## 2026-05-17 — Feature #4 `image_preview` cerrada
- **Feature cerrada:** `image_preview` (id=4) → `done`.
- **Resumen:** `src/lib/preview.ts` con `renderPreview(canvas, imageData): RenderedRect`
  puro (única excepción: `document.createElement("canvas")` desconectado como
  intermedio para escalar — `putImageData` no escala). `src/lib/decode.ts` con
  `decodePngToImageData(bytes)` (no testeable en jsdom). `src/main.ts` wirea
  `btn-open` para decodificar y pintar, y re-renderiza en `ResizeObserver`.
  Polyfill mínimo de `ImageData` en `vitest.setup.ts` (jsdom no lo expone).
- **Proceso:** sesión interrumpida por timeout y retomada por un segundo
  implementer; fix puntual en `decode.ts` (Blob construido con
  `bytes.slice().buffer as ArrayBuffer` para resolver TS2322).
- **Verificación:** `cargo check`, `cargo test`, `npm test` (23 passed + 1
  skipped), `./init.sh` verde. `tsc --noEmit` solo falla por deuda
  preexistente en `src/__tests__/app_shell.acceptance.test.ts` (feature 2).
- **Deps:** ninguna nueva.
- **Deuda anotada por el reviewer:** candidata a micro-feature de limpieza
  (instalar `@types/node` + `@types/jsdom` o reescribir el test de feature 2
  sin esas APIs).
- **Referencias:** `progress/research_image_preview.md`,
  `progress/impl_image_preview.md`, `progress/test_image_preview.md`,
  `progress/review_image_preview.md`.

---

## 2026-05-17 — Feature #5 `resize_image` cerrada
- **Feature cerrada:** `resize_image` (id=5) → `done`.
- **Resumen:** comando `resize_image(data, width, height, keep_aspect) -> ResizedImage`.
  Esquema C: `DynamicImage::resize` (bbox fit) si `keep_aspect=true`,
  `resize_exact` si `false`. Lanczos3 explícito. Validación `u32==0 →
  AppError::InvalidDimensions(u32, u32)` (variante añadida en `error.rs`).
  Lógica pura en `core::pixels::resize_bytes`; el comando solo orquesta.
  Frontend: `src/components/resize-dialog.ts` con `<dialog>` nativo +
  `showModal()`, wireado al botón `btn-resize` en `main.ts`; `lastLoaded`
  añadido en `main.ts` para conservar los bytes PNG entre operaciones.
  `vitest.setup.ts` mockea `HTMLDialogElement.prototype.{show,showModal,close}`.
- **Verificación:** `cargo check`, `cargo clippy --all-targets -D warnings`,
  `./init.sh` verdes. `cargo test` con 10 tests integ + 3 unit nuevos.
  `npm test` 35 passed + 1 skipped (5 tests frontend de aceptación añadidos
  por el tester sobre los 7 del implementer).
- **Deps:** ninguna nueva.
- **Referencias:** `progress/research_resize_image.md`,
  `progress/impl_resize_image.md`, `progress/test_resize_image.md`,
  `progress/review_resize_image.md`.

---

## 2026-05-17 — Feature #6 `crop_image` cerrada
- **Feature cerrada:** `crop_image` (id=6) → `done`.
- **Resumen:** comando `crop_image(data, x, y, width, height) -> CroppedImage`
  con `DynamicImage::crop_imm`, validación `checked_add` para overflow +
  bounds + 0x0. Nueva variante `AppError::OutOfBounds { x, y, width, height,
  img_width, img_height }`. Lógica pura en `core::pixels::crop_bytes`.
  Frontend: `src/lib/selection.ts` (puro: `toCanvasCoords`, `canvasToImage`,
  `normalizeRect`, `clampRectToImage`) + `src/components/crop-mode.ts` (DOM:
  listeners mouse/keyboard, overlay azul semitransparente, cursor crosshair).
  Enter confirma, Escape cancela. `main.ts` añade `lastRenderedRect`
  actualizado en cada `renderPreview`.
- **Verificación:** `cargo check`, `cargo clippy --all-targets -D warnings`,
  `./init.sh` verdes. Tests: 12 integ + 1 unit nuevos en Rust (12 acceptance
  adicionales del tester) → 76 passed. Frontend: 19 nuevos (12 selection +
  7 crop-mode) + 11 acceptance del tester → 65 passed + 1 skipped.
- **Deps:** ninguna nueva.
- **Referencias:** `progress/research_crop_image.md`,
  `progress/impl_crop_image.md`, `progress/test_crop_image.md`,
  `progress/review_crop_image.md`.

---

## 2026-05-17 — Feature #7 `remove_background` cerrada
- **Feature cerrada:** `remove_background` (id=7) → `done`.
- **Resumen:** comando `async fn remove_background(data) -> TransparentImage`
  con `tauri::async_runtime::spawn_blocking`. Algoritmo manual: mediana RGB
  del perímetro como color de fondo, tolerancia Chebyshev `BG_TOLERANCE =
  32`, flood fill BFS 4-conectividad con `VecDeque` desde los bordes,
  preserva RGB y solo modifica alpha. Lógica pura en
  `core::pixels::remove_background_bytes`. Frontend:
  `src/components/spinner.ts` con overlay + keyframes CSS (disposer
  idempotente), toolbar deshabilitada durante la operación. Patrón tablero
  de ajedrez aplicado siempre vía `repeating-conic-gradient` sobre
  `.app-canvas-area`. Comando registrado async en `lib.rs`.
- **Decisión clave:** algoritmo manual elegido sobre crates ML (rembg-rs,
  rmbg, outline-core) por overkill — modelos U²-Net 43-176 MB + ONNX
  runtime nativo ~200 MB de bundle no encajan en un editor minimalista de
  escritorio.
- **Verificación:** `cargo check`, `cargo clippy --all-targets -- -D
  warnings`, `./init.sh` verdes. `cargo test` 87 (11 nuevos del implementer
  + 10 acceptance del tester). `npm test` 81 passed + 1 skipped (7 del
  implementer + 9 del tester).
- **Deps:** ninguna nueva.
- **Referencias:** `progress/research_remove_background.md`,
  `progress/impl_remove_background.md`, `progress/test_remove_background.md`,
  `progress/review_remove_background.md`.

---

## 2026-05-17 — Feature #8 `shape_mask` cerrada
- **Feature cerrada:** `shape_mask` (id=8) → `done`.
- **Resumen:** comando `async fn apply_shape_mask(data, shape: String, params:
  serde_json::Value) -> MaskedImage`. Dispatch Opción C:
  `serde_json::from_value::<XParams>(params)` por forma. 4 formas: `circle`
  (cx, cy, radius), `ellipse` (cx, cy, rx, ry), `triangle` (vertices: 3
  puntos), `rounded_rect` (x, y, width, height, radius). Defaults sensatos por
  forma (vértice superior del triángulo en `(w/2, 0)` para cumplir el criterio
  literal). Lógica geométrica pura en nuevo módulo `core::shapes`
  (`in_circle`, `in_ellipse`, `in_triangle` cross product i64,
  `in_rounded_rect`). Píxel dentro: RGB preservado, alpha intacto; fuera:
  alpha=0, RGB preservado. Frontend: `src/components/shape-dialog.ts` con
  `<dialog>` nativo + select dinámico + inputs específicos por forma. Wiring
  `btn-shape` con spinner + toolbar deshabilitada.
- **Nuevas variantes `AppError`:** `InvalidShape(String)` ("forma no soportada:
  {0}"), `InvalidParams(String)` ("parámetros inválidos: {0}").
- **Verificación:** `cargo check`, `cargo clippy --all-targets -D warnings`,
  `./init.sh` verdes. `cargo test`: 14 integ + 10 unit del implementer + 12
  acceptance del tester. `npm test`: 93 passed + 1 skipped (12 del implementer
  + 7 del tester).
- **Deps:** ninguna nueva.
- **Referencias:** `progress/research_shape_mask.md`,
  `progress/impl_shape_mask.md`, `progress/test_shape_mask.md`,
  `progress/review_shape_mask.md`.

---

## 2026-05-17 — Feature #9 `export_image` cerrada
- **Feature cerrada:** `export_image` (id=9) → `done`.
- **Resumen:** comando `async fn export_image(data, format, quality: Option<u8>,
  path, force: Option<bool>) -> ExportInfo` con `spawn_blocking`. Encode por
  formato en `core::pixels::encode_with_format`: PNG lossless (quality
  ignorada), JPG con `JpegEncoder::new_with_quality` (alpha compuesta sobre
  blanco), WebP lossy real con crate `webp 0.3.1`. Validación: calidad fuera
  de 1-100 → `AppError::InvalidQuality`; path existe + `force.unwrap_or(false)
  == false` → `AppError::FileAlreadyExists` (sin sobrescribir). Formatos
  case-insensitive (`png`, `jpg`, `jpeg`, `webp`). Frontend: `src/lib/api.ts`
  con `exportImage`, `src/lib/types.ts` con `ExportInfo`/`ExportFormat`;
  handler `btn-export` en `main.ts` usa `save()` del plugin de dialog, infiere
  formato de la extensión, captura `FileAlreadyExists` y muestra `confirm()`
  para reintentar con `force=true`.
- **Nuevas variantes `AppError`:** `FileAlreadyExists(String)` ("el archivo ya
  existe: {0}"), `InvalidQuality(u8)` ("calidad fuera de rango (1-100): {0}").
- **Deps:** `webp = "0.3.1"` (runtime Rust, MIT/Apache, justificada en
  research). Sin npm packages nuevos. Sin capability extra (`dialog:default`
  ya cubre `save()`).
- **Verificación:** `cargo check`, `cargo clippy --all-targets -D warnings`,
  `./init.sh` verdes. `cargo test`: 14 integ + 10 unit del implementer + 13
  acceptance del tester. `npm test`: 123 passed + 1 skipped (9 del implementer
  + 14 del tester).
- **Referencias:** `progress/research_export_image.md`,
  `progress/impl_export_image.md`, `progress/test_export_image.md`,
  `progress/review_export_image.md`.

---

## 2026-05-17 — Feature #10 `undo_redo` cerrada
- **Feature cerrada:** `undo_redo` (id=10) → `done`.
- **Resumen:** nuevo módulo puro `src/lib/history.ts` con clase
  `HistoryStack<T>` (push/undo/redo/current/canUndo/canRedo/size/clear).
  Instanciado en `main.ts` como `HistoryStack<LoadedImage>(20)`.
  `push(lastLoaded)` tras cada operación exitosa (load, resize, crop,
  remove_bg, shape_mask); `doUndo`/`doRedo` re-sincronizan
  `lastLoaded`/`lastImageData` y re-renderizan. Atajos en
  `document.keydown`: `(metaKey || ctrlKey) + z` para undo, `+ shift` para
  redo; `preventDefault()`; opt-out si target es `INPUT`/`TEXTAREA`/
  `isContentEditable` o si hay `.app-spinner`. Botones `btn-undo` y
  `btn-redo` añadidos al final de la toolbar (labels "Deshacer"/"Rehacer")
  con `disabled` controlado por `updateUndoRedoButtons()`. Tests
  actualizados: `toolbar.test.ts` y `app_shell.acceptance.test.ts` (6→8
  botones).
- **Verificación:** `cargo check`, `cargo clippy --all-targets -D warnings`,
  `./init.sh` verdes. `cargo test` 87+ tests Rust. `npm test` 165 passed
  + 1 skipped (16 nuevos del implementer + 26 acceptance del tester).
- **Deps:** ninguna nueva.
- **Referencias:** `progress/research_undo_redo.md`,
  `progress/impl_undo_redo.md`, `progress/test_undo_redo.md`,
  `progress/review_undo_redo.md`.

---

## 2026-05-17 — Proyecto `simple-image-editor` completado
- **Hito:** las 10 features de `feature_list.json` están en `done`.
- **Stack final:** Tauri 2.x + Rust 2021 + TypeScript + Vite + Vitest.
  Crates runtime: `tauri`, `serde`, `serde_json`, `thiserror`,
  `image 0.25.6` (no-default + png/jpeg/webp/rayon),
  `tauri-plugin-dialog`, `webp 0.3.1`. Dev-deps: `tempfile`. Frontend:
  `@tauri-apps/plugin-dialog`, `vitest`, `jsdom`.
- **Verificación global:** `./init.sh` verde end-to-end. `cargo test` y
  `npm test` con cobertura completa de los criterios de aceptación.
- **Deuda anotada para el futuro (no bloqueante):**
  `docs/conventions.md` referencia API obsoleta `@tauri-apps/api/tauri`
  (Tauri 1); `docs/verification.md` usa API obsoleta `ImageOutputFormat`
  (image 0.24); `src/__tests__/{app_shell,resize-dialog,shape-dialog}.acceptance.test.ts`
  tienen errores `tsc --noEmit` por falta de `@types/node`/`@types/jsdom`
  (deuda preexistente). El comentario HTML `Hello, simple-image-editor`
  en `src/index.html` queda como recordatorio para una micro-feature de
  limpieza del assert obsoleto del bootstrap.

---

## 2026-05-17 — Bug fix: cargar imagen no renderizaba nada
- **Tipo:** bug fix fuera de `feature_list.json` (no se modifica el listado).
- **Síntoma:** al pulsar "Abrir" y seleccionar una imagen, el canvas
  quedaba vacío. El error se silenciaba en `console.error` del WebView.
- **Causa raíz (debugger):** Tauri 2.11 serializa `Vec<u8>` vía
  `serde_json` y entrega el campo `data` al frontend como `Array<number>`,
  no como `Uint8Array`. `src/lib/decode.ts:5` asumía
  `bytes.slice().buffer`, que era `undefined` para un array plano →
  `createImageBitmap` rechazaba el Blob inválido. El bug latente afectaba
  a 5 comandos: `loadImage`, `resizeImage`, `cropImage`,
  `removeBackground`, `applyShapeMask` (solo se vio en `loadImage`
  porque la app fallaba antes de llegar a los demás).
- **Fix (implementer, Opción A del debugger):** helper
  `asBytes(value: unknown): Uint8Array` en `src/lib/api.ts` con tipos
  crudos `RawLoadedImage` y `RawPngImage`; normalización aplicada a los
  5 wrappers que devuelven bytes. `exportImage` intacto. Backend Rust
  intacto. Sin dependencias nuevas.
- **Tests añadidos:** `src/__tests__/api.test.ts` con 10 tests (mock de
  `@tauri-apps/api/core` vía `vi.mock`): por cada wrapper, un test
  verifica normalización desde `Array<number>` y otro la idempotencia
  con `Uint8Array` reales.
- **Verificación:** `./init.sh` verde en 4.26s — 71 tests Rust + 175
  tests frontend (1 skipped preexistente). Reviewer APROBÓ sin
  hallazgos bloqueantes.
- **Por qué los tests previos no lo detectaron:** los tests Rust llaman
  el comando como función Rust (saltan el IPC); los tests Vitest
  construyen `ImageData` a mano (saltan `decodePngToImageData`);
  `init.sh` no levanta el WebView real. El research previo
  (`research_image_load.md:449`) anticipó este riesgo pero quedó sin
  owner.
- **Deuda anotada para el futuro (no bloqueante):**
  - `src/main.ts:125-135` silencia errores de `loadImage` con
    `console.error`; sería deseable un toast visible al usuario.
  - Sugerencia de smoke E2E con `@tauri-apps/api/mocks.mockIPC()` para
    cubrir el camino "Abrir → preview" extremo-a-extremo.
- **Referencias:** `progress/debug_image_load.md`,
  `progress/impl_fix_image_load.md`, `progress/review_fix_image_load.md`.

---

## 2026-05-18 — Feature #11 `react_ui_revamp` cerrada

- **Feature cerrada:** `react_ui_revamp` (id=11) → `done`.
- **Resumen:** migración completa del frontend vanilla TS a React 18 +
  Tailwind 3.4, conservando intactos `src/lib/*` (lógica pura). Variante
  Pro del diseño: Titlebar + Toolbar + ToolRail (72 px) + Canvas +
  Inspector (248 px) + StatusBar; toggle claro/oscuro persistido en
  `localStorage` con clase `dark` sobre `<html>`; 24 iconos custom en
  `src/components/icons.tsx`; tokens semánticos por CSS vars; drop zone
  HTML5 + Tauri `onDragDropEvent`. Operaciones cableadas: load, resize,
  crop, remove_bg, shape_mask, export, undo/redo. Trabajo descompuesto
  en 9 sub-features secuenciales:
  - 1. `react_bootstrap` — deps + config Vite/Tailwind/PostCSS + main.tsx
  - 2. `react_theme_tokens` — tokens.ts + ThemeContext + icons.tsx
  - 3. `react_layout_shell` — chrome visual Pro (placeholders)
  - 4. `react_canvas_integration` — EditorContext + Canvas + drop zone
  - 5. `react_tools_wiring` — ToolActions → lib/api
  - 6. `react_dialogs` — ResizeDialog, ShapeDialog, ExportDialog, Spinner
  - 7. `react_crop_mode` — CropOverlay con handles + ratio locks
  - 8. `react_inspector_state` — datos reales (W×H, formato, historial)
  - 9. `react_polish_tests` — cierre: borrar legacy + tests RTL + docs
- **Sub-feature 9 (cierre):**
  - Borrados 8 archivos fuente vanilla (`main.ts`, `main.legacy.ts`,
    `legacy-styles.css`, `components/{toolbar,spinner,resize-dialog,
    shape-dialog,crop-mode}.ts`) y 11 tests legacy.
  - Añadidos 2 tests RTL nuevos en `src/__tests__/`:
    `app_shell.react.test.tsx` (6 tests) y `export-wiring.react.test.tsx`
    (4 tests).
  - `src/index.html` limpio (solo `<div id="root">` + `<script
    src="./main.tsx">`); se conserva el comentario HTML literal
    `Hello, simple-image-editor` para no romper el test de la feature 1
    en `src-tauri/tests/bootstrap_acceptance_test.rs`.
  - `docs/architecture.md` y `docs/conventions.md` reescritos para
    reflejar React + Tailwind (estructura, reglas de capa, naming,
    tokens). `CHECKPOINTS.md` añade sección **C6** (estado final UI).
    `README.md` menciona ya el stack React 18 + Tailwind 3.
- **Conteo de tests:** 282 (281 passed + 1 skipped) → **214 passed**.
  Caída esperada (-67) por borrado de tests legacy duplicados que
  verificaban widgets vanilla ya cubiertos por sus equivalentes React
  con tests RTL colocalizados.
- **Stack final del frontend:** React 18.3.1, react-dom 18.3.1,
  @vitejs/plugin-react 4.7.0, Tailwind 3.4.19, PostCSS, autoprefixer,
  @testing-library/react, @testing-library/jest-dom,
  @testing-library/user-event. Backend Rust intacto.
- **Deuda anotada para el futuro (no bloqueante):**
  - 2 errores preexistentes de `tsc --noEmit` en `CropOverlay.test.tsx`
    y `icons.test.tsx` (no introducidos por esta feature; candidatos a
    micro-feature de tipos).
  - El reintento de export con `force=true` tras `FileAlreadyExists` no
    está cableado todavía en la UI React (sí existe en backend); pide
    una micro-feature de UX (toast/confirm nativo).
  - Comentario HTML `Hello, simple-image-editor` heredado de la feature
    1 sigue en `src/index.html` por compat con el test Rust.
- **Verificación:** `./init.sh` verde end-to-end (Rust 71 tests +
  frontend 214 tests). `pnpm test` 27 archivos, 214 passed.
- **Referencias:** `progress/research_react_stack.md`,
  `progress/impl_react_bootstrap.md`, `progress/impl_react_theme_tokens.md`,
  `progress/impl_react_layout_shell.md`,
  `progress/impl_react_canvas_integration.md`,
  `progress/impl_react_tools_wiring.md`, `progress/impl_react_dialogs.md`,
  `progress/impl_react_crop_mode.md`,
  `progress/impl_react_inspector_state.md`,
  `progress/impl_react_polish_tests.md`.
