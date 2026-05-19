# Informe del implementer — Feature #3 `image_load`

## Archivos creados / modificados

### Backend Rust (`src-tauri/`)

- `src-tauri/Cargo.toml` — añadidas `image = "=0.25.6"` (default-features = false, features `png,jpeg,webp,rayon`) y `tauri-plugin-dialog = "2"` en `[dependencies]`; `tempfile = "3.27.0"` en `[dev-dependencies]`. **MSRV bumpeada `1.77` → `1.77.2`** (justificación abajo).
- `src-tauri/src/error.rs` — ampliado `AppError` con variantes `FileNotFound(String)`, `UnsupportedFormat(String)`, `ImageTooLarge(u64, u64)` e `Io(String)`. `Internal(String)` se mantiene.
- `src-tauri/src/core/mod.rs` — declara `pub mod pixels;`.
- `src-tauri/src/core/pixels.rs` — **nuevo**: funciones puras `ensure_size_within_limit`, `decode_with_format`, `classify_format`, `encode_to_png`; constante `MAX_IMAGE_BYTES`; struct interna `DecodedImage`. Tests unitarios (7) al final del archivo.
- `src-tauri/src/commands/mod.rs` — añadido `pub mod image_load;`.
- `src-tauri/src/commands/image_load.rs` — **nuevo**: `#[tauri::command] pub fn load_image(path: String) -> Result<LoadedImage, AppError>` + struct `LoadedImage`.
- `src-tauri/src/lib.rs` — registra `.plugin(tauri_plugin_dialog::init())`, añade `load_image` al `generate_handler!`, reexporta `commands::image_load::{load_image, LoadedImage}` para tests.
- `src-tauri/capabilities/default.json` — añadido `"dialog:default"` al array `permissions`.
- `src-tauri/tests/image_load_test.rs` — **nuevo**: 6 tests de integración (PNG válido, JPG válido, WebP válido, archivo inexistente, formato no soportado, archivo >50 MiB con sparse `set_len`).

### Frontend (`src/` + raíz)

- `package.json` — añadida `@tauri-apps/plugin-dialog@^2.7.1` en `[dependencies]` (no devDeps, ya que es runtime para la app).
- `package-lock.json` — actualizado por `npm install`.
- `src/lib/types.ts` — **nuevo**: `SupportedImageFormat`, `LoadedImage`.
- `src/lib/api.ts` — **nuevo**: `loadImage(path: string)` que invoca `"load_image"` con `{ path }`.
- `src/main.ts` — añadido `attachOpenHandler()` que abre el dialog (`@tauri-apps/plugin-dialog`), invoca `loadImage(selected)` y hace un `console.log` diagnóstico (autorizado por el research; no toca canvas — eso es feature 4).

### Documentación

- `docs/verification.md` — actualizados los dos snippets que usaban la API obsoleta `ImageOutputFormat` (válida en `image 0.24`) a `ImageFormat` (API 0.25). Cleanup autorizado por el leader.
- `progress/current.md` — bitácora del implementer y plan registrados al arranque.

## Decisiones

### Apegado al research

- Versión `image` pineada a `=0.25.6` con `default-features = false` y `features = ["png", "jpeg", "webp", "rayon"]`. Pin estricto (`=`) por MSRV-compat.
- API de decode: `ImageReader::new(Cursor::new(&bytes)).with_guessed_format()?.decode()?` con `reader.format()` antes de decodificar.
- Bytes devueltos: PNG canónico re-encodeado (Opción 2 del research).
- `format` devuelto: detectado del archivo **original** (`"png" | "jpg" | "webp"`), no del PNG canónico. Match explícito para mapear `Jpeg → "jpg"`.
- Validación de tamaño: `fs::metadata(path)?.len()` ANTES de leer; constante `MAX_IMAGE_BYTES: u64 = 50 * 1024 * 1024`.
- Diseño A: `load_image(path: String)` recibido del frontend; el dialog lo abre el frontend con `@tauri-apps/plugin-dialog`.
- Plugin de dialog registrado en `lib.rs` y capability `dialog:default` añadida.
- Test de >50 MiB usa sparse `OpenOptions::set_len(limit + 1)` (~instantáneo, no escribe páginas reales).

### Desviaciones respecto al research

