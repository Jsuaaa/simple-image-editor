# Review — feature #3 `image_load`

**Veredicto:** APROBADO

## Criterios de aceptación (feature_list.json #3)

1. **PASA** — `src-tauri/src/commands/image_load.rs:23-49` define `#[tauri::command] pub fn load_image(path: String) -> Result<LoadedImage, AppError>`.
2. **PASA** — Struct `LoadedImage { width: u32, height: u32, format: String, data: Vec<u8> }` con `derive(serde::Serialize)` en `src-tauri/src/commands/image_load.rs:12-21`.
3. **PASA** — PNG/JPG/WebP soportados; `classify_format` en `src-tauri/src/core/pixels.rs:50-59` mapea explícitamente `Png → "png"`, `Jpeg → "jpg"`, `WebP → "webp"`; rechaza el resto con `UnsupportedFormat`.
4. **PASA** — Validación >50 MiB con `fs::metadata().len()` antes de leer (`src-tauri/src/commands/image_load.rs:27-32` + `core/pixels.rs:11,21-26`); error `ImageTooLarge(actual, max)`.
5. **PASA** — `src-tauri/tests/image_load_test.rs` cubre PNG, JPG, WebP, archivo inexistente, formato no soportado y el caso adicional >50 MiB (6 tests, todos verdes).
6. **PASA** — Los tests usan `tempfile::TempDir` y fixtures in-memory generados con el crate `image` (`red_png_bytes`, `red_jpg_bytes`, `red_webp_bytes` en `tests/image_load_test.rs:16-41`). No hay binarios commiteados.

## Dependencias añadidas

- **PASA** `image = "=0.25.6"` con `default-features = false, features = ["png","jpeg","webp","rayon"]` (Cargo.toml:27) — pin exacto como pedía el research.
- **PASA** `tempfile = "3.27.0"` en `[dev-dependencies]` (Cargo.toml:31).
- **PASA** `tauri-plugin-dialog = "2"` en `[dependencies]` (Cargo.toml:28).
- **PASA** `@tauri-apps/plugin-dialog ^2.7.1` en `package.json:25` (en `dependencies`, correcto al ser runtime).
- **PASA** Bump MSRV `1.77 → 1.77.2` justificado in-line (Cargo.toml:5-8); es una patch version, no salto mayor; `cargo check` sigue verde.

## Capa backend correcta

- **PASA** El comando solo orquesta: valida path → llama `ensure_size_within_limit` → `decode_with_format` → `classify_format` → `encode_to_png` → serializa. Toda la lógica pura vive en `core/pixels.rs`.
- **PASA** `core/pixels.rs` no importa `tauri::` (solo `std::io`, `image::`, `crate::error`). Cumple `docs/architecture.md` §"Reglas de capa".
- **PASA** El IO de archivo vive en `commands/`, no en `core/`.

## Manejo de errores

- **PASA** `AppError` ampliado con `FileNotFound`, `UnsupportedFormat`, `ImageTooLarge(u64, u64)`, `Io` (`src-tauri/src/error.rs:6-21`).
- **PASA** Sin `unwrap()`/`expect()` en producción (solo en tests/fixtures, donde `conventions.md` los permite).
- **PASA** Mensajes en español ("archivo no encontrado", "formato no soportado", "imagen demasiado grande", "error de IO").
- **PASA** Mapeo correcto de `io::ErrorKind::NotFound → FileNotFound`, resto a `Io` (`commands/image_load.rs:27-37`).

## Bytes devueltos

- **PASA** Re-encoded a PNG canónico vía `encode_to_png` (`core/pixels.rs:61-67`). El test `test_load_jpg_valido_devuelve_format_jpg` confirma que tras cargar un JPG, `result.data` se puede `image::load_from_memory(...)` (es decir, es PNG válido). La firma PNG (`[0x89, 0x50, 0x4E, 0x47]`) está implícitamente garantizada por `ImageFormat::Png` en `DynamicImage::write_to`.

## `format` devuelto

- **PASA** Strings `"png" | "jpg" | "webp"` (no `"jpeg"`); `core/pixels.rs:50-59` con match explícito. Test `classify_format_mapea_jpeg_a_jpg` lo blinda. Consistente con el contrato declarado en `src/lib/types.ts:1`.

## Validación >50 MiB

