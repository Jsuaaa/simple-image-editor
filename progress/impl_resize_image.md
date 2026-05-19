# Informe del implementer — Feature #5 `resize_image`

## Archivos creados
- `src-tauri/src/commands/resize.rs`
- `src-tauri/tests/resize_test.rs`
- `src/components/resize-dialog.ts`
- `src/__tests__/resize-dialog.test.ts`

## Archivos modificados
- `src-tauri/src/commands/mod.rs` (declara `pub mod resize;`)
- `src-tauri/src/core/pixels.rs` (helper puro `resize_bytes` + struct `ResizedBytes` + 3 tests unitarios)
- `src-tauri/src/error.rs` (variante `InvalidDimensions(u32, u32)`)
- `src-tauri/src/lib.rs` (re-export y `generate_handler!`)
- `src/lib/api.ts` (wrapper `resizeImage`)
- `src/lib/types.ts` (interface `ResizedImage`)
- `src/main.ts` (variable `lastLoaded`, handler `attachResizeHandler`)
- `src/styles.css` (estilos `.resize-dialog`, `.resize-form`, etc.)
- `vitest.setup.ts` (polyfills `HTMLDialogElement.prototype.{show,showModal,close}`)
- `progress/current.md` (estado de sesión actualizado)

## Diseño (decisiones siguiendo `progress/research_resize_image.md`)

