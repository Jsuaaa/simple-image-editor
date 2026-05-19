# Informe del implementer — Feature #6 `crop_image`

## Archivos modificados / creados

Creados:
- `src-tauri/src/commands/crop.rs`
- `src-tauri/tests/crop_test.rs`
- `src/lib/selection.ts`
- `src/components/crop-mode.ts`
- `src/__tests__/selection.test.ts`
- `src/__tests__/crop-mode.test.ts`

Modificados:
- `src-tauri/src/error.rs` (nueva variante struct `OutOfBounds`).
- `src-tauri/src/core/pixels.rs` (nuevo helper `crop_bytes` + struct `CroppedBytes` + test unitario).
- `src-tauri/src/commands/mod.rs` (`pub mod crop;`).
- `src-tauri/src/lib.rs` (re-export `crop_image, CroppedImage` + registro en `generate_handler!`).
- `src/lib/api.ts` (función `cropImage`).
- `src/lib/types.ts` (interface `CroppedImage`).
- `src/main.ts` (variable `lastRenderedRect`; actualización en cada `renderPreview`; `attachCropHandler`).
- `src/styles.css` (selector `#editor.canvas-crop-mode` con `cursor: crosshair`).

## Diseño

### Backend

- Nueva variante `AppError::OutOfBounds { x, y, width, height, img_width, img_height }`
  (struct variant) con mensaje en español:
  `"región fuera de la imagen: ({x},{y}) {width}x{height} en imagen {img_width}x{img_height}"`.
- `core::pixels::crop_bytes(bytes, x, y, width, height) -> Result<CroppedBytes, AppError>`
  valida: `width == 0 || height == 0` → `InvalidDimensions`; `checked_add` para
  `x + width` y `y + height` (evita panic por overflow `u32`); compara `x_end > img_w
  || y_end > img_h` → `OutOfBounds`. Luego invoca `DynamicImage::crop_imm(x, y, w, h)`
  y re-encodea a PNG canónico.
- El comando `crop_image` en `commands/crop.rs` es una capa fina que envuelve
  `crop_bytes` y serializa `CroppedImage { width, height, format: "png", data }`.

### Frontend

- Módulo puro `src/lib/selection.ts` con cuatro funciones canónicas:
  - `toCanvasCoords(canvas, clientX, clientY, rect)`: viewport → coords del
    backing-store, escalando por `canvas.width / rect.width`.
  - `canvasToImage(point, rendered, imgW, imgH)`: coords canvas → coords
    imagen original usando el `RenderedRect` de `renderPreview`.
  - `normalizeRect(start, current)`: arrastre invertido → rect con dims
    positivas.
  - `clampRectToImage(rect, imgW, imgH)`: clamp a los bounds de la imagen.
- Componente `src/components/crop-mode.ts` con
  `activateCropMode(opts) -> dispose`. Estados `idle | drawing | done`. Listeners
  de mouse en el canvas; listener de teclado en `document` (Enter confirma,
  Escape cancela). Cada cambio re-renderiza la imagen con `renderPreview` y
  pinta encima un overlay azul semitransparente (`rgba(0,100,255,0.2)`) con
  borde blanco. El disposer restaura cursor y elimina todos los listeners.
- `src/main.ts`: nueva variable `lastRenderedRect: RenderedRect | null`. Se
  actualiza en `attachCanvasResizer.sync`, `attachOpenHandler`,
  `attachResizeHandler` y `attachCropHandler.onConfirm`. `attachCropHandler`
  activa/desactiva el modo crop al pulsar `btn-crop` y, tras confirmar, invoca
  `cropImage(...)`, decodifica el resultado y vuelve a renderizar.

### Signaturas finales

```rust
// src-tauri/src/error.rs
AppError::OutOfBounds {
    x: u32, y: u32, width: u32, height: u32, img_width: u32, img_height: u32
}

// src-tauri/src/core/pixels.rs
pub struct CroppedBytes { pub width: u32, pub height: u32, pub data: Vec<u8> }
pub fn crop_bytes(bytes: &[u8], x: u32, y: u32, width: u32, height: u32)
    -> Result<CroppedBytes, AppError>;

// src-tauri/src/commands/crop.rs
pub struct CroppedImage { pub width: u32, pub height: u32, pub format: String, pub data: Vec<u8> }
#[tauri::command]
pub fn crop_image(data: Vec<u8>, x: u32, y: u32, width: u32, height: u32)
    -> Result<CroppedImage, AppError>;
```

```ts
// src/lib/selection.ts
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }
export function toCanvasCoords(
    canvas: HTMLCanvasElement, clientX: number, clientY: number, rect: DOMRect): Point;
export function canvasToImage(
    point: Point, rendered: RenderedRect, imgW: number, imgH: number): Point;
export function normalizeRect(start: Point, current: Point): Rect;
export function clampRectToImage(rect: Rect, imgW: number, imgH: number): Rect;

// src/components/crop-mode.ts
export interface CropModeOptions {
    canvas: HTMLCanvasElement;
    imageData: ImageData;
    rendered: RenderedRect;
    imgWidth: number;
    imgHeight: number;
    onConfirm: (rectImageCoords: Rect) => void;
    onCancel: () => void;
}
export function activateCropMode(opts: CropModeOptions): () => void;

// src/lib/api.ts
export async function cropImage(
    data: Uint8Array, x: number, y: number, width: number, height: number,
): Promise<CroppedImage>;
```

