# Review — feature #7 `remove_background`

**Veredicto:** APROBADO

## Criterios de aceptación (feature_list.json #7)

- [x] **C1 — `commands/remove_bg.rs` con `#[tauri::command] remove_background(data)`**
  → `src-tauri/src/commands/remove_bg.rs:17-33` declara
  `#[tauri::command] pub async fn remove_background(data: Vec<u8>) -> Result<TransparentImage, AppError>`.
- [x] **C2 — Elección manual vs crate justificada en
  `progress/research_remove_background.md`** → archivo existe con el nombre
  exacto (47 677 bytes, sec. 1.1–1.3 con comparación tabular de `rembg-rs`,
  `rmbg`, `outline-core`, `rust-background-removal`, `background_remover`;
  recomendación final §1.3 con 6 razones, descarta crate ML por bundle ~200 MB,
  ONNX runtime nativo y licencias).
- [x] **C3 — Resultado es PNG con canal alpha** → `remove_background_bytes`
  termina en `encode_to_png(&DynamicImage::ImageRgba8(rgba))` (`pixels.rs:199`)
  y `TransparentImage.format = "png"` (`remove_bg.rs:27`). Verificado por
  `test_remove_bg_output_es_png_aunque_entrada_sea_jpg` con firma PNG
  (`remove_bg_test.rs:236`).
- [x] **C4 — Tests Rust con fondo blanco + objeto rojo → píxeles blancos
  pasan a `alpha=0`** → `test_remove_bg_fondo_blanco_objeto_rojo_centrado`
  (`remove_bg_test.rs:82-110`) cubre el caso literal con assertions sobre
  esquinas (`[3]==0`) y centro del objeto (`[3]==255, rojo preservado`).
- [x] **C5 — Spinner en frontend mientras dura la operación** →
  `src/components/spinner.ts` + handler `attachRemoveBgHandler`
  (`src/main.ts:202-234`) muestra spinner con label "Quitando fondo…",
  deshabilita toolbar y limpia en `finally`.
- [x] **C6 — Tablero de ajedrez de fondo** → `.app-canvas-area` con
  `repeating-conic-gradient(#2b2b2b 0% 25%, #3a3a3a 0% 50%) 50% / 20px 20px`
  (`src/styles.css:56-58`); aplicado siempre (visible donde `alpha < 1`).

## Arquitectura (`docs/architecture.md`)

- [x] `commands/remove_bg.rs` valida + delega a `core/`, sin lógica de píxeles
  (`remove_bg.rs:22-32`). `core/pixels.rs:190-202` puro, ningún `use tauri::`.
- [x] `core::pixels::remove_background_bytes` reusa `decode_with_format` y
  `encode_to_png` existentes; helpers privados `sample_background_median`,
  `flood_fill_from_borders`, `try_seed`, `pixel_matches_background`,
  `median`, `FloodCtx` (`pixels.rs:204-326`).
- [x] Sin estado global; `data: Vec<u8>` se mueve dentro del `spawn_blocking`
  (`remove_bg.rs:22`).
- [x] Async + `tauri::async_runtime::spawn_blocking` para no bloquear el event
  loop (`remove_bg.rs:22-32`); el doble `?` final encadena `JoinError` y
  `AppError`.
- [x] Performance: el flood fill es CPU-bound, > 5 s aceptable; spinner
  informativo presente.

## Convenciones (`docs/conventions.md`)

- [x] Rust 2021, `cargo clippy --all-targets -- -D warnings` verde.
- [x] Sin `unwrap`/`expect` en producción: todas las apariciones (line 339,
  345, 351, 364, 373, 379, 384, 393, 402, 405, 413, 421, 428, 431, 457, 473,
  477, 489 de `pixels.rs`) están dentro de `#[cfg(test)] mod tests` o tests
  de integración.
- [x] Mensajes de error en español (`"spawn_blocking falló: {e}"`,
  `"formato desconocido"`, `"imagen vacía"`).
- [x] Naming: `remove_bg.rs` (snake_case Rust), `spinner.ts` (kebab para
  archivo single-word es aceptable). `id="btn-remove-bg"` kebab-case.
  `BG_TOLERANCE` UPPER_SNAKE. `TransparentImage` PascalCase.
  `remove_background` snake_case.
- [x] Comentarios solo cuando explican un por qué no obvio (ver `pixels.rs:11-13`,
  `:282-283` o `remove_bg.rs:19-21`).
- [x] TS strict, `Uint8Array` tipado correctamente, label "png" literal en
  `TransparentImage`.
- [x] Imports ordenados (stdlib, externos, locales). `pixels.rs:3-9`,
  `remove_bg.rs:4-5`, `remove_bg_test.rs:10-14`.

## Verificación (`docs/verification.md`)

- [x] **`cargo check`**: OK.
- [x] **`cargo test`**: 87 tests verdes (2 nuevos en `pixels::tests`, 9 en
  `remove_bg_test.rs`, +12 frontend específicos del spinner).
- [x] **`cargo clippy --all-targets -- -D warnings`**: OK (sin warnings,
  ejecutado en esta review: `Finished dev profile`).
- [x] **`npm test`**: 72 passed | 1 skipped (preexistente).
- [x] **`./init.sh`**: `[OK] Entorno listo. Puedes empezar a trabajar.`
  ejecutado ahora.