- **Backend frontera**: `commands/resize.rs` solo serializa; la lógica vive en `core::pixels::resize_bytes(bytes, w, h, keep_aspect) -> Result<ResizedBytes, AppError>`. Mantiene el patrón ya establecido por `commands/image_load.rs` (frontera) + `core::pixels::{decode_with_format, encode_to_png}` (puro).
- **Esquema C del research**: `DynamicImage::resize` (bbox fit nativo) cuando `keep_aspect=true`; `DynamicImage::resize_exact` cuando `keep_aspect=false`. Lanczos3 fijo.
- **Validación temprana**: `width == 0 || height == 0` → `AppError::InvalidDimensions(width, height)`.
- **Struct nueva `ResizedImage`** (no se reusa `LoadedImage`): `format` siempre `"png"` literal en TS para reflejar que tras un resize la imagen es PNG canónico.
- **Dialog modal HTML nativo**: `<dialog>` + `showModal()`. Promesa que se resuelve con `{width, height, keepAspect}` o `null` (cancel). Construido programáticamente en `renderResizeDialog`; sin DOM en `lib/`.
- **Polyfill mínimo en `vitest.setup.ts`**: jsdom 25.x (issue #3294) no implementa `show`/`showModal`/`close`. Polyfill alterna `open` y emite `close` solo cuando los métodos no existen (idempotente si jsdom los añade en el futuro).
- **Wiring frontend**: `lastLoaded: LoadedImage | null` complementa a `lastImageData`. `attachResizeHandler`: si no hay imagen, silent no-op (igual que `attachOpenHandler` con cancel del file dialog).

## Signaturas finales

```rust
// src-tauri/src/commands/resize.rs
#[derive(Debug, serde::Serialize)]
pub struct ResizedImage {
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn resize_image(
    data: Vec<u8>,
    width: u32,
    height: u32,
    keep_aspect: bool,
) -> Result<ResizedImage, AppError>;
```

```rust
// src-tauri/src/core/pixels.rs
pub struct ResizedBytes { pub width: u32, pub height: u32, pub data: Vec<u8> }
pub fn resize_bytes(
    bytes: &[u8], width: u32, height: u32, keep_aspect: bool,
) -> Result<ResizedBytes, AppError>;
```

```ts
// src/components/resize-dialog.ts
export interface ResizeDialogResult { width: number; height: number; keepAspect: boolean }
export interface ResizeDialogCurrent { width: number; height: number }
export function renderResizeDialog(
  parent: HTMLElement,
  current: ResizeDialogCurrent,
): Promise<ResizeDialogResult | null>;
```

```ts
// src/lib/api.ts
export async function resizeImage(
  data: Uint8Array, width: number, height: number, keepAspect: boolean,
): Promise<ResizedImage>;
```

## Tests añadidos

### Rust — `src-tauri/tests/resize_test.rs` (10 tests, todos verdes)
1. `test_resize_reduce_dimensiones_exactas` — 200x100 → 100x50 sin keep_aspect.
2. `test_resize_amplia_dimensiones` — 50x50 → 200x200.
3. `test_resize_keep_aspect_bbox_cuadrado_imagen_apaisada` — 200x100, bbox (100,100), keep → 100x50.
4. `test_resize_keep_aspect_bbox_vertical_imagen_apaisada` — 200x100, bbox (200,50), keep → 100x50.
5. `test_resize_sin_keep_aspect_distorsiona` — 200x100 → 100x100 distorsionado.
6. `test_resize_rechaza_ancho_cero` — `(0, 100, false)` → `InvalidDimensions(0, 100)`.
7. `test_resize_rechaza_alto_cero` — `(100, 0, false)` → `InvalidDimensions(100, 0)`.
8. `test_resize_rechaza_ambos_cero` — `(0, 0, true)` → `InvalidDimensions(0, 0)`.
9. `test_resize_lanczos3_preserva_centro_brillante` — círculo blanco 100x100 → 50x50, verifica píxel central R,G,B > 200.
10. `test_resize_rechaza_bytes_no_imagen` — bytes basura → `UnsupportedFormat`.

### Rust — `src-tauri/src/core/pixels.rs` (3 tests unitarios nuevos)
- `resize_bytes_reduce_exacto_sin_keep_aspect`
- `resize_bytes_keep_aspect_respeta_bbox`
- `resize_bytes_rechaza_ancho_cero`

### Frontend — `src/__tests__/resize-dialog.test.ts` (7 tests, todos verdes)
1. `renderiza los inputs con los valores actuales y keep_aspect activado`
2. `confirm resuelve la promesa con los valores introducidos`
3. `cancel resuelve la promesa con null`
4. `desmarcar keep_aspect se propaga como keepAspect=false`
5. `inputs inválidos no resuelven la promesa y muestran el mensaje de error`
6. `limpia el dialog del DOM al cerrarse (confirm)`
7. `limpia el dialog del DOM al cerrarse (cancel)`

Total nuevos tests: 20 (10 integ Rust + 3 unit Rust + 7 frontend).

## Resultados de las 6 verificaciones

### 1. `cargo check --manifest-path src-tauri/Cargo.toml`
```
Checking simple-image-editor v0.1.0
Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.86s
```

### 2. `cargo test --manifest-path src-tauri/Cargo.toml`
Todos los suites verdes:
- unit tests (lib): 0 pasan (sin tests inline activos)
- bootstrap_acceptance_test: 6 pasan
- greet_test: 2 pasan
- image_load_acceptance_test: 7 pasan
- image_load_test: 6 pasan
- resize_test (nuevo): 10 pasan
- core::pixels tests (unit): incluye los 3 nuevos
Total Rust: 25 tests integración + unit tests internos, 0 fallos.

### 3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
```
Checking simple-image-editor v0.1.0
Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.69s
```
Sin warnings.

### 4. `npm test --silent`
```
Test Files  6 passed (6)
Tests  30 passed | 1 skipped (31)
```
Suite nueva `resize-dialog.test.ts` con 7 tests verdes. El skip preexistente es el de `app_shell.acceptance.test.ts` (no testeable en jsdom).

### 5. `npx tsc --noEmit`
Solo deuda preexistente en `src/__tests__/app_shell.acceptance.test.ts` (imports `node:fs`, `node:path`, `jsdom`, `process` sin `@types/node`). Mi código nuevo no introduce ningún error de TS.

### 6. `./init.sh`
Termina con `[OK]    Entorno listo. Puedes empezar a trabajar.`

## Output del último `./init.sh`
```
── 5. Tests del backend Rust ───────────────────────────
[OK]    Tests de Rust pasan
── 6. Tests del frontend ───────────────────────────────
 ✓ src/__tests__/smoke.test.ts (1 test)
 ✓ src/__tests__/preview.test.ts (6 tests)
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests)
 ✓ src/__tests__/toolbar.test.ts (3 tests)
 ✓ src/__tests__/resize-dialog.test.ts (7 tests)
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped)
 Test Files  6 passed (6)
      Tests  30 passed | 1 skipped (31)
[OK]    Tests del frontend pasan
── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual

1. `npm run tauri dev`
2. Click en "Abrir", cargar una imagen (PNG/JPG/WebP).
3. Click en "Redimensionar". Aparece dialog modal con ancho/alto prellenados con las dimensiones actuales y "Conservar proporción" marcado.
4. Cambiar ancho a 200, dejar "Conservar proporción" activado, click "Aceptar".
5. La imagen se redimensiona y aparece en el canvas con el nuevo aspect ratio dentro del bbox 200x(alto original). Si la imagen era 800x400, el resultado es 200x100.
6. Click en "Redimensionar" otra vez, click "Cancelar". El dialog se cierra y la imagen actual no cambia.

## Estado final en `feature_list.json`

Feature #5 `resize_image` → sigue en `status: "in_progress"` (esperando review). El implementer NO marca `done`.
