# Review — feature #9 `export_image`

**Veredicto:** APPROVED

## Criterios de aceptación

- [x] **(1) `src-tauri/src/commands/export.rs` con `#[tauri::command] export_image(data, format, quality, path)`** → presente en `src-tauri/src/commands/export.rs:19-35`. Signatura incluye `force: Option<bool>` adicional (documentado y justificado en `research §1`). Registrado en `src-tauri/src/lib.rs:8` y `lib.rs:20-28`.
- [x] **(2) Formatos PNG (sin calidad), JPG (1-100), WebP (1-100)** → `resolve_quality` en `export.rs:73-82` aplica reglas; PNG ignora silenciosamente, JPG/WebP rechazan fuera de rango. WebP lossy con calidad real vía crate `webp` (no lossless del crate `image`).
- [x] **(3) Si `path` existe → error sin sobrescribir; reintento con `force=true`** → `export.rs:52-54` valida `Path::exists()` antes de `fs::write`. Frontend implementa el flujo de confirmación en `src/main.ts:313-326`.
- [x] **(4) Tests Rust cubren PNG, JPG q=80, error path existe, error calidad fuera rango** → `src-tauri/tests/export_test.rs:55-92` (PNG y JPG q=80), `:109-128` (path existe), `:149-182` (calidad 0 y 101).
- [x] **(5) Frontend conecta file save dialog al botón Exportar** → `src/main.ts:287-328` (`attachExportHandler`) usa `save()` de `@tauri-apps/plugin-dialog` con filtros PNG/JPEG/WebP.

## Arquitectura (`docs/architecture.md`)

- [x] `commands/export.rs` es la frontera Tauri: valida (normalize_format/resolve_quality), llama a `core::pixels::encode_with_format`, hace IO con `fs::write` (`export.rs:6, 9, 56`).
- [x] `core::pixels::encode_with_format` es pura: sin `tauri::`, sin `std::fs` (`pixels.rs:1-126`). Importa solo `image`, `webp` y `crate::error`.
- [x] `AppError` unificado con dos variantes nuevas (`error.rs:40-44`).
- [x] Dependencia nueva `webp = "0.3"` justificada en `progress/research_export_image.md §2.3, §14`. Resuelta como **`0.3.1`** en `Cargo.lock` (verificado: `name = "webp"` `version = "0.3.1"`). Es la única dep nueva; ningún npm package nuevo.
- [x] Frontend respeta capas: `lib/api.ts` única vía a `invoke`, `lib/export.ts` helpers puros, `main.ts` cablea DOM.
- [x] `spawn_blocking` para el encode CPU-bound (`export.rs:30-34`), patrón ya establecido por `remove_bg` y `shape_mask`.

## Convenciones (`docs/conventions.md`)

- [x] Rust: snake_case módulo/funciones, PascalCase tipos, `//!` doc en cabecera (`export.rs:1`), imports stdlib→externos→locales (`export.rs:6-10`).
- [x] Mensajes de error en español: `"el archivo ya existe: {0}"` (`error.rs:40-41`), `"calidad fuera de rango (1-100): {0}"` (`error.rs:43-44`).
- [x] `Result<T, AppError>` en públicos; sin `unwrap()`/`expect()` en producción.
- [x] TS: comillas dobles, punto y coma, kebab-case archivos, IDs DOM en kebab-case (`btn-export`).
- [x] Sin `println!`/`dbg!`/`console.log` de debug en archivos nuevos/modificados de export (grep verificado). Los `console.error` que hay son manejo de errores legítimo, alineado con el patrón ya existente en otros handlers.

## Verificación (`docs/verification.md`)

- [x] **Nivel 1 — unitarios Rust**: 4 nuevos en `core/pixels.rs:577-624` + 6 en `commands/export.rs:84-137`.
- [x] **Nivel 2 — integración Rust**: 14 tests en `src-tauri/tests/export_test.rs` con `tempfile::TempDir`, fixtures in-memory con `image`.
- [x] **Nivel 3 — tests frontend**: `src/__tests__/export.test.ts` (9 tests) sobre helpers puros `inferExportFormat` e `isAlreadyExistsError`.
- [x] **Nivel 4 — smoke test manual**: documentado en `progress/impl_export_image.md:261-279`.

### Verificaciones ejecutables

