# Review — feature #5 `resize_image`

**Veredicto:** APROBADO

## Criterios de aceptación (feature_list.json #5)
- [x] **AC1** — `src-tauri/src/commands/resize.rs` con `#[tauri::command] fn resize_image(data, width, height, keep_aspect)` → `commands/resize.rs:16-30`.
- [x] **AC2** — `keep_aspect == true` calcula alto/ancho preservando ratio → `core/pixels.rs:93-99` usa `DynamicImage::resize` (bbox fit). Cubierto por `test_resize_keep_aspect_bbox_cuadrado_imagen_apaisada` y `test_resize_keep_aspect_bbox_vertical_imagen_apaisada` en `tests/resize_test.rs:67-90`.
- [x] **AC3** — Lanczos3 por defecto → `core/pixels.rs:94,98` `FilterType::Lanczos3` explícito. Smoke `test_resize_lanczos3_preserva_centro_brillante` en `tests/resize_test.rs:141-158`.
- [x] **AC4** — Rechaza `width/height <= 0` con error claro → `core/pixels.rs:87-89` guard `AppError::InvalidDimensions(u32, u32)`. Mensaje en español: `"dimensiones inválidas: {0}x{1}"` (`error.rs:16-17`).
- [x] **AC5** — `src-tauri/tests/resize_test.rs` cubre los 5 escenarios mínimos (reducción, ampliación, keep_aspect true/false, dim. inválidas). Total: 10 tests, todos verdes.
- [x] **AC6** — Frontend conecta diálogo modal (ancho/alto + checkbox keep_aspect) al botón "Redimensionar" → `components/resize-dialog.ts` + `main.ts:112-143` `attachResizeHandler`.

## Items del checklist del leader
- [x] **Esquema C `keep_aspect`** — `core/pixels.rs:93-99`: `resize` cuando `true`, `resize_exact` cuando `false`.
- [x] **Lanczos3 explícito** — `FilterType::Lanczos3` en ambas ramas (`core/pixels.rs:94,98`).
- [x] **Signatura `u32` con validación** — `commands/resize.rs:17-22` recibe `u32`; guard en `core/pixels.rs:87-89` produce `InvalidDimensions(u32, u32)` con mensaje en español.
- [x] **Capa backend correcta** — lógica pura vive en `core::pixels::resize_bytes` (`core/pixels.rs:81-108`); `commands/resize.rs` solo orquesta (15 líneas efectivas). Sin imports de `tauri` en `core/` (verificado con grep).
- [x] **Struct `ResizedImage` nueva** — `commands/resize.rs:6-14` con `{ width, height, format, data }` y `format = "png".to_string()`. No se reusa `LoadedImage`.
- [x] **`AppError::InvalidDimensions(u32, u32)` añadida** — `error.rs:16-17`, mensaje `"dimensiones inválidas: {0}x{1}"` en español.
- [x] **Tests Rust (5 mínimos)** — 10 tests cubren todos los escenarios pedidos + 3 unit tests en `core::pixels`.
- [x] **Frontend**:
  - [x] `components/resize-dialog.ts` con `renderResizeDialog(parent, current): Promise<...>` y `dialog.showModal()` (`resize-dialog.ts:12-15,133`).
  - [x] `lib/api.ts` con `resizeImage(data, width, height, keepAspect)` (`api.ts:9-16`).
  - [x] `lib/types.ts` con interface `ResizedImage` (`types.ts:10-15`).
  - [x] `main.ts` cablea `btn-resize` (`main.ts:112-143`): abre dialog → invoca `resizeImage` → actualiza `lastLoaded` → re-decodifica → `renderPreview`. Sin `console.log` (solo `console.error` en catch, permitido).
  - [x] `vitest.setup.ts:38-59` con polyfills idempotentes de `HTMLDialogElement.prototype.{show,showModal,close}`.
- [x] **Convenciones** — comillas dobles, punto y coma, IDs kebab-case (`resize-width`, `resize-height`, `resize-keep-aspect`, `resize-confirm`, `resize-cancel`, `resize-dialog`, `resize-form`, `resize-error`), archivo `resize-dialog.ts` en kebab-case.
- [x] **Sin dependencias nuevas** — `Cargo.toml` y `package.json` sin cambios.