- **MSRV `1.77` → `1.77.2`** (cambio mínimo, una patch version). Motivo: el último `tauri-plugin-dialog 2.7.1` requiere `rustc >= 1.77.2`; sin el bump, cargo resuelve a `2.0.0-rc.8`, una pre-release sin garantías de estabilidad. La diferencia (1.77.0 → 1.77.2) es trivial y la cubre cualquier toolchain estable moderno; no contradice la línea base de Tauri 2.11 ni la pin `image = =0.25.6`. Documentado in-line en `Cargo.toml` como comentario.
- **`@tauri-apps/plugin-dialog` queda en `dependencies` (no `devDependencies`)**: el research no especificaba ubicación, pero al ser runtime (lo carga el bundle en producción) lo correcto es `dependencies`. Es lo que hace `npm install` por defecto sin `--save-dev`.

### Cuestiones colaterales detectadas

- `npm install @tauri-apps/plugin-dialog@^2` reporta **5 vulnerabilidades moderadas** preexistentes (no introducidas por este plugin; el plugin sólo añade 2 packages). Provienen del árbol de `vite`/`esbuild` del bootstrap. **No bloqueante** según las reglas del research; lo anoto para que el leader decida si abrir una micro-feature de seguridad.
- `npx tsc --noEmit` reporta errores **preexistentes** en `src/__tests__/app_shell.acceptance.test.ts` (faltan `@types/node`, `@types/jsdom`). Ajenos a esta feature; Vitest los ignora porque usa transformaciones esbuild, así que `npm test` pasa. No bloqueante; reportable como cleanup.

## Snippet de la signatura final

```rust
// src-tauri/src/commands/image_load.rs

#[derive(Debug, serde::Serialize)]
pub struct LoadedImage {
    pub width: u32,
    pub height: u32,
    /// Formato detectado del archivo original: "png" | "jpg" | "webp".
    pub format: String,
    /// Bytes re-encodeados a PNG canónico para que el resto del pipeline
    /// trabaje siempre sobre el mismo formato sin pérdidas.
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn load_image(path: String) -> Result<LoadedImage, AppError> { ... }
```

## Resumen del test de >50 MiB

`test_load_rechaza_archivos_mayores_de_50_mib` crea un archivo en `TempDir` mediante `OpenOptions::new().write(true).create(true).truncate(true).open(path)` y aplica `set_len(50 MiB + 1)`. En APFS/ext4/NTFS modernos el resultado es un archivo "sparse" cuya longitud lógica reportada por `fs::metadata().len()` es `52_428_801`, pero que ocupa ~0 bytes reales en disco (no se escriben páginas). El comando `load_image` consulta primero `fs::metadata` y, al ver `52_428_801 > 52_428_800`, devuelve `AppError::ImageTooLarge(52_428_801, 52_428_800)` **sin leer el archivo**. El test extrae los dos `u64` de la variante y los compara contra el límite. Test ejecuta en < 5 ms.

## Salidas resumidas de las verificaciones

1. **`cargo check --manifest-path src-tauri/Cargo.toml`**
   ```
   Finished `dev` profile [unoptimized + debuginfo] target(s) in 1.18s
   ```
   Sin warnings ni errores.

2. **`cargo test --manifest-path src-tauri/Cargo.toml`**
   ```
   unittests src/lib.rs            -> 7 passed, 0 failed   (pixels)
   bootstrap_acceptance_test.rs    -> 6 passed, 0 failed
   greet_test.rs                   -> 2 passed, 0 failed
   image_load_test.rs              -> 6 passed, 0 failed
   ```
   Total: **21 tests verdes** (de los cuales 13 nuevos: 7 unitarios en `core::pixels` + 6 integración).

3. **`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`**
   ```
   Finished `dev` profile [unoptimized + debuginfo] target(s) in 7.83s
   ```
   Sin warnings.

4. **`npm test --silent`**
   ```
   Test Files  3 passed (3)
        Tests  9 passed | 1 skipped (10)
   ```
   Todos los tests frontend previos siguen verdes; no se añaden nuevos (la feature 3 no tiene módulos `lib/preview` que testear; `loadImage` y `LoadedImage` son envoltorios sin lógica testeable sin Tauri runtime).

5. **`./init.sh`**
   ```
   [OK]    python3 -> Python 3.13.12
   [OK]    cargo -> cargo 1.94.1
   [OK]    node -> v24.12.0
   [OK]    npm -> 11.6.2
   [OK]    todos los archivos base y agentes presentes
   [OK]    feature_list.json válido (10 features)
   [OK]    Tests de Rust pasan
   [OK]    Tests del frontend pasan
   [OK]    Entorno listo. Puedes empezar a trabajar.
   ```

## Estado final en `feature_list.json`

Feature #3 `image_load` → `status: "in_progress"` (a la espera del veredicto del `reviewer`).