## Tests

### Rust (12 nuevos integration + 1 unit)

`src-tauri/tests/crop_test.rs`:
1. `test_crop_devuelve_dimensiones_correctas` — happy path 30x40.
2. `test_crop_mitad_superior_completo` — 100x100 → crop(0,0,100,50).
3. `test_crop_border_aligned_esquina_inferior_derecha` — `x + w == img_w`
   debe ser válido.
4. `test_crop_preserva_pixeles_del_cuadrante_correcto` — fixture quadrants,
   cuadrante verde verificado pixel-a-pixel.
5. `test_crop_rechaza_fuera_de_bounds_eje_x`.
6. `test_crop_rechaza_fuera_de_bounds_eje_y`.
7. `test_crop_rechaza_inicio_fuera_de_imagen` — `x == img_w`.
8. `test_crop_rechaza_0x0` → `InvalidDimensions(0,0)`.
9. `test_crop_rechaza_ancho_cero` → `InvalidDimensions(0,10)`.
10. `test_crop_rechaza_alto_cero` → `InvalidDimensions(10,0)`.
11. `test_crop_rechaza_bytes_no_imagen` → `UnsupportedFormat`.
12. `test_crop_protege_contra_overflow_u32` — `checked_add` evita panic.

Unit test en `core::pixels::tests`:
- `crop_bytes_devuelve_region_pedida`.

### Frontend

`src/__tests__/selection.test.ts` (12 tests, todos verdes):
- `toCanvasCoords`: escala correcta; DOMRect 0x0 devuelve {0,0}.
- `canvasToImage`: centro, origen, esquina inferior-derecha, rendered vacío.
- `normalizeRect`: arrastre invertido y directo.
- `clampRectToImage`: dentro de bounds, excede derecha, completamente fuera,
  origen negativo.

`src/__tests__/crop-mode.test.ts` (7 tests, todos verdes):
- mouse + Enter → `onConfirm` con `{x:10,y:10,w:50,h:30}`.
- Escape → `onCancel`, no `onConfirm`.
- Cursor `crosshair` aplicado al activar.
- Disposer restaura cursor y elimina listeners de teclado.
- Arrastre invertido normaliza al backend.
- Rect que excede bounds es clampeado.
- Enter con selección vacía equivale a cancel.

## Output de las verificaciones

1. `cargo check --manifest-path src-tauri/Cargo.toml` → `Finished dev` sin
   errores ni warnings.
2. `cargo test --manifest-path src-tauri/Cargo.toml` → todas las suites
   verdes (incluye 12 nuevos crop tests integration + 1 unit).
3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
   -- -D warnings` → `Finished dev` sin warnings.
4. `npm test --silent` → 54 passed | 1 skipped (8 archivos: smoke, preview,
   preview.acceptance, resize-dialog, resize-dialog.acceptance, toolbar,
   app_shell.acceptance, selection, crop-mode).
5. `npx tsc --noEmit` → solo errores preexistentes en
   `app_shell.acceptance.test.ts` (Node typings ausentes) y un narrowing en
   `resize-dialog.acceptance.test.ts`. Ningún error en archivos nuevos o
   modificados de esta feature.
6. `./init.sh` → `[OK] Entorno listo. Puedes empezar a trabajar.`

## Smoke test manual

1. `npm run tauri:dev`.
2. Click en "Abrir", seleccionar una imagen PNG / JPG / WebP (por ejemplo
   1920x1080).
3. La imagen aparece centrada en el canvas.
4. Click en "Recortar".
5. **Esperado:** el cursor cambia a `crosshair` sobre el canvas.
6. Arrastrar desde la esquina superior izquierda hasta aproximadamente la
   mitad vertical (rectángulo que cubra la mitad superior de la imagen).
7. **Esperado:** durante el drag se ve un overlay azul semitransparente con
   borde blanco siguiendo el cursor.
8. Soltar el botón del ratón.
9. Pulsar Enter.
10. **Esperado:** el preview se actualiza mostrando solo la mitad superior
    recortada. El cursor vuelve al default.
11. Click en "Recortar" otra vez.
12. Arrastrar cualquier rectángulo.
13. Pulsar Escape.
14. **Esperado:** el preview no cambia respecto al paso 10. El cursor vuelve
    al default.
15. (Edge case) Click "Recortar" → click sin arrastrar → pulsar Enter.
    **Esperado:** no pasa nada (selección vacía equivale a cancel); el preview
    sigue igual.

## Estado final en `feature_list.json`

Feature #6 `crop_image` → `status: "in_progress"` (esperando review).