- [x] `cargo check` (a través de `cargo test`/`cargo clippy`) → OK.
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` → 10 + 12 + 14 + 0 = **36 tests verdes** (verificado en `./init.sh`).
- [x] `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` → **0 warnings** (verificado, "Finished `dev` profile").
- [x] `npm test --silent` → **109 passed | 1 skipped** (15 archivos).
- [x] `./init.sh` → **`[OK] Entorno listo. Puedes empezar a trabajar.`** (verificado en sesión actual).

## Checklist específico de la feature

- [x] **Signatura**: `async fn export_image(data, format, quality: Option<u8>, path, force: Option<bool>)`. Usa `tauri::async_runtime::spawn_blocking`. `force: Option<bool>` (no `bool + serde(default)`) por robustez (research §1 párrafo final).
- [x] **`ExportInfo { path, bytes_written }`** con `#[serde(rename_all = "camelCase")]` → `bytesWritten` al frontend (`export.rs:12-17`).
- [x] **Encode**:
  - PNG lossless vía `encode_to_png` (`pixels.rs:106`).
  - JPG vía `JpegEncoder::new_with_quality` + `write_with_encoder`, con `flatten_alpha_on_white` antes (`pixels.rs:107-116, 128-143`).
  - WebP vía `webp::Encoder::from_rgba(...).encode(q)` lossy (`pixels.rs:117-125`).
- [x] **Validación de calidad**: PNG → `None` siempre; JPG/WebP `None` → `Some(85)`, `1..=100` ok, fuera → `AppError::InvalidQuality(q)` (`export.rs:73-82`).
- [x] **Case-insensitive format**: `to_ascii_lowercase`, acepta `"png"`, `"PNG"`, `"jpg"`, `"jpeg"`, `"JPEG"`, `"WebP"` (`export.rs:64-71`). Verificado por `test_export_format_case_insensitive`.
- [x] **No sobrescribir**: `Path::exists()` previo + `force.unwrap_or(false) == false` → `AppError::FileAlreadyExists(path)` con mensaje español (`export.rs:52-54`).
- [x] **Capa pura**: `encode_with_format` en `core::pixels` no usa `tauri` ni `std::fs`.
- [x] **`AppError::FileAlreadyExists(String)`** y **`InvalidQuality(u8)`** con los mensajes literales del checklist (`error.rs:40-44`).
- [x] **Frontend `api.ts`/`types.ts`/`main.ts`** todos cableados; helpers puros extraídos a `lib/export.ts` para testabilidad.
- [x] **Capability**: `default.json` mantiene `["core:default", "dialog:default"]` sin cambios. `dialog:default` cubre `save()`.
- [x] **Tests**: 14 integración + 4 unitarios pixels + 6 unitarios export = 24 backend; 9 frontend. Cubren los 4 criterios literales + case-insensitive + force=true + bytes corruptos + dir padre inexistente + alpha-sobre-blanco + bytes_written coincide con disco.
- [x] **Sin dependencias frontend nuevas**; **única dep Rust nueva**: `webp = "0.3"` resuelta a `0.3.1`.
- [x] **Smoke test manual** documentado.

## CHECKPOINTS.md

- C1: [x] arnés completo, `./init.sh` exit 0.
- C2: [x] solo feature #9 en `in_progress`. Tests de features `done` siguen verdes.
- C3: [x] arquitectura respetada (lib pura vs commands con IO), dependencia `webp` justificada en research, sin `println!`/`console.log` de debug en archivos nuevos.
- C4: [x] todos los módulos nuevos con tests, `tempfile::TempDir` usado, > 0 tests verdes.
- C5: [x] N/A (el cierre de sesión lo gestiona el leader; este review no genera basura).

## Notas (no bloqueantes)

- Sugerencia: el helper `flatten_alpha_on_white` podría aprovechar `rayon` (ya en features de `image`) para imágenes grandes; no es un requisito del acceptance, solo una mejora futura.
- Sugerencia: añadir un test integración que verifique que `bytesWritten` se serializa en camelCase (hoy se valida el `bytes_written` Rust, pero el contrato frontend está cubierto solo por inspección de `types.ts`). No bloqueante.
- Implementer y reviewer NO detectan tests contradictorios (no existe `progress/test_export_image.md`; no se lanzó tester independiente).