- **PASA** Hecha con `fs::metadata().len()` antes de leer el archivo (`commands/image_load.rs:27-32`). Constante `MAX_IMAGE_BYTES: u64 = 50 * 1024 * 1024` documentada en `core/pixels.rs:9-11`. El test `test_load_rechaza_archivos_mayores_de_50_mib` usa sparse `set_len` (instantáneo) — verifica que devuelve `ImageTooLarge(actual, max)` sin leer el contenido.

## Frontend

- **PASA** `src/lib/api.ts` expone `loadImage(path)` y es el único archivo que importa `@tauri-apps/api/core`. (Sugerencia/deuda: `docs/conventions.md:124` aún menciona `@tauri-apps/api/tauri` que es Tauri 1.x; el implementer correctamente usa `core` (Tauri 2.x). Anotada también en `impl_image_load.md` para que el leader abra una micro-feature de docs.)
- **PASA** `src/lib/types.ts` declara `LoadedImage` y `SupportedImageFormat`.
- **PASA** `src/main.ts:72-98` cablea `btn-open` para abrir el dialog y luego invocar `loadImage`. NO pinta el canvas (feature 4). Único `console.log` permitido es el del resultado de carga (autorizado por research §7); `console.error` en el `catch` también es razonable y no es debug ruidoso.
- **PASA** No hay `console.log` extra de debug en `src/` (`grep` confirmó únicamente la línea autorizada).

## Capability/Permiso del plugin dialog

- **PASA** `src-tauri/capabilities/default.json:6` incluye `"dialog:default"` en `permissions`. Suficiente para que `open()` funcione (incluye `allow-open`).

## Tests del implementer

- **PASA** `src-tauri/tests/image_load_test.rs` cubre los 4 casos del acceptance + WebP + >50 MiB (6 tests). Todos usan `tempfile::TempDir`. Generan fixtures in-memory con `image` (PNG, JPG y WebP con sus encoders correspondientes).
- Adicionalmente `core/pixels.rs:69-138` añade 7 tests unitarios al final del módulo (`#[cfg(test)] mod tests`), cumpliendo la convención de `docs/conventions.md` §"Tests Rust".

## Verificaciones ejecutables (todas en verde)

- **PASA** `cargo check --manifest-path src-tauri/Cargo.toml` → `Finished dev profile` en 1.43s, sin warnings.
- **PASA** `cargo test --manifest-path src-tauri/Cargo.toml` → **21 tests pasan** (7 unitarios pixels + 6 image_load + 6 bootstrap + 2 greet).
- **PASA** `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` → sin warnings.
- **PASA** `npm test --silent` → 9 passed, 1 skipped (sin regresiones).
- **PASA** `./init.sh` → `[OK] Entorno listo`.

## CHECKPOINTS aplicables

- **C1**: [x] arnés completo, init.sh verde.
- **C2**: [x] feature #3 sigue en `in_progress` (la transición a `done` la hace el implementer tras esta aprobación). Una única feature en in_progress.
- **C3**: [x] `src-tauri/src/` mantiene `main.rs`, `lib.rs`, `commands/{mod,greet,image_load}.rs`, `core/{mod,pixels}.rs`, `error.rs` — todos previstos en `docs/architecture.md` §"Capas del backend Rust". Sin crates huérfanos. Sin `println!`/`dbg!`. Sin imágenes binarias como fixture (el `icons/icon.png` de Tauri es runtime, no fixture).
- **C4**: [x] cada módulo de `src-tauri/src/` tiene tests; tests de filesystem usan `TempDir`; `cargo test` verde con >0 tests; smoke test manual cubierto por el `console.log` del frontend que el leader/usuario puede observar en `tauri:dev` cuando seleccione una imagen. No bloqueante: el smoke completo se materializará en feature 4 cuando se pinte el canvas.

## Sugerencias (no bloquean la aprobación)

1. Deuda documental: `docs/conventions.md:124` muestra `@tauri-apps/api/tauri` (Tauri 1.x) en su ejemplo de `api.ts`. El implementer hizo lo correcto usando `@tauri-apps/api/core` (Tauri 2.x). Apertura de micro-feature de docs recomendada.
2. `docs/verification.md` ya fue actualizado por el implementer para usar `ImageFormat` en lugar de `ImageOutputFormat` — cleanup autorizado y correcto.
3. Vulnerabilidades npm preexistentes del árbol de `vite/esbuild` (no introducidas por este feature) — anotadas en `impl_image_load.md` para futura micro-feature de seguridad.
4. No existe `progress/test_image_load.md` (no se ejecutó tester paralelo); para esta feature los 6 tests del implementer cubren todos los criterios y la cobertura cruzada se considera suficiente.

## Cambios requeridos

(Ninguno.)