- [x] Fixtures in-memory con `ImageBuffer::from_fn` + `DynamicImage::write_to`
  (patrón canónico); ningún PNG/JPG committeado.
- [x] Smoke test manual documentado en
  `progress/impl_remove_background.md:195-213` con 7 pasos y 2 edge cases.

## Checklist personalizado del prompt

1. [x] Criterios de aceptación 1-6 (ver arriba).
2. [x] API backend `async fn remove_background(data: Vec<u8>) -> Result<TransparentImage, AppError>`
   con `spawn_blocking` (`remove_bg.rs:17-33`).
3. [x] Algoritmo: mediana RGB de perímetro (`sample_background_median`,
   `pixels.rs:204-241`), tolerancia Chebyshev `BG_TOLERANCE = 32`
   (`pixels.rs:14`), flood fill BFS 4-conectividad con `VecDeque` desde
   bordes (`flood_fill_from_borders`, `pixels.rs:255-301`), preserva RGB y
   solo modifica alpha (`pixels.rs:284` setea `[3] = 0`).
4. [x] Capa: `core::pixels::remove_background_bytes` puro, sin imports
   `tauri::` (`pixels.rs:1-9`). Comando orquesta + `spawn_blocking`.
5. [x] `TransparentImage { width, height, format, data }` con `format = "png"`
   (`remove_bg.rs:7-15`).
6. [x] `AppError` sin variantes nuevas (`src-tauri/src/error.rs:5-36`
   inalterado). Mapea a `UnsupportedFormat`, `Internal`.
7. [x] `showSpinner(target) -> () => void` con disposer idempotente
   (`spinner.ts:7-31`). Overlay `position: absolute; inset: 0`
   (`styles.css:68-77`). Toolbar deshabilitada y restaurada en `finally`
   (`main.ts:210-232`).
8. [x] Tablero ajedrez vía `repeating-conic-gradient` siempre activo
   (`styles.css:56-58`).
9. [x] `attachRemoveBgHandler` valida `lastLoaded != null` (`main.ts:207`),
   muestra spinner, await, re-decodifica, re-renderiza, oculta en `finally`
   (`main.ts:206-233`). Sin `console.log` de debug (solo `console.error`
   en catch, patrón consistente con los otros handlers).
10. [x] Naming kebab/snake correcto. `btn-remove-bg` kebab.
11. [x] Sin dependencias nuevas (research lo exigió). `src-tauri/Cargo.toml`
    no cambia.
12. [x] Tests del implementer: `remove_bg_test.rs` con 9 tests (≥ 5
    requeridos), incluyendo el del criterio. `spinner.test.ts` con 7 tests.
13. [x] Verificaciones ejecutables (ver sección anterior).
14. [x] Smoke test manual documentado.
15. [x] CHECKPOINTS C1-C4 aplicables verificados (ver siguiente sección).

## CHECKPOINTS.md

- C1 — Arnés completo: [x] init.sh termina con exit 0 ahora mismo.
- C2 — Estado coherente: [x] feature 7 sigue `in_progress` (correcto, el
  implementer la pondrá `done` tras esta aprobación). Resto coherente.
- C3 — Código respeta arquitectura: [x] no hay módulos nuevos fuera del
  layout. No hay `console.log` ni `println!`/`dbg!` añadidos. Sin
  dependencias nuevas. Sin fixtures de imagen committeados.
- C4 — Verificación real: [x] cada módulo nuevo tiene tests; cargo test
  verde con > 0; smoke test documentado.

## Notas y sugerencias (no bloquean)

- Sugerencia: la struct `FloodCtx` se recrea dentro del loop principal de
  `flood_fill_from_borders` (`pixels.rs:287`) en cada iteración del pop;
  como `img` es `&mut RgbaImage`, no se puede mantener el ctx como `&` durante
  la mutación de `[3]=0`. El compromiso es razonable (legible y sin coste
  medible) — no es crítica de aprobación.
- Sugerencia: `try_seed` recibe `&FloodCtx` con `img: &'a RgbaImage`; el
  closure de seed y el de expansión no comparten el mismo ctx (uno se crea
  en el bloque inicial y otro en el loop). Funcional, pero anota la
  duplicación. No bloqueante.
- Sugerencia: en `main.ts:226` se usa `console.error("Error quitando fondo:",
  e)`. Es consistente con los handlers de open/resize/crop existentes en el
  mismo archivo; el CHECKPOINT C3 prohíbe `console.log` de debug, no
  `console.error` de error real. Aprobado.
- Sin tester file independiente (`progress/test_remove_background.md` no
  existe). El prompt del reviewer dice "**si existe**" → no es bloqueante,
  pero conviene anotarlo. Los tests del implementer cubren el caso del
  criterio con suficiencia (9 tests de integración + 2 unitarios).

## Resumen

Todos los criterios de aceptación de feature #7 verificables se cumplen.
Research existe con el nombre exacto requerido y justifica con detalle la
elección manual vs crate. Backend implementado en la capa correcta
(`core::pixels`), comando `async` + `spawn_blocking` para no bloquear el
event loop. Frontend con spinner, toolbar deshabilitada, tablero de ajedrez
en CSS. 9 tests de integración + 2 unitarios + 7 frontend, todos verdes.
`./init.sh` verde en esta review. Sin dependencias nuevas, sin `unwrap` en
producción, sin debug logs.

**APROBADO** — el implementer puede mover feature #7 a `status: "done"`.
