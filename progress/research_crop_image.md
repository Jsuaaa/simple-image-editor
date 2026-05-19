# Research — crop_image (feature #6)

**Pregunta del leader:** Cerrar 11 decisiones técnicas para implementar la
feature `crop_image` (id=6): API de crop en `image 0.25.6`, signatura del
comando, variante `OutOfBounds` en `AppError`, validación con overflow
seguro, forma de los bytes devueltos, batería de tests Rust, mecánica del
modo selección en el canvas (coordenadas viewport→canvas→imagen, estado,
overlay, confirmación), estructura de archivos frontend, tests del módulo
de selección, smoke test manual, dependencias nuevas y anti-patrones.

## Contexto

- Feature relacionada: #6 `crop_image` (status `in_progress`).
- Criterios de aceptación:
  - Click "Recortar" → cursor entra en modo selección; arrastrar pinta
    rectángulo de selección.
  - Confirmar invoca `crop_image(data, x, y, width, height)` en backend.
  - Backend valida bounds; si no caben → error.
  - `src-tauri/src/commands/crop.rs` implementa el comando.
  - Tests Rust cubren: recorte válido, fuera de bounds, recorte 0x0.
  - Smoke test manual documentado.
- Estado actual del repo (relevante para esta feature):
  - `image=0.25.6` con `png,jpeg,webp,rayon` (`src-tauri/Cargo.toml`).
  - `core::pixels::{decode_with_format, encode_to_png}` reusables; ambos
    devuelven `AppError` con los mapeos correctos.
  - `AppError` incluye `FileNotFound`, `UnsupportedFormat`,
    `ImageTooLarge`, `InvalidDimensions(u32, u32)`, `Io`, `Internal`. **No**
    existe `OutOfBounds`; hay que añadirla.
  - `renderPreview(canvas, imageData) → RenderedRect { x, y, width, height }`
    ya devuelve la transformación preview→canvas exacta (los offsets y
    tamaños tras el "fit" con `Math.min(canvasW/imgW, canvasH/imgH, 1)`).
    `RenderedRect` es la pieza canónica para mapear coords canvas→imagen.
  - `lastImageData: ImageData | null` y `lastLoaded: LoadedImage | null` ya
    existen en `src/main.ts`. **NO** hay `lastRenderedRect`; añadir uno y
    actualizarlo en cada `renderPreview` (tanto en open como en resize).
  - `vitest.setup.ts` polyfilla `ImageData` y `HTMLDialogElement`. **No**
    polyfilla `getBoundingClientRect` (jsdom lo devuelve 0x0 a (0,0) por
    defecto); los tests del módulo `selection` no necesitan
    `getBoundingClientRect` si usamos los valores ya devueltos por
    `getClientRects()` mockeable, pero para no depender de jsdom internals
    los tests pasan un `DOMRect` artificial al puro `toCanvasCoords`.
  - `<canvas id="editor">` ya se sincroniza vía `ResizeObserver`.
- Restricciones de `docs/architecture.md`: `commands/` valida input + llama
  a `core/`. `core/` sin Tauri. Sin estado global en backend. Frontend
  vanilla, `lib/` puro, `components/` toca DOM.
- Restricciones de `docs/conventions.md`: Rust 2021, MSRV 1.77.2, mensajes
  `AppError` en español, TS strict, `kebab-case` archivos / `camelCase`
  funciones, IDs DOM `kebab-case`.
- Restricciones de `docs/verification.md`: tests Rust con `tempfile` no
  aplica aquí (el comando no toca disco); fixtures con
  `DynamicImage::write_to(..., ImageFormat::Png)`. Smoke manual obligatorio.

---

## 1. API de crop en crate `image 0.25.6`

### `crop` vs `crop_imm`

- `DynamicImage::crop(&mut self, x, y, w, h) -> DynamicImage`: toma `&mut
  self` aunque **no muta** internamente (lo dice la propia doc). La
  signatura `&mut` está marcada como deprecated en la doc, que dice
  literalmente: "will be replaced with `crop_imm()`'s in the 0.24 release"
  — aviso pendiente desde hace años; no obstante en 0.25 sigue tal cual.
- `DynamicImage::crop_imm(&self, x, y, w, h) -> DynamicImage`: toma `&self`
  inmutable. Más limpio para una función que decodifica bytes, recorta y
  re-encodea. **Es el que usamos.**

### Comportamiento ante regiones que exceden el frame — CRÍTICO

Según el código fuente del crate (`src/imageops/mod.rs` v0.25.6), ambos
delegan en el helper `crop_dimms`:

```rust
fn crop_dimms<I: GenericImageView>(image: &I, x: u32, y: u32, w: u32, h: u32)
    -> (u32, u32, u32, u32)
{
    let (iw, ih) = image.dimensions();
    let x = cmp::min(x, iw);
    let y = cmp::min(y, ih);
    let height = cmp::min(h, ih - y);
    let width  = cmp::min(w, iw - x);
    (x, y, width, height)
}
```

