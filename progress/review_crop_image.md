# Review — feature #6 `crop_image`

**Veredicto:** APROBADO

## Criterios de aceptación (`feature_list.json#6`)
- [x] Modo selección con cursor crosshair y overlay arrastrable → `src/components/crop-mode.ts:31-32` aplica `cursor=crosshair` + clase `canvas-crop-mode`; listeners `mousedown/mousemove/mouseup` (líneas 137-139) redibujan el overlay azul semitransparente con `drawOverlay` (líneas 145-155).
- [x] Confirmar invoca `crop_image(data, x, y, width, height)` en backend → `src/main.ts:172-178` con `cropImage(lastLoaded.data, rect.x, rect.y, rect.width, rect.height)`; wrapper en `src/lib/api.ts:18-26`.
- [x] Backend valida bounds y devuelve error → `src-tauri/src/core/pixels.rs:138-163` rechaza con `AppError::OutOfBounds` tras `checked_add`.
- [x] `src-tauri/src/commands/crop.rs` implementa el comando → archivo presente con `#[tauri::command] crop_image`.
- [x] Tests Rust válido / fuera de bounds / 0x0 → cubiertos en `src-tauri/tests/crop_test.rs` por `test_crop_devuelve_dimensiones_correctas`, `test_crop_rechaza_fuera_de_bounds_eje_x/y`, `test_crop_rechaza_0x0` (+9 tests adicionales).
- [x] Smoke test manual documentado → `progress/impl_crop_image.md:167-190` con pasos exactos incluyendo Escape (paso 13-14) y selección vacía (paso 15).

## Arquitectura (`docs/architecture.md`)
- [x] `commands/crop.rs` es capa fina que solo orquesta (`src-tauri/src/commands/crop.rs:16-31`); delega a `core::pixels::crop_bytes`.
- [x] `core/pixels.rs` puro sin imports de `tauri::` (`src-tauri/src/core/pixels.rs:1-8`).
- [x] Wrapper IPC único en `src/lib/api.ts:18-26`; ningún otro módulo importa `@tauri-apps/api/core`.
- [x] `src/lib/selection.ts` puro (sin `document`/`window`); recibe `DOMRect` como parámetro.
- [x] `src/components/crop-mode.ts` único que toca DOM y listeners para crop.
- [x] Registrado en `generate_handler!` (`src-tauri/src/lib.rs:17-22`).
- [x] Sin estado global en backend; el frontend mantiene `lastLoaded`/`lastImageData`/`lastRenderedRect`.

## Convenciones (`docs/conventions.md`)
- [x] Archivos kebab-case: `crop-mode.ts`, `selection.ts`.
- [x] Rust 2021, `snake_case` (`crop_bytes`, `crop_image`), `PascalCase` (`CroppedBytes`, `CroppedImage`, `OutOfBounds`).
- [x] `AppError::OutOfBounds` struct variant con mensaje en español (`src-tauri/src/error.rs:19-29`).
- [x] Sin `unwrap`/`expect` en producción; solo en `#[cfg(test)] mod tests` (verificado).
- [x] TS strict, comillas dobles, punto y coma, sin `any`.
- [x] Sin `console.log` de debug; solo `console.error` en handlers de error de `main.ts` (acceptable surface error logging).
- [x] Sin `println!`/`dbg!`/`TODO`/`FIXME`.

## Verificación (`docs/verification.md`)
- [x] Tests unitarios `core::pixels::tests::crop_bytes_devuelve_region_pedida` (`src-tauri/src/core/pixels.rs:273-281`).
- [x] Tests integración `src-tauri/tests/crop_test.rs` (12 tests, todos verdes incluyendo overflow `u32` y cuadrante de píxeles).
- [x] Tests frontend `src/__tests__/selection.test.ts` (12 tests) + `src/__tests__/crop-mode.test.ts` (7 tests) verdes.
- [x] Fixtures generadas in-memory (`png_bytes_solid`, `png_quadrants`); ningún PNG/JPG en repo.
- [x] Smoke test manual documentado con casos Enter, Escape y selección vacía.

## Verificaciones ejecutables
- [x] `cargo check --manifest-path src-tauri/Cargo.toml` → verde (vía `init.sh`).
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` → 7 + 6 + 10 + 10 = 33 tests verdes.
- [x] `cargo clippy --all-targets -- -D warnings` → `Finished dev` sin warnings.
- [x] `npm test --silent` → 54 passed | 1 skipped, 9 archivos.
- [x] `npx tsc --noEmit` → solo errores preexistentes en `app_shell.acceptance.test.ts` (Node typings) y `resize-dialog.acceptance.test.ts:189` (narrowing); ningún error en archivos nuevos/modificados de esta feature (explícitamente no bloqueante según protocolo).
- [x] `./init.sh` → `[OK] Entorno listo`.

## Checklist específico de la feature
- [x] Usa `crop_imm` (no `crop`) → `src-tauri/src/core/pixels.rs:165`.
- [x] `checked_add` antes de comparar → `src-tauri/src/core/pixels.rs:138-153`.
- [x] `AppError::OutOfBounds` struct variant con 6 campos y mensaje español → `src-tauri/src/error.rs:19-29`.
- [x] `AppError::InvalidDimensions` reutilizado para 0x0/0xH/Wx0 → `src-tauri/src/core/pixels.rs:126-128`, tests 8-10 en `crop_test.rs`.
- [x] Struct `CroppedImage { width, height, format: "png", data }` → `src-tauri/src/commands/crop.rs:6-14`.
- [x] Enter confirma, Escape cancela → `src/components/crop-mode.ts:124-135`.
- [x] `lastRenderedRect` actualizado en cada `renderPreview` (open, resize, resizer.sync, crop.onConfirm/onCancel) → `src/main.ts:15, 79, 110, 143, 186, 189, 194`.
- [x] Sin dependencias nuevas (verificado en `Cargo.toml` y `package.json` — no requirieron cambios).
- [x] Cursor crosshair vía clase CSS `#editor.canvas-crop-mode` (`src/styles.css:65-67`) + inline (defense in depth).

## CHECKPOINTS.md
- C1: [x] arnés completo, `init.sh` verde.
- C2: [x] feature 6 en `in_progress` (única); tests asociados pasan.
- C3: [x] `core/pixels.rs` + `commands/crop.rs` previstos; `lib/selection.ts` (puro) y `components/crop-mode.ts` (DOM) respetan separación; sin deps nuevas; sin `console.log` debug.
- C4: [x] cada módulo nuevo tiene tests; tests Rust con fixtures in-memory; `cargo test` verde; smoke manual documentado.

## Notas / sugerencias (no bloqueantes)
1. `decodePngToImageData` (en `src/lib/decode.ts`) podría fallar tras un crop sobre imagen muy pequeña; el `catch` en `main.ts:187-190` ya recupera re-renderizando la última `lastImageData`. OK.
2. Riesgo 1 del research (conflicto `keydown` con otros componentes): aún sin mitigar; aceptable y documentado.
3. Riesgo 2 (resize del canvas durante modo crop invalida `RenderedRect`): no implementado el auto-cancel; aceptable porque ResizeObserver re-llamar `renderPreview` borra el overlay actual y el comportamiento degrada graciosamente (la selección posterior usa el rect actualizado al pulsar `mousedown`). Documentado como mejora futura.