## Verificaciones ejecutables (Nivel 1-4 `docs/verification.md`)
- [x] `cargo check --manifest-path src-tauri/Cargo.toml` — verde (informe implementer).
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` — 10 integ `resize_test` + suites previas, total 41 tests verdes (output `./init.sh`).
- [x] `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` — verde (re-ejecutado por el reviewer: `Finished dev profile [unoptimized + debuginfo]` sin warnings).
- [x] `npm test --silent` — 30 passed | 1 skipped (preexistente), incluye `resize-dialog.test.ts` con 7 tests.
- [x] `npx tsc --noEmit` — solo deuda preexistente en `src/__tests__/app_shell.acceptance.test.ts` (imports `node:fs`, `node:path`, `jsdom`, `process`). El código nuevo (`resize-dialog.ts`, `resize-dialog.test.ts`, `api.ts`, `types.ts`, `main.ts`) **compila limpio**. No bloquea según instrucciones.
- [x] `./init.sh` — `[OK] Entorno listo. Puedes empezar a trabajar.`

## Arquitectura (`docs/architecture.md`)
- [x] **Capas backend** — `commands/resize.rs` es la frontera Tauri (15 líneas), llama a `core::pixels::resize_bytes`, serializa salida. `core/pixels.rs` sin imports de `tauri::`.
- [x] **Sin estado global** — `resize_image` es función pura `(bytes, w, h, keep_aspect) → Result<ResizedImage, AppError>`.
- [x] **AppError unificado** — comando devuelve `Result<ResizedImage, AppError>`, sin `unwrap()`/`expect()` en producción.
- [x] **Capas frontend** — `lib/api.ts` único punto que llama a `invoke()`; `components/resize-dialog.ts` toca el DOM; `main.ts` orquesta. Sin DOM en `lib/`.
- [x] **Flujo de datos típico** — coincide exactamente con el diagrama de `docs/architecture.md:101-125`.

## Convenciones (`docs/conventions.md`)
- [x] **Rust 2021** — `Cargo.toml:4`.
- [x] **Sin `unwrap`/`expect` en producción** — solo aparecen en tests (`core/pixels.rs#[cfg(test)] mod tests`) y en el `tauri::Builder::run().expect()` de entry point (idiomático, fuera del scope de comandos).
- [x] **Mensajes en español** — `"dimensiones inválidas: {0}x{1}"` (`error.rs:16`), mensaje del dialog "Introduce números enteros positivos." (`resize-dialog.ts:76`), "Redimensionar imagen" (`resize-dialog.ts:27`).
- [x] **TS strict, sin `any`** — `resize-dialog.ts`, `api.ts`, `types.ts` sin `any`.
- [x] **Comillas dobles, punto y coma** — confirmado en `resize-dialog.ts`, `api.ts`, `types.ts`, `main.ts`.
- [x] **kebab-case** — archivo `resize-dialog.ts` y todos los IDs DOM (`resize-width`, `resize-height`, etc.).
- [x] **camelCase funciones** — `renderResizeDialog`, `resizeImage`, `attachResizeHandler`.

## Verificación (`docs/verification.md`)
- [x] **Nivel 1 (unit Rust)** — `core::pixels::tests` cubre `resize_bytes` con 3 tests (camino feliz reducción, camino feliz keep_aspect, camino error).
- [x] **Nivel 2 (integ Rust)** — `tests/resize_test.rs` invoca `resize_image` directamente con bytes realistas.
- [x] **Nivel 3 (frontend)** — `src/__tests__/resize-dialog.test.ts` con 7 tests cubriendo render, confirm, cancel, validación, cleanup DOM.
- [x] **Nivel 4 (smoke manual)** — `progress/impl_resize_image.md` §"Smoke test manual" documenta 6 pasos exactos.
- [x] **Fixtures in-memory** — `png_bytes_solid` y `png_bytes_circle_on_black` generadas con `image::ImageBuffer::from_fn` (no hay binarios commiteados).

## CHECKPOINTS.md
- [x] **C1** — todos los archivos del arnés están presentes; `./init.sh` exit code 0.
- [x] **C2** — solo `resize_image` en `in_progress`; tests asociados pasan.
- [x] **C3** — `core/` sin `tauri::`; sin `println!`/`console.log` de debug; sin TODOs sueltos; sin dependencias nuevas huérfanas; sin binarios de imagen.
- [x] **C4** — cada módulo nuevo tiene tests; tests Rust sin paths hardcoded; `cargo test` verde; UI tiene smoke test manual documentado.

## Sugerencias (no bloqueantes)
- En `commands/resize.rs`, la frontera podría no necesitar la struct intermedia `ResizedBytes` si `ResizedImage` también vive en `core::pixels` con `serde(crate-feature-gated)`; pero el patrón actual replica fielmente el de `image_load` y mantiene la separación de capas. Aceptable.
- No existe `progress/test_<feature>.md` (tester independiente); el implementer cubrió ambos roles. No bloquea porque la cobertura de tests es completa y verificable.

## Veredicto final
**APROBADO.** El implementer puede transicionar `resize_image` a `status: "done"` en `feature_list.json` y registrar el cierre en `progress/history.md`.