Es decir, **trunca en silencio** (no panica, no `Result`). Consecuencia
para nosotros: si dejamos pasar `(x + w) > iw` a `crop_imm`, el backend
devolverá una imagen **más pequeña** de la solicitada **sin avisar** al
frontend. El contrato pasa a ser ambiguo (el frontend espera exactamente
`w x h` y recibe algo distinto). Solución: **validar bounds explícitos en
nuestro código antes de llamar `crop_imm`** y devolver `OutOfBounds`.

Atención al overflow: `x + w` con `u32` puede desbordar; usar
`checked_add` y comparar contra `img_w`. Mismo para `y + h`.

### Snippet de uso recomendado

```rust
use image::DynamicImage;

let cropped: DynamicImage = decoded.image.crop_imm(x, y, width, height);
```

---

## 2. Signatura del comando

### `u32` vs `i32`

Igual razonamiento que en `resize_image`: **`u32`** evita negativos por
construcción (serde rechaza números negativos en la deserialización). El
backend rechaza explícitamente `width == 0 || height == 0`. `x`/`y` con
valor `0` son legales.

### Struct de respuesta

Opciones:

- **A** — Reusar `ResizedImage` (tiene los mismos 4 campos). Coste cero,
  pero el nombre engaña.
- **B** — Reusar `LoadedImage`. Mismo problema semántico (sugiere "cargada
  desde disco").
- **C** — Nueva struct `CroppedImage { width, height, format, data }`.

**Recomendación: C — nueva struct `CroppedImage`.** Mantiene consistencia
con el patrón establecido por `LoadedImage` y `ResizedImage`. Coste
duplicación ínfimo (4 campos). Cuando hagamos feature 7/8/9 la repetición
será evidente y se podrá refactorizar a una struct unificada
`ImageBuffer { width, height, format, data }` en `core/`. **YAGNI hoy.**

### Signatura final

```rust
//! src-tauri/src/commands/crop.rs

use crate::core::pixels::crop_bytes;
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct CroppedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png": re-encodeamos a PNG canónico (idéntico patrón a
    /// `LoadedImage` y `ResizedImage`).
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn crop_image(
    data: Vec<u8>,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<CroppedImage, AppError> {
    let out = crop_bytes(&data, x, y, width, height)?;
    Ok(CroppedImage {
        width: out.width,
        height: out.height,
        format: "png".to_string(),
        data: out.data,
    })
}
```

> Tauri convierte snake_case ↔ camelCase de **parámetros** automáticamente:
> el frontend invoca con `{ data, x, y, width, height }` tal cual.

### Lógica en `core/` (recomendado)

Replicar el patrón de `resize_bytes`: extraer una `crop_bytes` pura en
`src-tauri/src/core/pixels.rs` que reciba `&[u8]`, x, y, w, h y devuelva
`Result<CroppedBytes, AppError>`. Mantiene el comando como una capa fina y
los tests unitarios del módulo `pixels` cubren la mayoría de casos.

```rust
#[derive(Debug)]
pub struct CroppedBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn crop_bytes(
    bytes: &[u8],
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<CroppedBytes, AppError> {
    if width == 0 || height == 0 {
        return Err(AppError::InvalidDimensions(width, height));
    }
    let decoded = decode_with_format(bytes)?;
    let img_w = decoded.image.width();
    let img_h = decoded.image.height();

    // Overflow-safe: usamos checked_add antes de comparar.
    let x_end = x.checked_add(width).ok_or_else(|| AppError::OutOfBounds {
        x, y, width, height, img_width: img_w, img_height: img_h,
    })?;
    let y_end = y.checked_add(height).ok_or_else(|| AppError::OutOfBounds {
        x, y, width, height, img_width: img_w, img_height: img_h,
    })?;
    if x_end > img_w || y_end > img_h {
        return Err(AppError::OutOfBounds {
            x, y, width, height, img_width: img_w, img_height: img_h,
        });
    }

    let cropped = decoded.image.crop_imm(x, y, width, height);
    let data = encode_to_png(&cropped)?;
    Ok(CroppedBytes { width: cropped.width(), height: cropped.height(), data })
}
```

---

## 3. Variante `OutOfBounds` en `AppError`

### Forma recomendada — struct variant

```rust
#[error("región fuera de la imagen: ({x},{y}) {width}x{height} excede {img_width}x{img_height}")]
OutOfBounds {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    img_width: u32,
    img_height: u32,
},
```

**Justificación de struct variant vs tuple variant:**

- Tuple `OutOfBounds(u32, u32, u32, u32, u32, u32)` es ambiguo: el lector
  del match `OutOfBounds(a, b, c, d, e, f)` no sabe qué es cada uno.
- Struct variant deja el mensaje en español y los nombres autoexplicativos
  en logs/tests.
- `thiserror` soporta struct variants sin fricción.
- `serde::Serialize` derivado pasa los campos al frontend, que puede
  mostrar el error completo (útil para el smoke test).

### Mensaje en español

`"región fuera de la imagen: (x,y) WxH excede IMG_WxIMG_H"`. Encaja con la
convención de mensajes ya documentada (`docs/conventions.md` §"Manejo de
errores") y el patrón de los demás errores.

---

## 4. Validación de bounds en backend

Reglas finales (todas en `crop_bytes`):

1. `width == 0 || height == 0` → `Err(AppError::InvalidDimensions(width, height))`.
2. `x.checked_add(width)` → `None` → `Err(OutOfBounds{..})` (overflow `u32`).
3. `y.checked_add(height)` → `None` → `Err(OutOfBounds{..})`.
4. `x_end > img_w || y_end > img_h` → `Err(OutOfBounds{..})`.
5. Bytes no decodificables: `decode_with_format` ya propaga
   `AppError::UnsupportedFormat`.
6. `x >= img_w || y >= img_h` queda capturado por la regla 4 cuando
   `width > 0` y `height > 0` (porque `x_end > img_w` se cumple si
   `x == img_w`).

**Defensa en profundidad:** validar también en frontend antes de invocar
(`clampRectToImage` recorta y, si quedó vacío, no envía la petición). El
backend nunca confía en el frontend; sigue revalidando.

---

## 5. Forma de los bytes devueltos

Mismo razonamiento que features 3 y 5: **PNG canónico re-encodeado** vía
`encode_to_png`. `format = "png"`. Mantiene el pipeline uniforme.

---

## 6. Tests Rust

### Patrón fixture: PNG con bandera de cuadrantes

Para verificar que el crop devuelve **los píxeles correctos** (no
cualquier imagen con las dimensiones pedidas), usamos un fixture con 4
cuadrantes de colores diferentes:

```rust
fn png_quadrants(w: u32, h: u32) -> Vec<u8> {
    // (0..w/2, 0..h/2) → rojo;   (w/2..w, 0..h/2) → verde;
    // (0..w/2, h/2..h) → azul;   (w/2..w, h/2..h) → amarillo.
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        match (x < w / 2, y < h / 2) {
            (true,  true)  => Rgba([255, 0,   0,   255]),
            (false, true)  => Rgba([0,   255, 0,   255]),
            (true,  false) => Rgba([0,   0,   255, 255]),
            (false, false) => Rgba([255, 255, 0,   255]),
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}
```

### Casos a cubrir (`src-tauri/tests/crop_test.rs`)

1. **`test_crop_devuelve_dimensiones_correctas`** — 100x100 →
   `crop(10, 20, 30, 40)` → `result.width == 30 && result.height == 40 &&
   result.format == "png"` y el PNC re-decodifica con esas mismas
   dimensiones.
2. **`test_crop_mitad_superior_completo`** — 100x100 → `crop(0, 0, 100, 50)`
   → `width == 100, height == 50`.
3. **`test_crop_border_aligned_esquina_inferior_derecha`** — 100x100 →
   `crop(50, 50, 50, 50)` → `width == 50, height == 50`. Probar caso
   límite donde `x + w == img_w` y `y + h == img_h` (NO debe disparar
   `OutOfBounds`).
4. **`test_crop_preserva_pixeles_del_cuadrante_correcto`** — fixture
   `png_quadrants(100, 100)` → `crop(50, 0, 50, 50)` (cuadrante superior
   derecho) → decodificar resultado → `get_pixel(25, 25)` debe ser
   `Rgba([0, 255, 0, 255])` (verde). **Esto valida que los píxeles son los
   correctos, no solo las dimensiones.**
5. **`test_crop_rechaza_fuera_de_bounds_eje_x`** — 100x100 →
   `crop(50, 0, 100, 50)` (x_end = 150 > 100) → `Err(OutOfBounds{ x:50,
   y:0, width:100, height:50, img_width:100, img_height:100 })`.
6. **`test_crop_rechaza_fuera_de_bounds_eje_y`** — análogo con `crop(0,
   50, 50, 100)`.
7. **`test_crop_rechaza_inicio_fuera_de_imagen`** — `crop(100, 0, 10, 10)`
   (x = img_w) → `Err(OutOfBounds{..})`.
8. **`test_crop_rechaza_0x0`** — `crop(0, 0, 0, 0)` →
   `Err(AppError::InvalidDimensions(0, 0))`.
9. **`test_crop_rechaza_ancho_cero`** — `crop(0, 0, 0, 10)` →
   `Err(InvalidDimensions(0, 10))`.
10. **`test_crop_rechaza_alto_cero`** — `crop(0, 0, 10, 0)` →
    `Err(InvalidDimensions(10, 0))`.
11. **`test_crop_rechaza_bytes_no_imagen`** — `vec![0u8; 8]` →
    `Err(UnsupportedFormat(_))`.
12. **`test_crop_protege_contra_overflow_u32`** —
    `crop(u32::MAX - 1, 0, 10, 10)` sobre una imagen 100x100 →
    `Err(OutOfBounds{..})` sin panic. Verifica que el `checked_add` está
    cubriendo el camino.

Además, en `src-tauri/src/core/pixels.rs::tests` añadir un caso unitario
del happy path de `crop_bytes` (no obligatorio; los integration tests ya
ejercitan la función a través del comando, pero mantiene homogeneidad con
`resize_bytes`).

---

## 7. Mecánica del modo selección en frontend

### 7.1 Coordenadas — DECISIÓN CRÍTICA

Tres espacios de coordenadas:

- **Viewport** (`MouseEvent.clientX/clientY`): píxeles CSS desde la esquina
  superior izquierda de la ventana.
- **Canvas backing-store** (`canvas.width`/`canvas.height`): píxeles del
  buffer del canvas, que **NO coinciden** con los píxeles CSS visibles
  (`canvas.clientWidth/clientHeight`) tras `ResizeObserver` ajustar
  `canvas.width = floor(container.clientWidth)`.
- **Imagen original** (`imgW`/`imgH`): píxeles del PNG decodificado, que
  está pintado dentro del canvas en la región
  `RenderedRect { x, y, width, height }` devuelto por `renderPreview`.

#### Patrón canónico (con DPR-safe)

```ts
// src/lib/selection.ts
export interface Point { x: number; y: number; }

export function toCanvasCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  rect: DOMRect,
): Point {
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}
```

> Recibimos `DOMRect` (no `MouseEvent`) para que sea **una función pura
> testeable sin DOM real**. El callsite en `components/crop-mode.ts` hace
> `canvas.getBoundingClientRect()` y pasa el resultado. Patrón homogéneo
> con `computeFitRect` de `preview.ts`.

> **NO usar `e.offsetX/offsetY`**: aunque parecen tentadores, dependen del
> elemento target del evento (en `mousemove` puede ser cualquier hijo
> cuando hay capas) y no escalan al backing-store. Anti-patrón confirmado.

#### De canvas a imagen original

```ts
import type { RenderedRect } from "./preview";

export function canvasToImage(
  point: Point,
  rendered: RenderedRect,
  imgW: number,
  imgH: number,
): Point {
  if (rendered.width === 0 || rendered.height === 0) return { x: 0, y: 0 };
  const fx = (point.x - rendered.x) / rendered.width;
  const fy = (point.y - rendered.y) / rendered.height;
  return {
    x: Math.round(fx * imgW),
    y: Math.round(fy * imgH),
  };
}
```

> El `Math.round` es deliberado: el comando recibe `u32`, así que el TS
> debe pasar enteros. Si en algún caso límite `fx * imgW = -0.4`, el
> `Math.round` da `0`, y el `clampRectToImage` posterior se encarga.

### 7.2 Normalización del rect (drag "al revés")

El usuario puede arrastrar desde abajo-derecha hacia arriba-izquierda;
hay que normalizar para que `width/height` sean siempre positivos:

```ts
export interface Rect { x: number; y: number; width: number; height: number; }

export function normalizeRect(start: Point, current: Point): Rect {
  const x = Math.min(start.x, current.x);
  const y = Math.min(start.y, current.y);
  const width = Math.abs(current.x - start.x);
  const height = Math.abs(current.y - start.y);
  return { x, y, width, height };
}
```

### 7.3 Clamp a la imagen

Después de mapear a coords de la imagen, hay que recortar a los bounds
para no enviar `OutOfBounds` al backend:

```ts
export function clampRectToImage(
  rect: Rect,
  imgW: number,
  imgH: number,
): Rect {
  const x = Math.max(0, Math.min(rect.x, imgW));
  const y = Math.max(0, Math.min(rect.y, imgH));
  const xEnd = Math.max(0, Math.min(rect.x + rect.width, imgW));
  const yEnd = Math.max(0, Math.min(rect.y + rect.height, imgH));
  return { x, y, width: Math.max(0, xEnd - x), height: Math.max(0, yEnd - y) };
}
```

### 7.4 Estado de la selección

Variables locales del componente `crop-mode.ts`:

```ts
type SelectionState = "idle" | "drawing" | "done";

let state: SelectionState = "idle";
let start: Point | null = null;       // coords canvas
let current: Point | null = null;     // coords canvas
```

Transiciones:

- `mousedown` con state `idle`: `start = current = toCanvasCoords(...)`,
  state `drawing`.
- `mousemove` con state `drawing`: `current = toCanvasCoords(...)`,
  re-render.
- `mouseup` con state `drawing`: state `done`. **No** cierra el modo
  todavía (esperamos confirmación Enter/Escape).
- `mousedown` con state `done`: empezar nueva selección (drawing).

### 7.5 Render del overlay

Tras cualquier cambio de selección, **re-renderizar la imagen completa**
con `renderPreview(canvas, lastImageData)` (que ya hace `clearRect`) y
**después** dibujar el overlay encima:

```ts
function drawOverlay(canvas: HTMLCanvasElement, rect: Rect): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.fillStyle = "rgba(0, 100, 255, 0.2)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.lineWidth = 1;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}
```

**Anti-patrón evitado:** dibujar el overlay sin re-render previo de la
imagen acumula rectángulos en cada `mousemove`. Tenemos `lastImageData`
en `main.ts`; pasarlo al componente para que pueda re-renderizar.

### 7.6 Confirmación — DECISIÓN

Opciones evaluadas:

- **A** — Enter confirma / Escape cancela. Estándar editorial. Testeable
  con `KeyboardEvent`. **Recomendada.**
- **B** — Doble-click dentro del rectángulo. Pequeño UX gotcha si el
  usuario hace doble-click fuera por accidente.
- **C** — Botón flotante "Recortar" cerca del rectángulo. Más código de
  layout (posicionamiento absoluto, scroll-aware).
- **D** — El botón `btn-crop` de la toolbar cambia su texto a "Confirmar
  recorte" mientras hay una selección. Requiere mutación del DOM de la
  toolbar desde otro componente; rompe la separación.

**Decisión: A — Enter / Escape.**

Implementación: registrar `keydown` en `document` (no en `canvas`, porque
el canvas no recibe foco por defecto; el usuario tras arrastrar puede no
tener foco en el canvas). Limpiar el listener al salir del modo (cualquier
salida — confirm, cancel — desregistra).

```ts
function onKey(e: KeyboardEvent) {
  if (state !== "done") return;
  if (e.key === "Enter") { e.preventDefault(); confirm(); }
  else if (e.key === "Escape") { e.preventDefault(); cancel(); }
}
document.addEventListener("keydown", onKey);
```

> Riesgo abierto: si el usuario abre `resize-dialog` o cualquier `<input>`
> de la app, el `keydown` del modo crop seguirá escuchando y "Enter"
> podría confirmar un crop por accidente desde un input. **Mitigación:**
> el modo crop solo se activa con el botón "Recortar"; mientras esté
> activo, la toolbar debería deshabilitar otros botones que abren
> diálogos. Como en este momento no tenemos otros modos modales activos
> simultáneamente y el resize-dialog se cierra antes de poder activar
> crop, **dejamos la mitigación para una mejora futura**. Documentar en
> riesgos.

### 7.7 Cursor y salida del modo

```ts
canvas.style.cursor = "crosshair";  // al entrar al modo
// ...
canvas.style.cursor = "";           // al salir (default)
```

Salida tras confirmar:
1. Calcular rect en coords del canvas (`normalizeRect`).
2. Mapear a coords de imagen (`canvasToImage` con `RenderedRect` que
   guarda `main.ts`).
3. Clamp a la imagen.
4. Si `width == 0 || height == 0`, tratar como cancel (no enviar petición
   al backend).
5. Llamar al callback `onConfirm(rectImageCoords)`.
6. Quitar listeners + restaurar cursor.

Salida tras cancelar:
1. Re-renderizar la imagen sin overlay.
2. Llamar `onCancel()`.
3. Quitar listeners + restaurar cursor.

---

## 8. Estructura de archivos frontend

### Archivos nuevos

- **`src/lib/selection.ts`** (puro, sin DOM): `toCanvasCoords`,
  `canvasToImage`, `normalizeRect`, `clampRectToImage`, tipos `Point` y
  `Rect`.
- **`src/components/crop-mode.ts`**: función
  `activateCropMode(canvas, imageData, rendered, imgWidth, imgHeight,
  onConfirm, onCancel) → () => void` (la función devuelve un disposer
  para limpiar listeners en caso de cancelación externa). Toca DOM,
  registra listeners, dibuja overlay.
- **`src/__tests__/selection.test.ts`**: tests de las 4 funciones puras.
- **`src/__tests__/crop-mode.test.ts`**: tests del componente con
  `MouseEvent` y `KeyboardEvent`.

### Archivos modificados

- **`src/lib/types.ts`**: añadir `CroppedImage`.
- **`src/lib/api.ts`**: añadir `cropImage(data, x, y, width, height)`.
- **`src/main.ts`**:
  - Añadir variable `lastRenderedRect: RenderedRect | null` y actualizarla
    cada vez que llamamos `renderPreview` (en `attachOpenHandler`,
    `attachResizeHandler`, y `attachCanvasResizer.sync`). `renderPreview`
    ya devuelve el rect.
  - Añadir `attachCropHandler(canvas)`.
- **`src/components/toolbar.ts`**: sin cambios (ya tiene `btn-crop`).
- **`src/styles.css`**: opcional, sólo para `cursor: crosshair` si
  queremos vía clase en vez de inline; no bloqueante.

### Signatura final del componente

```ts
// src/components/crop-mode.ts
import type { RenderedRect } from "../lib/preview";
import type { Rect } from "../lib/selection";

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
// Devuelve un "disposer" que limpia listeners y restaura cursor.
```

### Wiring en `src/main.ts`

```ts
let lastRenderedRect: RenderedRect | null = null;

// Cada renderPreview ahora actualiza el rect:
lastRenderedRect = renderPreview(canvas, imageData);

function attachCropHandler(canvas: HTMLCanvasElement): void {
  const button = document.getElementById("btn-crop");
  if (!button) return;
  let disposeCurrent: (() => void) | null = null;

  button.addEventListener("click", () => {
    if (!lastImageData || !lastLoaded || !lastRenderedRect) return;
    if (disposeCurrent) {
      disposeCurrent();
      disposeCurrent = null;
      return;
    }
    disposeCurrent = activateCropMode({
      canvas,
      imageData: lastImageData,
      rendered: lastRenderedRect,
      imgWidth: lastLoaded.width,
      imgHeight: lastLoaded.height,
      onConfirm: async (rect) => {
        disposeCurrent = null;
        try {
          const out = await cropImage(
            lastLoaded!.data, rect.x, rect.y, rect.width, rect.height,
          );
          lastLoaded = { width: out.width, height: out.height, format: "png", data: out.data };
          lastImageData = await decodePngToImageData(out.data);
          lastRenderedRect = renderPreview(canvas, lastImageData);
        } catch (e) {
          console.error("Error recortando imagen:", e);
          if (lastImageData) lastRenderedRect = renderPreview(canvas, lastImageData);
        }
      },
      onCancel: () => {
        disposeCurrent = null;
        if (lastImageData) lastRenderedRect = renderPreview(canvas, lastImageData);
      },
    });
  });
}
```

---

## 9. Tests frontend

### `src/__tests__/selection.test.ts` (módulo puro)

1. **`toCanvasCoords_escala_por_ratio_canvas_clientWidth`**: canvas con
   `width=200, height=100`, `rect = { left:10, top:20, width:100, height:50 }`,
   evento `(60, 40)` → `{x: 100, y: 40}` (factor 2 en cada eje). El test
   instancia un canvas con jsdom y pasa un `DOMRect` artificial; no
   depende de `getBoundingClientRect` real.
2. **`canvasToImage_traduce_centro`**: `rendered = {x:50, y:50, w:100, h:100}`,
   `imgW=200, imgH=200`, punto `{x:100, y:100}` → `{x:100, y:100}` (centro).
3. **`canvasToImage_traduce_origen`**: `rendered = {x:50, y:50, w:100, h:100}`,
   punto `{x:50, y:50}` → `{x:0, y:0}`.
4. **`canvasToImage_traduce_esquina_inferior_derecha`**: `rendered =
   {x:50, y:50, w:100, h:100}`, `imgW=200`, punto `{x:150, y:150}` →
   `{x:200, y:200}`.
5. **`normalizeRect_arrastre_invertido`**: start `(50, 50)`, current
   `(10, 30)` → `{x:10, y:30, w:40, h:20}`.
6. **`normalizeRect_arrastre_directo`**: start `(10, 20)`, current
   `(50, 80)` → `{x:10, y:20, w:40, h:60}`.
7. **`clampRectToImage_rect_dentro_no_cambia`**: rect `{x:10, y:10, w:50,
   h:50}` con `imgW=100, imgH=100` → idéntico.
8. **`clampRectToImage_rect_excede_se_recorta`**: rect `{x:80, y:80, w:50,
   h:50}` con `imgW=100, imgH=100` → `{x:80, y:80, w:20, h:20}`.
9. **`clampRectToImage_rect_completamente_fuera_es_vacio`**: rect `{x:200,
   y:200, w:10, h:10}` con `imgW=100, imgH=100` → `width==0 && height==0`.
10. **`clampRectToImage_x_negativo_se_recorta_a_cero`**: rect `{x:-10,
    y:-10, w:30, h:30}` con `imgW=100, imgH=100` → `{x:0, y:0, w:20, h:20}`.

### `src/__tests__/crop-mode.test.ts` (componente con DOM)

Setup: canvas con `getBoundingClientRect` mockeado vía
`vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(...)` y
`document.body.appendChild(canvas)`. `ImageData` viene del polyfill.

1. **`mousedown_mousemove_mouseup_enter_invoca_onConfirm_con_rect_en_imagen`**:
   Mock `rendered = {x:0, y:0, w:100, h:100}`, `imgW=imgH=100`. Despachar
   `mousedown@(10,10) → mousemove@(60,40) → mouseup@(60,40)`, después
   `keydown Enter`. Verificar que `onConfirm` se llama con
   `{x:10, y:10, width:50, height:30}` (mismo factor 1:1 porque canvas y
   rect coinciden).
2. **`escape_invoca_onCancel`**: idem hasta `mouseup`, después `keydown
   Escape` → `onCancel` se llama, `onConfirm` no.
3. **`crosshair_cursor_se_aplica_al_activar`**: tras `activateCropMode`,
   `canvas.style.cursor === "crosshair"`.
4. **`disposer_restaura_cursor_y_remueve_listeners`**: llamar disposer →
   `canvas.style.cursor === ""`; despachar `keydown Enter` después no
   debe llamar a `onConfirm`.
5. **`mousedown_invertido_normaliza_rect`**: drag desde (60,40) a (10,10)
   → rect en imagen `{x:10, y:10, w:50, h:30}`.
6. **`rect_clampeado_si_excede_imagen`**: drag desde (50,50) a (200,200)
   en canvas 100x100 → `onConfirm` recibe `{x:50, y:50, w:50, h:50}`
   (clamp).
7. **`enter_con_rect_vacio_no_invoca_onConfirm`**: click sin drag (start
   == current) → Enter → `onConfirm` no se llama; en su lugar `onCancel`
   (decisión: tratamos selección vacía como cancel).

> Mock de `getBoundingClientRect`: jsdom devuelve por defecto `{x:0, y:0,
> width:0, height:0}`. Spyear el método del canvas en `beforeEach`.

---

## 10. Smoke test manual (en `progress/impl_crop_image.md`)

```markdown
## Smoke test manual — feature crop_image

1. `npm run tauri:dev`
2. Click en "Abrir", seleccionar una imagen PNG / JPG / WebP (por ejemplo
   1920x1080).
3. La imagen aparece centrada en el canvas.
4. Click en "Recortar".
5. **Resultado esperado:** el cursor cambia a crosshair sobre el canvas.
6. Arrastrar desde la esquina superior izquierda de la imagen visible
   hasta aproximadamente la mitad vertical (rectángulo que cubra la
   mitad superior).
7. **Resultado esperado:** durante el drag se ve un overlay azul
   semitransparente con borde blanco siguiendo el cursor.
8. Soltar el botón del ratón.
9. Pulsar Enter.
10. **Resultado esperado:** el preview se actualiza mostrando solo la
    mitad superior recortada. El cursor vuelve a default.
11. Click en "Recortar" otra vez.
12. Arrastrar cualquier rectángulo.
13. Pulsar Escape.
14. **Resultado esperado:** el preview no cambia respecto al paso 10. El
    cursor vuelve a default.
15. (Edge case) Click "Recortar" → click sin arrastrar → pulsar Enter.
    **Resultado esperado:** no pasa nada (selección vacía equivale a
    cancel); el preview sigue igual.
```

---

## 11. Dependencias nuevas

**Ninguna.** Recapitulación:

| Necesidad                          | Cómo se cubre                                  |
|------------------------------------|------------------------------------------------|
| `image::DynamicImage::crop_imm`    | Ya en `Cargo.toml` (`image=0.25.6`).           |
| `core::pixels::{decode_with_format, encode_to_png}` | Ya disponibles.               |
| Eventos `MouseEvent`/`KeyboardEvent` | DOM nativo.                                  |
| Canvas overlay drawing             | `CanvasRenderingContext2D` ya disponible.      |
| Tests con jsdom                    | Vitest + `vitest.setup.ts` ya configurados.    |
| `ImageData` en tests               | Polyfill existente en `vitest.setup.ts`.       |

---

## 12. Anti-patrones identificados

- ❌ **Usar `e.offsetX`/`e.offsetY` para coords del canvas**: depende del
  target del evento (puede ser un hijo si hay capas), no escala al
  backing-store. Anti-patrón documentado por MDN.
- ❌ **No re-renderizar la imagen antes del overlay**: acumula trazos en
  cada `mousemove`.
- ❌ **Confiar en que `crop_imm` falla cuando excede bounds**: trunca en
  silencio. Validar siempre antes con `checked_add`.
- ❌ **Validar bounds solo en frontend**: defensa en profundidad — el
  backend revalida porque cualquier cliente puede invocar.
- ❌ **Usar `crop` (`&mut self`) en lugar de `crop_imm`**: `&mut` es
  innecesario y el propio crate marca `crop_imm` como preferida.
- ❌ **Tocar `document`/`window` desde `src/lib/`**: las funciones de
  `lib/selection.ts` deben ser puras y recibir el `DOMRect` ya
  calculado.
- ❌ **Reusar `LoadedImage` o `ResizedImage` como respuesta de `crop`**:
  enmascara semánticamente; mejor `CroppedImage` con `format: "png"`.
- ❌ **Olvidar `Math.round` en `canvasToImage`**: el backend recibe `u32`,
  los floats hay que redondear antes de mandar.
- ❌ **Listener `keydown` en `canvas`** (no recibe foco por defecto). Usar
  `document.addEventListener` y desregistrar al salir del modo.
- ❌ **Drag sin normalizar**: arrastrar de abajo-derecha a arriba-izquierda
  produce width/height negativos. Normalizar siempre antes de mapear.
- ❌ **Pasar `OutOfBounds` como variante de tupla con 6 `u32`**: ambiguo
  en lectores y serialización. Struct variant con campos nombrados.

---

## Riesgos abiertos

1. **Conflicto de teclado entre modo crop y otros componentes**: si en el
   futuro abrimos `resize-dialog` mientras el modo crop está activo, el
   `keydown Enter` podría dispararse en el modo crop por accidente. Hoy
   no ocurre porque no se puede activar crop sin imagen y los demás
   modales se cierran antes. Mitigación futura: gestor central de modos
   modales (event bus). **No bloqueante para esta feature.**
2. **Comportamiento si el canvas se redimensiona durante el modo crop**:
   `ResizeObserver` resincroniza `canvas.width/height`, lo cual cambia el
   `RenderedRect`. La selección actual (en coords de canvas) queda
   desactualizada. Mitigación simple: cancelar el modo crop en cualquier
   resync del canvas que cambie `RenderedRect`. **Documentar en impl.**
3. **Píxeles del crop quedan ligeramente "fuera" cuando el usuario sin
   querer arrastra fuera del area de imagen**: `clampRectToImage` lo
   maneja. Aceptable.
4. **Crop sobre imágenes con alpha**: PNG re-encodeado preserva canal
   alpha. Si feature 7 (`remove_background`) genera transparencia y
   después se hace crop, el resultado mantendrá la transparencia. OK.
5. **DPR (devicePixelRatio) en displays retina**: `canvas.width` se setea
   a `floor(container.clientWidth)` (CSS px), **NO** a `clientWidth *
   DPR`. Los px del canvas backing-store ya están a 1:1 con CSS px. Por
   eso `scaleX = canvas.width / rect.width` ≈ 1 en displays no
   retina, y en retina la fórmula sigue siendo válida porque
   `rect.width` viene en CSS px y `canvas.width` también. **No** hace
   falta multiplicar por DPR manualmente porque no estamos creando un
   buffer de canvas DPR-scaled.
6. **Performance del `mousemove`**: si el usuario mueve el ratón rápido,
   se disparan muchos eventos y cada uno re-renderiza la imagen completa
   (`renderPreview` + overlay). Para imágenes 1080p el coste es ~ms;
   debería ir fluido. Si hay jank, mover el render a `requestAnimationFrame`.
   **No bloqueante hoy.**
7. **MSRV y churn de docs**: ninguna nueva dep, no se mueve.

---

## Plan de adopción mínimo (para el implementer)

1. **Modificar `src-tauri/src/error.rs`**: añadir variante struct
   `OutOfBounds { x, y, width, height, img_width, img_height }` con
   mensaje en español.
2. **Modificar `src-tauri/src/core/pixels.rs`**: añadir struct
   `CroppedBytes { width, height, data }` y función
   `crop_bytes(bytes, x, y, width, height) → Result<CroppedBytes, AppError>`
   con validación de 0, validación de overflow (`checked_add`) y
   validación de bounds; usar `decode_with_format` + `crop_imm` +
   `encode_to_png`.
3. **Añadir tests unitarios** del happy path de `crop_bytes` en
   `src-tauri/src/core/pixels.rs::tests` (opcional, paralelo a
   `resize_bytes_*` ya existentes).
4. **Crear `src-tauri/src/commands/crop.rs`** con struct `CroppedImage` y
   `#[tauri::command] pub fn crop_image(data, x, y, width, height) →
   Result<CroppedImage, AppError>` que delega en `crop_bytes`.
5. **Modificar `src-tauri/src/commands/mod.rs`**: añadir `pub mod crop;`.
6. **Modificar `src-tauri/src/lib.rs`**:
   - Añadir `pub use commands::crop::{crop_image, CroppedImage};`.
   - Añadir `crop_image` al `generate_handler!`.
7. **Crear `src-tauri/tests/crop_test.rs`** con los 12 tests del §6.
8. **Modificar `src/lib/types.ts`**: añadir `CroppedImage`.
9. **Modificar `src/lib/api.ts`**: añadir `cropImage(data, x, y, width,
   height) → Promise<CroppedImage>`.
10. **Crear `src/lib/selection.ts`** con `Point`, `Rect`,
    `toCanvasCoords`, `canvasToImage`, `normalizeRect`,
    `clampRectToImage`.
11. **Crear `src/components/crop-mode.ts`** con `activateCropMode(opts)
    → disposer`.
12. **Modificar `src/main.ts`**:
    - Añadir `lastRenderedRect: RenderedRect | null` y actualizarlo en
      cada `renderPreview`.
    - Llamar `attachCropHandler(canvas)`.
    - Implementar `attachCropHandler` con el snippet de §8.
13. **Crear `src/__tests__/selection.test.ts`** con los 10 tests puros
    del §9.
14. **Crear `src/__tests__/crop-mode.test.ts`** con los 7 tests del
    componente del §9.
15. **Documentar smoke manual** en `progress/impl_crop_image.md` siguiendo
    §10.
16. Ejecutar `./init.sh` y verificar verde.

---

## Fuentes consultadas

- https://docs.rs/image/0.25.6/image/enum.DynamicImage.html (signaturas
  `crop` y `crop_imm`; nota deprecation de `crop`).
- https://github.com/image-rs/image/blob/v0.25.6/src/imageops/mod.rs
  (función `crop_dimms` confirma **truncate silencioso** con `cmp::min`).
- https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect
  (patrón canónico de mapeo viewport→canvas).
- https://docs.rs/image/0.25.6/image/trait.GenericImageView.html
  (dimensiones del subimage tras crop).
- `src-tauri/src/error.rs` (AppError actual; falta `OutOfBounds`).
- `src-tauri/src/core/pixels.rs:81-108` (patrón `resize_bytes` reusable).
- `src-tauri/src/commands/resize.rs:6-30` (struct + comando como
  template).
- `src-tauri/src/commands/image_load.rs:12-49` (patrón comando con IO).
- `src-tauri/src/lib.rs:13-18` (registro en `generate_handler!`).
- `src/lib/preview.ts:1-50` (contrato `RenderedRect`).
- `src/main.ts:12-26` (estado `lastImageData`/`lastLoaded`; falta
  `lastRenderedRect`).
- `src/lib/api.ts` (patrón wrapper `invoke<T>`).
- `src/lib/types.ts` (estructura de tipos).
- `src/components/resize-dialog.ts` (patrón de componente que toca DOM).
- `src/__tests__/preview.test.ts` (patrón mock de canvas).
- `src/__tests__/resize-dialog.test.ts` (patrón test de componente DOM).
- `vitest.setup.ts` (polyfill `ImageData` y `HTMLDialogElement`).
- `progress/research_image_load.md` (decisiones previas: PNG canónico,
  classify_format).
- `progress/research_resize_image.md` (patrón comando + tests + struct
  duplicada).
- `progress/impl_image_preview.md` (contrato exacto de
  `RenderedRect`).
- `feature_list.json#6` (criterios de aceptación de `crop_image`).
- `docs/architecture.md` §"Capas del backend Rust" y §"Capas del
  frontend".
- `docs/conventions.md` §"Manejo de errores", §"Nombres".
- `docs/verification.md` §"Patrones para tests con imágenes".
