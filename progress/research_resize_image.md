# Research — resize_image (feature #5)

**Pregunta del leader:** Cerrar 12 decisiones técnicas para implementar la feature `resize_image` (id=5): elección de API en crate `image 0.25.6` (`resize_exact` vs `resize`), interpretación canónica del flag `keep_aspect`, signatura final del comando, forma de los bytes devueltos, validación y errores, batería de tests Rust, diálogo modal HTML nativo `<dialog>` (con mock para jsdom), wiring del botón `btn-resize`, contratos en `src/lib/api.ts` y `src/lib/types.ts`, tests frontend, dependencias nuevas y anti-patrones.

## Contexto

- Feature relacionada: #5 `resize_image` (status `in_progress`).
- Criterios de aceptación:
  - `src-tauri/src/commands/resize.rs` con `#[tauri::command] resize_image(data, width, height, keep_aspect)`.
  - `keep_aspect == true` → "se calcula el alto a partir del ancho preservando ratio (o viceversa si el alto fue el solicitado)".
  - Lanczos3 por defecto vía crate `image`.
  - Rechaza `width/height <= 0` con error claro.
  - Tests en `src-tauri/tests/resize_test.rs`: reducción, ampliación, `keep_aspect` true/false, error con dimensiones inválidas.
  - Frontend conecta diálogo modal (ancho/alto + checkbox keep_aspect) al botón `btn-resize`.
- Restricciones de `docs/architecture.md`:
  - `commands/` valida input, llama a `core/`, serializa salida. `core/` sin Tauri.
  - Cada comando es función pura `(input) → output`; backend sin estado.
  - El frontend es dueño del estado.
  - `image` ya justificada como dependencia desde feature 3.
- Restricciones de `docs/conventions.md`:
  - Edición 2021; MSRV `1.77.2`; `cargo fmt`/`clippy -D warnings`.
  - `AppError` con `thiserror`, mensajes en español, sin `unwrap()` en producción.
  - Variante `InvalidDimensions(u32, u32)` **ya documentada en conventions.md** pero **NO existe aún** en `src-tauri/src/error.rs` (variantes actuales: `FileNotFound`, `UnsupportedFormat`, `ImageTooLarge`, `Io`, `Internal`).
  - Frontend `kebab-case` para archivos e IDs DOM; `camelCase` para funciones; sin `console.log` (sí `console.error` en catch — patrón ya usado en `main.ts` y autorizado).
  - Comandos Tauri en `snake_case`; serde convierte automáticamente camelCase ↔ snake_case del parámetro.
- Restricciones de `docs/verification.md`:
  - Tests Rust generan imágenes con `DynamicImage::new_rgba8` + `write_to(..., ImageFormat::Png)`. Cada test que toca filesystem usa `tempfile::TempDir`.
  - Tests del frontend con Vitest, jsdom o `OffscreenCanvas` para canvas.
- Estado del repo (relevante para esta feature):
  - `core::pixels::decode_with_format` y `encode_to_png` listos y testeados (`src-tauri/src/core/pixels.rs`).
  - `LoadedImage { width, height, format: "png"|"jpg"|"webp", data: Vec<u8> }` ya existe en `commands/image_load.rs`; `format` es el del archivo original (no del PNG canónico). Para `resize_image` no hay "archivo original" porque el cliente pasa los bytes PNG canónicos del estado actual.
  - `lastImageData: ImageData | null` en `src/main.ts` es el **render** del canvas (no los bytes PNG). El backend necesita los bytes PNG canónicos que produjo `load_image`. **El frontend hoy no los guarda** después de decodificar.

---

## 1. API de resize en crate `image 0.25.6`

### Elección por modo

- **`keep_aspect == false`** → `DynamicImage::resize_exact(width, height, FilterType::Lanczos3)`. El cliente fija ambos parámetros, la imagen se estira si rompe ratio.
- **`keep_aspect == true`** → `DynamicImage::resize(width, height, FilterType::Lanczos3)`. La documentación oficial dice literalmente "the image is scaled to the maximum possible size that fits within the bounds specified" preservando aspect ratio. Esto es exactamente "calcular alto a partir de ancho (o viceversa)" en función de cuál sea el eje limitante.

**No usar `resize_to_fill`**: hace crop posterior; no es lo que pide el criterio.

**No usar `image::imageops::resize` directamente**: opera sobre `ImageBuffer<P, Container>` genéricos y nos forzaría a casar el tipo de píxel concreto (`Rgba8`, `Rgb8`...). `DynamicImage::resize{,_exact}` es la API de alto nivel que maneja la variante de píxel internamente. Anti-patrón explícito en docs.rs.

### Lanczos3 por qué

- Calidad subjetiva alta para fotos (Sinc con ventana 3): mejor preservación de detalles finos al reducir y menos artefactos en bordes.
- Coste: ~43% más lento que `CatmullRom` (1170 ms vs 817 ms en una microbenchmark Intel i7-4770 de 4K→FullHD). Para imágenes < 4 K en una operación interactiva, esos ~300 ms extra son aceptables.
- Lo pide explícitamente el acceptance.

### Snippet de referencia

```rust
use image::DynamicImage;
use image::imageops::FilterType;

let resized: DynamicImage = if keep_aspect {
    img.resize(width, height, FilterType::Lanczos3)
} else {
    img.resize_exact(width, height, FilterType::Lanczos3)
};
```

> Nota técnica: `DynamicImage::resize{,_exact}` toma `&self` y devuelve un nuevo `DynamicImage`. No muta. Para imágenes con canal alpha (RGBA8), `imageops::resize` documenta que **asume alpha premultiplicado** durante el filtrado. En nuestro pipeline las imágenes vienen como PNG decodificado (alfa NO premultiplicado por defecto en `image-png`). En la práctica esto rara vez introduce artefactos visibles, pero queda anotado como riesgo si feature 7 (`remove_background`) o feature 8 (`shape_mask`) generan imágenes con bordes alpha sutiles que luego pasamos por `resize_image`.

---

## 2. Interpretación exacta de `keep_aspect` — DECISIÓN CRÍTICA

El criterio literal: *"se calcula el alto a partir del ancho preservando ratio (o viceversa si el alto fue el solicitado)"*.

### Esquemas evaluados

- **Esquema A — "dimensión dominante"**: el comando calcula `new_w/orig_w` vs `new_h/orig_h` y respeta el ratio del que más se desvíe de 1. **Pros**: intuitivo. **Contras**: ambiguo cuando ambos ratios son idénticos (caso simétrico). Comportamiento no obvio si el cliente toca ambos.
- **Esquema B — "el cliente pone 0 en la dimensión a recalcular"**: si `keep_aspect=true` y `height==0`, recalcula `height`. **Pros**: explícito. **Contras**: rompe la regla "rechazar width/height <= 0"; obligaría a tratar `0` como sentinela.
- **Esquema C — "bbox fit" (`image::resize` nativo)**: pasamos los dos valores; `image::resize` ajusta dentro del bbox preservando ratio. La imagen final queda ≤ `width x height`. **Pros**: 1 línea de código, API nativa, **es exactamente lo que el criterio describe**: si el ancho es el limitante, se "calcula el alto" automáticamente; si el alto es el limitante, viceversa. **Contras**: si el cliente sólo modificó una dimensión, debe pasar la otra coherente con la original (el dialog ya lo hará al precargar `width`/`height` actuales).
- **Esquema D — "ancho gana"**: con `keep_aspect=true`, siempre se respeta `width` y `height` se recalcula. **Pros**: simple. **Contras**: contradice "o viceversa si el alto fue el solicitado".

### Recomendación

**Esquema C — `DynamicImage::resize(width, height, Lanczos3)`.**

Justificación:
1. **Cumple el criterio literal**: dado un input `(w, h)` con `keep_aspect=true`, la imagen se escala al máximo tamaño que cabe dentro del bbox preservando ratio. Si el cliente baja sólo el ancho (manteniendo el alto original), el ancho es el eje limitante y `image::resize` "calcula el alto" automáticamente. Si baja sólo el alto, el alto manda y se "calcula el ancho". Esto es exactamente lo que dice "o viceversa".
2. **API nativa**: cero código de cálculo de ratio en `core/`. Menos superficie de bug.
3. **Ahorra una rama de validación**: no necesitamos sentinelas (`0`) ni heurísticas (Esquema A).
4. **Comportamiento determinista**: dados los mismos inputs, el resultado es el mismo (Esquema A puede ser ambiguo en empates).
5. **Compone bien con el dialog del frontend**: el dialog precarga `(width_actual, height_actual)`; si el usuario cambia sólo el ancho, el alto pasado al backend sigue siendo el original, y el backend lo trata como límite superior del bbox (no como objetivo exacto), produciendo el alto correcto para preservar ratio.

> Caso explícito: imagen 200x100 (ratio 2:1) con `keep_aspect=true`.
> - Cliente pasa `(100, 100)` (sólo bajó ancho) → resultado `100x50` (el ancho es limitante).
> - Cliente pasa `(200, 50)` (sólo bajó alto) → resultado `100x50` (el alto es limitante).
> - Cliente pasa `(100, 50)` (proporcional) → resultado `100x50`.
> - Cliente pasa `(50, 200)` (alto > original) → resultado `50x25` (el ancho es limitante, no se amplía más allá del bbox).
> Comportamiento exacto del criterio.

> Riesgo abierto: **el `width`/`height` devueltos en la struct de respuesta NO siempre coincidirán con los parámetros del request** cuando `keep_aspect=true`. El frontend debe usar `width`/`height` de la respuesta para actualizar su estado (no asumir que coinciden con lo que pidió). Documentar este contrato en `lib/api.ts` y en JSDoc de la signatura backend.

---

## 3. Signatura del comando

### `u32` vs `i32`

- **`u32`**: imposible representar negativos en TS; valores < 0 fallan en deserialización serde. Sólo queda validar `== 0`. Mensajes de error claros.
- **`i32`**: representa negativos; podemos rechazar explícitamente `< 0`. Pero `i32::MAX` (~2.1 G) es más estrecho que `u32::MAX`; en la práctica ninguna imagen llega a `u32::MAX` de píxeles. Más confusión semántica (¿qué significa altura negativa?).

**Recomendación: `u32` con validación `width == 0 || height == 0 → AppError::InvalidDimensions(width, height)`** y, además, **validación en frontend** de que el input es entero positivo antes de invocar (defensa en profundidad: el dialog ya pone `min="1"`, pero el backend nunca confía en el cliente).

### Si TS pasa un número negativo

Tauri 2 IPC serializa con `serde_json`; un número TS `-3` no es deserializable a `u32` y `serde` devuelve un error de IPC. El frontend ve un `Error` genérico, no `AppError::InvalidDimensions`. Por eso conviene validar **también** en frontend (`min="1"`, comprobación previa con `Number.isInteger(x) && x > 0`).

### Signatura final

```rust
//! src-tauri/src/commands/resize.rs
use crate::core::pixels::{decode_with_format, encode_to_png};
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct ResizedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png" en esta feature: re-encodeamos a PNG canónico para mantener
    /// el pipeline uniforme con `load_image`.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub fn resize_image(
    data: Vec<u8>,
    width: u32,
    height: u32,
    keep_aspect: bool,
) -> Result<ResizedImage, AppError> {
    if width == 0 || height == 0 {
        return Err(AppError::InvalidDimensions(width, height));
    }

    let decoded = decode_with_format(&data)?;

    let resized = if keep_aspect {
        decoded.image.resize(width, height, image::imageops::FilterType::Lanczos3)
    } else {
        decoded.image.resize_exact(width, height, image::imageops::FilterType::Lanczos3)
    };

    let bytes = encode_to_png(&resized)?;

    Ok(ResizedImage {
        width: resized.width(),
        height: resized.height(),
        format: "png".to_string(),
        data: bytes,
    })
}
```

> Tauri convierte `keep_aspect` (Rust snake_case) ↔ `keepAspect` (TS camelCase) automáticamente con la configuración serde por defecto del macro `#[tauri::command]` (lo hace para los **nombres de parámetros**, no para el cuerpo de structs serializadas: los structs siguen sus atributos `serde`).

### Struct de respuesta: ¿reusar `LoadedImage`?

Dos opciones:
- **A — Reusar `LoadedImage`**: ya existe, mismos 4 campos. Coste cero. Pero el nombre `LoadedImage` semánticamente sugiere "cargada desde disco", y aquí no aplica.
- **B — Nueva struct `ResizedImage`**: una struct duplicada de 4 campos. Más código, mismo wire format.

**Recomendación: B — nueva struct `ResizedImage`.** Coste de duplicación ínfimo (4 campos) y deja el nombre `LoadedImage` libre para su sentido original (puede evolucionar feature 9 `export` con `format` mutable). Si en el futuro vemos que estamos repitiendo la misma struct 5 veces (resize, crop, mask, remove-bg, export-preview), refactorizar a `ImageBuffer { width, height, format, data }` en `core/`. **No bloqueante hoy.**

> Alternativa final descartada: una sola struct genérica desde feature 5 ya. Aplaza la decisión hasta que la repetición sea evidente; YAGNI ahora.

---

## 4. Forma de los bytes devueltos

Mismo razonamiento que feature 3: **PNG canónico re-encodeado** (Opción 2 del research previo).

- Reusamos `core::pixels::encode_to_png(&DynamicImage) -> Result<Vec<u8>, AppError>`.
- `format` en la respuesta es siempre `"png"` (es lo que devolvemos, no lo que el cliente pasó). Documentar en JSDoc.
- Decodificación de la entrada: reusamos `core::pixels::decode_with_format(&[u8]) -> Result<DecodedImage, AppError>`. El campo `original_format` del `DecodedImage` se ignora aquí (sabemos que es PNG porque el frontend pasa los bytes canónicos), pero la función es la pieza estándar para decodificar bytes opacos.

---

## 5. Validación y errores

### Variante a añadir en `AppError`

`src-tauri/src/error.rs` actualmente no tiene `InvalidDimensions`. Hay que añadirla:

```rust
#[error("dimensiones inválidas: {0}x{1}")]
InvalidDimensions(u32, u32),
```

(Ya está documentada como variante prevista en `docs/conventions.md`; coincide con la convención de mensaje en español sin stack trace).

### Casos de error en `resize_image`

| Caso                                    | AppError                                              |
|-----------------------------------------|-------------------------------------------------------|
| `width == 0 || height == 0`             | `InvalidDimensions(width, height)`                    |
| Bytes no decodificables                 | `UnsupportedFormat` (propagado de `decode_with_format`) |
| Encode PNG falla                        | `Internal` (propagado de `encode_to_png`)             |

No hay IO en este comando (no toca disco), así que `Io`/`FileNotFound` no aplican.

---

## 6. Tests Rust

### Patrón fixture

Reusa el patrón ya establecido en `src-tauri/tests/image_load_test.rs` y en `core::pixels::tests`:

```rust
use std::io::Cursor;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

fn png_bytes_solid(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba(rgba));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}
```

### Casos a cubrir (`src-tauri/tests/resize_test.rs`)

1. **`test_resize_reduce_dimensiones_exactas`**: 200x100 → `resize_image(bytes, 100, 50, false)` → decodifica → `width == 100`, `height == 50`.
2. **`test_resize_amplia_dimensiones`**: 50x50 → `resize_image(bytes, 200, 200, false)` → `width == 200`, `height == 200`. Sanity de Lanczos3 al ampliar.
3. **`test_resize_keep_aspect_bbox_cuadrado_imagen_apaisada`**: 200x100 → `(100, 100, true)` → `width == 100`, `height == 50`. El ancho es limitante (200/100 = 2; 100/100 = 1 → factor 0.5).
4. **`test_resize_keep_aspect_bbox_vertical_imagen_apaisada`**: 200x100 → `(200, 50, true)` → `width == 100`, `height == 50`. El alto es limitante (50/100 = 0.5).
5. **`test_resize_sin_keep_aspect_distorsiona`**: 200x100 → `(100, 100, false)` → `width == 100`, `height == 100`. Distorsionado pero exacto.
6. **`test_resize_rechaza_ancho_cero`**: `resize_image(bytes, 0, 100, false)` → `Err(AppError::InvalidDimensions(0, 100))`.
7. **`test_resize_rechaza_alto_cero`**: `(100, 0, false)` → `Err(AppError::InvalidDimensions(100, 0))`.
8. **`test_resize_rechaza_ambos_cero`**: `(0, 0, false)` → `Err(AppError::InvalidDimensions(0, 0))`.
9. **`test_resize_lanczos3_preserva_color_dominante`** (smoke): generar PNG 100x100 sólido rojo `[255, 0, 0, 255]` → reducir a 50x50 con `keep_aspect=false` → decodificar resultado → muestrear `get_pixel(25, 25)` y aceptar `R > 200, G < 50, B < 50`. Sanity de que Lanczos3 no produce gris/transparencia.
10. **`test_resize_rechaza_bytes_no_imagen`**: pasar `b"not an image".to_vec()` → `Err(AppError::UnsupportedFormat(_))`.

Snippet de referencia para el caso 3 (keep_aspect bbox cuadrado):

```rust
#[test]
fn test_resize_keep_aspect_bbox_cuadrado_imagen_apaisada() {
    let bytes = png_bytes_solid(200, 100, [200, 100, 50, 255]);

    let result = simple_image_editor_lib::resize_image(bytes, 100, 100, true)
        .expect("resize keep_aspect debe funcionar");

    assert_eq!(result.width, 100);
    assert_eq!(result.height, 50);
    assert_eq!(result.format, "png");

    let decoded = image::load_from_memory(&result.data).expect("PNG canónico decodificable");
    assert_eq!(decoded.width(), 100);
    assert_eq!(decoded.height(), 50);
}
```

> Decisión sobre el smoke de Lanczos3 (caso 9): la propuesta original del leader (círculo blanco sobre fondo negro 100x100 → 50x50 y verificar píxel blanco en el centro) es **más robusta** que un color sólido. Recomendación: usar el círculo blanco con `ImageBuffer::from_fn(100, 100, |x, y| if ((x as i32 - 50).pow(2) + (y as i32 - 50).pow(2)) < 400 { Rgba([255, 255, 255, 255]) } else { Rgba([0, 0, 0, 255]) })`. Tras reducir a 50x50, leer `get_pixel(25, 25)` debe dar R, G, B > 200 (centro blanco preservado). Esto verifica que el filtro está **realmente** corriendo (no que devolvió bytes vacíos).

---

## 7. Frontend: diálogo modal nativo `<dialog>`

### Compatibilidad

`HTMLDialogElement.showModal()` es **Baseline Widely Available desde marzo de 2022** (MDN). Soportado en:
- Chrome/Edge (Chromium) 37+ (showModal desde 105 en estable; estable y completo desde 2022).
- Safari/WebKit 15.4+ (desktop) y iOS 15.4+ → **disponible en macOS Monterey o posterior**.
- Firefox 98+.

Tauri 2 usa:
- **macOS**: WKWebView (Safari/WebKit del sistema). En cualquier macOS 12.3+ funciona. Si el target son macOS 11 o anteriores, riesgo; **no es target nuestro** (Tauri 2 requiere macOS 10.15+ pero realísticamente desktop apps modernas exigen 12+).
- **Linux**: WebKitGTK 2.36+ — compatible.
- **Windows**: WebView2 (Chromium Edge evergreen) — compatible.

**Conclusión: `<dialog>` nativo es seguro en todos los targets de Tauri 2 que nos importan.** Sin libs externas.

### Patrón de uso

```html
<dialog id="resize-dialog">
  <form method="dialog" id="resize-form">
    <h2>Redimensionar imagen</h2>
    <label>Ancho: <input id="resize-width" type="number" min="1" required></label>
    <label>Alto: <input id="resize-height" type="number" min="1" required></label>
    <label><input id="resize-keep-aspect" type="checkbox" checked> Conservar proporción</label>
    <menu>
      <button id="resize-cancel" type="button">Cancelar</button>
      <button id="resize-confirm" type="submit" value="confirm">Aceptar</button>
    </menu>
  </form>
</dialog>
```

```ts
// src/components/resize-dialog.ts
export interface ResizeDialogResult {
  width: number;
  height: number;
  keepAspect: boolean;
}

export interface ResizeDialogCurrent {
  width: number;
  height: number;
}

export function renderResizeDialog(
  parent: HTMLElement,
  current: ResizeDialogCurrent,
): Promise<ResizeDialogResult | null> {
  return new Promise((resolve) => {
    // Crear o reusar dialog idempotentemente; al final remover del DOM.
    const dialog = document.createElement("dialog");
    dialog.id = "resize-dialog";
    // ...montar inputs prellenados con `current.width`/`current.height`...
    parent.appendChild(dialog);

    const finish = (result: ResizeDialogResult | null) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };

    confirmBtn.addEventListener("click", (e) => {
      e.preventDefault();
      const w = Number(widthInput.value);
      const h = Number(heightInput.value);
      if (!Number.isInteger(w) || w < 1 || !Number.isInteger(h) || h < 1) {
        // Mostrar error inline; no cerrar.
        return;
      }
      finish({ width: w, height: h, keepAspect: keepAspectInput.checked });
    });

    cancelBtn.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", () => finish(null)); // Esc

    dialog.showModal();
  });
}
```

### Tests con jsdom

**Limitación documentada (issue jsdom#3294 abierto desde 2021)**: jsdom **no implementa** `HTMLDialogElement.prototype.show`, `showModal` ni `close`. Llamar `dialog.showModal()` lanza `TypeError`.

**Workaround estándar**: mockear los métodos en `vitest.setup.ts` (ya existe el archivo para el polyfill de `ImageData`):

```ts
// vitest.setup.ts (añadir, no reemplazar)
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.show = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
}
```

Esto permite testear el componente: crear el dialog, llamar `showModal()`, simular clicks en confirm/cancel, verificar que la promesa resuelve con el valor esperado.

Alternativa rechazada: `happy-dom` como entorno. Coste de migración alto (cambiar `vitest.config.ts`), comportamiento divergente en otras APIs y no garantiza implementación de `<dialog>`. Mock manual es lo más conservador.

### Validación en frontend

- Inputs `<input type="number" min="1" required>` impiden valores no numéricos y < 1 a nivel HTML.
- Verificación adicional en el handler de submit: `Number.isInteger(w) && w >= 1`. Si falla, mostrar mensaje inline (`<p class="resize-error">Introduce números enteros positivos.</p>`) y no cerrar.
- El backend siempre revalida (defensa en profundidad: `width == 0` → `InvalidDimensions`).

### Vinculación visual entre `width` y `height` cuando `keep_aspect=true`

**Decisión: NO autocompletar el campo `height` cuando el usuario edita `width` (ni viceversa) dentro del dialog.** El acceptance no lo pide y añadir esa lógica complica el componente. El comportamiento es transparente desde el backend: el usuario pasa `(width, height)` y `keep_aspect=true`, y el backend ajusta dentro del bbox preservando ratio. Si el usuario quiere "ancho 100, alto automático" simplemente deja `height` en su valor original (el dialog lo precarga con `current.height`); el backend reducirá `height` al valor proporcional. **Documentar como hint visual en el dialog**: "Con 'Conservar proporción', la imagen se ajusta dentro del cuadro Ancho x Alto sin distorsionar." Mejora futura opcional.

---

## 8. Wiring del botón `btn-resize`

### Cambio mínimo necesario en `src/main.ts`

**Hoy:** sólo se guarda `lastImageData: ImageData | null` (render del canvas, no los bytes PNG).

**Necesario:** también guardar la última `LoadedImage` (con `data: Uint8Array` que son los bytes PNG canónicos).

```ts
// src/main.ts (cambios)
let lastImageData: ImageData | null = null;
let lastLoaded: LoadedImage | null = null; // <-- nuevo

// dentro de attachOpenHandler:
const loaded = await loadImage(selected);
const imageData = await decodePngToImageData(loaded.data);
lastImageData = imageData;
lastLoaded = loaded;                       // <-- nuevo
renderPreview(canvas, imageData);

// nuevo: attachResizeHandler(canvas):
function attachResizeHandler(canvas: HTMLCanvasElement): void {
  const button = document.getElementById("btn-resize");
  if (!button) return;
  button.addEventListener("click", async () => {
    if (!lastLoaded) return; // sin imagen cargada → no-op
    const result = await renderResizeDialog(document.body, {
      width: lastLoaded.width,
      height: lastLoaded.height,
    });
    if (!result) return; // cancel
    try {
      const resized = await resizeImage(lastLoaded.data, result.width, result.height, result.keepAspect);
      lastLoaded = {
        width: resized.width,
        height: resized.height,
        format: "png",
        data: resized.data,
      };
      lastImageData = await decodePngToImageData(resized.data);
      renderPreview(canvas, lastImageData);
    } catch (e) {
      console.error("Error redimensionando imagen:", e);
    }
  });
}
```

### Manejo cuando no hay imagen

**Decisión: silent no-op.** Si `lastLoaded == null`, el handler no hace nada. Razones:
- Coherente con `attachOpenHandler`: si el usuario cancela `open()`, el handler también es silent no-op.
- No introduce UI nueva (toasts, alerts) que el acceptance no pide.
- Mejora futura opcional: deshabilitar el botón `btn-resize` mientras `lastLoaded == null` (requiere wiring extra en `toolbar.ts` o `main.ts`; queda como nice-to-have).

---

## 9. `src/lib/api.ts` y `src/lib/types.ts`

### `src/lib/types.ts` (añadir)

```ts
export interface ResizedImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}
```

> El tipo `format` es literal `"png"` (no `SupportedImageFormat`) porque el backend siempre devuelve PNG canónico en `resize_image`.

### `src/lib/api.ts` (añadir)

```ts
import type { ResizedImage } from "./types";

export async function resizeImage(
  data: Uint8Array,
  width: number,
  height: number,
  keepAspect: boolean,
): Promise<ResizedImage> {
  return invoke<ResizedImage>("resize_image", { data, width, height, keepAspect });
}
```

> Importante: Tauri 2 IPC serializa `Uint8Array` ↔ `Vec<u8>` de forma binaria nativa (no como array JSON), siempre que el frontend pase el `Uint8Array` directo y no lo convierta a `Array.from`. Si el `data` viene de `loaded.data` (`Uint8Array` ya), pasa directo. Documentar.

### Compatibilidad de tipos

El callsite tiene `lastLoaded.data: Uint8Array` (de `LoadedImage`). Pasarlo directo a `resizeImage(lastLoaded.data, ...)`. Tras el resize, construir el nuevo `lastLoaded`:

```ts
lastLoaded = {
  width: resized.width,
  height: resized.height,
  format: "png", // el formato cambia: deja de ser "jpg"/"webp" del original
  data: resized.data,
};
```

El `format` cambia de `"jpg"|"webp"` original a `"png"` tras el primer resize. Esto es **correcto y deseable**: el frontend ahora sabe que los bytes que tiene son PNG canónicos. Si feature 9 (`export_image`) necesita el formato del archivo original (para preseleccionar dropdown), habrá que pensar si ese metadato se mantiene aparte (`originalFormat`). **No bloqueante hoy.**

---

## 10. Tests frontend

### `src/__tests__/resize-dialog.test.ts` (nuevo)

Casos:
1. **`renderiza_inputs_con_valores_actuales`**: montar dialog con `current = { width: 800, height: 600 }`, verificar que `#resize-width.value === "800"` y `#resize-height.value === "600"` y `#resize-keep-aspect.checked === true`.
2. **`confirm_resuelve_promesa_con_valores`**: cambiar inputs a `(400, 300)`, click `#resize-confirm`, esperar promesa, verificar `{ width: 400, height: 300, keepAspect: true }`.
3. **`cancel_resuelve_promesa_con_null`**: click `#resize-cancel`, esperar promesa, verificar `=== null`.
4. **`keep_aspect_unchecked_se_propaga_a_false`**: uncheck checkbox, confirm, verificar `keepAspect: false`.
5. **`rechaza_inputs_invalidos`**: meter `width=0` o `width="abc"`, click confirm, verificar que la promesa **NO** resuelve aún (dialog sigue abierto). Click cancel → resuelve con `null`.
6. **`limpia_dialog_del_dom_al_cerrar`**: tras confirm/cancel, `document.querySelector("#resize-dialog") === null`.

**Pre-requisito**: añadir al `vitest.setup.ts` los mocks de `HTMLDialogElement.prototype.{show,showModal,close}`. Verificar en `progress/research_image_preview.md` que el setup ya existe y solo necesita extensión.

### `src/__tests__/api.test.ts` (opcional, nuevo)

Mock de `invoke` con `vi.mock`:

```ts
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue({
    width: 50,
    height: 50,
    format: "png",
    data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  }),
}));

import { resizeImage } from "../lib/api";

test("resizeImage pasa los argumentos en camelCase", async () => {
  await resizeImage(new Uint8Array(), 100, 50, true);
  expect(invoke).toHaveBeenCalledWith("resize_image", {
    data: expect.any(Uint8Array),
    width: 100,
    height: 50,
    keepAspect: true,
  });
});
```

**Decisión: omitir `api.test.ts` por ahora.** El wrapper es de 3 líneas; tests del backend ya verifican el contrato. Si en el futuro tenemos lógica en `lib/api.ts` (transformaciones, retries), añadirlo. **No bloqueante.**

---

## 11. Dependencias nuevas

**Ninguna.** Recapitulación:

| Necesidad                          | Cómo se cubre                                        |
|------------------------------------|------------------------------------------------------|
| `image` crate                      | Ya en `Cargo.toml` (`=0.25.6`, features `png,jpeg,webp,rayon`). |
| `tempfile` (tests)                 | Ya como `dev-dependency` 3.27.0.                     |
| `serde`                            | Ya runtime.                                          |
| `thiserror`                        | Ya runtime.                                          |
| `@tauri-apps/api/core` `invoke`    | Ya en `package.json`.                                |
| Modal dialog                       | HTML nativo `<dialog>` — sin lib.                    |
| Mocks jsdom para `<dialog>`        | Extensión local de `vitest.setup.ts` — sin lib.      |
| Vitest                             | Ya en `package.json`.                                |

---

## 12. Anti-patrones a evitar

- ❌ **Llamar `image::imageops::resize` directamente** en vez de `DynamicImage::resize{,_exact}`. Obliga a casar el tipo de píxel genérico y pierde la unificación de variantes. Usa la API de alto nivel.
- ❌ **Validar dimensiones sólo en frontend.** Defensa en profundidad: el backend siempre revalida porque cualquier cliente puede invocar el comando.
- ❌ **Re-decodificar la imagen original en cada operación.** No aplica aquí (el frontend pasa los bytes y el backend decodifica una vez por llamada), pero anotado para evitar caches mal pensados.
- ❌ **Tocar `document`/`window` desde `src/lib/`.** El componente `resize-dialog.ts` vive en `src/components/` precisamente para ese DOM work.
- ❌ **Devolver bytes RGBA8 crudos.** Mismo razonamiento que feature 3: PNG canónico mantiene el pipeline uniforme y el payload IPC manejable.
- ❌ **Asumir que el `width`/`height` del response coincide con el del request** cuando `keep_aspect=true`. El bbox fit puede producir dimensiones menores. El frontend debe usar la respuesta.
- ❌ **Olvidar `Number.isInteger(x) && x > 0` en el dialog.** Sin la validación, el HTML `min="1"` se puede saltar pegando strings o números decimales; el backend los rechazará pero el UX será peor.
- ❌ **Usar `i32` para `width`/`height` en backend.** `u32` es lo natural; negativos no tienen sentido para dimensiones.
- ❌ **Añadir librería de UI para el dialog** (sweetalert, headlessui, etc.). HTML nativo `<dialog>` cubre todos los requisitos.
- ❌ **Reusar `LoadedImage` para la salida si el formato es siempre `"png"`.** Hace ambiguo el contrato del campo `format`. Mejor `ResizedImage` con `format: "png"` literal.
- ❌ **Mezclar lógica en `core/` con cosas de Tauri.** El comando es la frontera; `resize` puede vivir en `core::pixels::resize_image(image, width, height, keep_aspect) -> DynamicImage` y el comando lo invoca + serializa. Decisión sobre extraer: si el comando es <30 líneas, mantenerlo monolítico; si crece, extraer. **Recomendación**: empezar todo en `commands/resize.rs` (signatura corta) y extraer sólo si `crop_image` (feature 6) repite el patrón.

---

## Riesgos abiertos para features futuras

1. **Alpha premultiplicado en `imageops::resize`**: si features futuras (remove_bg, shape_mask) generan imágenes con alfa no constante y luego pasamos por `resize_image`, puede haber leve bleed de color en los bordes alpha. No crítico para esta feature (imágenes PNG cargadas tienen alfa 255 plano en general); revisar si feature 7/8 muestran artefactos.
2. **Coste IPC del PNG re-encodeado**: si encadenamos resize → crop → mask en imágenes grandes, el round-trip IPC paga PNG encode/decode cada vez. Mitigación futura: store en backend con handle (rompe "sin estado global", requiere research aparte) o `tauri::ipc::Channel`. No bloqueante.
3. **Comportamiento de `image::resize` cuando una dimensión del bbox es 0**: nuestro guard `width == 0 || height == 0 → InvalidDimensions` lo evita siempre. No hay riesgo.
4. **`format` cambia tras resize**: si el usuario abre un JPG, hace resize y exporta, exportar **no sabe** que el archivo original era JPG (perdimos el metadato). Si feature 9 (`export_image`) quiere preseleccionar JPG en el dropdown, hay que conservar `originalFormat` aparte del `format` actual. Anotar para feature 9.
5. **Undo/redo (feature 10)**: el stack de history necesita guardar los bytes PNG completos. Si el límite es 20 ops y cada PNG son 5 MB, son 100 MB en memoria del webview. Si esto preocupa, comprimir con `pako` o usar `OffscreenCanvas` para el undo. Anotar para feature 10.
6. **Compatibilidad de `<dialog>` en macOS antiguos**: Tauri 2 técnicamente soporta macOS 10.15+ (Catalina), pero `showModal()` requiere Safari/WebKit 15.4+ (macOS Monterey 12.3+). Si target real es macOS 10.15-12.2, los usuarios verían el dialog NO modal (o un error). Mitigación: detectar con `typeof HTMLDialogElement.prototype.showModal === "function"` y fallback a `show()` o a `<input>` inline. No bloqueante porque nuestro target práctico es macOS 12+.
7. **Issue jsdom#3294**: si jsdom implementa `<dialog>` nativamente en el futuro, podríamos eliminar los mocks de `vitest.setup.ts`. Revisar periódicamente.

---

## Plan de adopción mínimo (para el implementer)

1. **Modificar `src-tauri/src/error.rs`**: añadir variante `InvalidDimensions(u32, u32)` con mensaje `"dimensiones inválidas: {0}x{1}"`. Tests unitarios del enum no aplican (es trivial).
2. **Crear `src-tauri/src/commands/resize.rs`** con:
   - Struct `ResizedImage { width: u32, height: u32, format: String, data: Vec<u8> }` con `derive(serde::Serialize)`.
   - `#[tauri::command] pub fn resize_image(data: Vec<u8>, width: u32, height: u32, keep_aspect: bool) -> Result<ResizedImage, AppError>`.
3. **Modificar `src-tauri/src/commands/mod.rs`**: añadir `pub mod resize;`.
4. **Modificar `src-tauri/src/lib.rs`**:
   - Añadir `pub use commands::resize::{resize_image, ResizedImage};`.
   - Añadir `resize_image` al `generate_handler!`.
5. **Crear `src-tauri/tests/resize_test.rs`** con los 10 tests del §6.
6. **Modificar `src/lib/types.ts`**: añadir `ResizedImage`.
7. **Modificar `src/lib/api.ts`**: añadir `resizeImage(data, width, height, keepAspect)`.
8. **Crear `src/components/resize-dialog.ts`** con `renderResizeDialog(parent, current) → Promise<ResizeDialogResult | null>`.
9. **Modificar `src/main.ts`**:
   - Añadir variable `lastLoaded: LoadedImage | null`.
   - En `attachOpenHandler`, asignar `lastLoaded = loaded` tras `loadImage`.
   - Llamar nuevo `attachResizeHandler(canvas)`.
   - Implementar `attachResizeHandler` siguiendo el snippet de §8.
10. **Modificar `vitest.setup.ts`**: extender con polyfills de `HTMLDialogElement.prototype.{show,showModal,close}`.
11. **Crear `src/__tests__/resize-dialog.test.ts`** con los 6 tests del §10.
12. **Modificar `src/styles.css`**: añadir estilos mínimos para `#resize-dialog` (no es bloqueante para el acceptance; cosmético).
13. Ejecutar `./init.sh` y verificar verde.

---

## Fuentes consultadas

- https://docs.rs/image/0.25.6/image/enum.DynamicImage.html (signaturas `resize`, `resize_exact`, `resize_to_fill`)
- https://docs.rs/image/0.25.6/image/imageops/enum.FilterType.html (variantes Nearest/Triangle/CatmullRom/Gaussian/Lanczos3; benchmarks 817ms vs 1170ms)
- https://docs.rs/image/0.25.6/image/imageops/fn.resize.html (signatura genérica de `imageops::resize`; nota sobre alpha premultiplicado)
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLDialogElement/showModal (Baseline Widely Available desde marzo 2022)
- https://github.com/jsdom/jsdom/issues/3294 (issue abierto, `showModal`/`show`/`close` no implementados)
- https://v2.tauri.app/reference/webview-versions/ (WebView2 evergreen, WKWebView atado a macOS version, WebKitGTK 2.36+)
- `feature_list.json#5` (criterios de aceptación de `resize_image`)
- `docs/architecture.md` §"Capas del backend Rust" + §"Flujo de datos típico"
- `docs/conventions.md` §"Manejo de errores" (variante `InvalidDimensions` prevista)
- `docs/verification.md` §"Patrones para tests con imágenes"
- `progress/research_image_load.md` (decisiones de feature 3: PNG canónico, struct `LoadedImage`, fixtures)
- `progress/impl_image_load.md` (estado real tras feature 3)
- `progress/impl_image_preview.md` (estado real tras feature 4; `vitest.setup.ts` con polyfill de `ImageData`)
- `src-tauri/Cargo.toml:21-31` (deps actuales: `image=0.25.6` con `png,jpeg,webp,rayon`; `tempfile=3.27.0` dev)
- `src-tauri/src/error.rs` (variantes actuales: `FileNotFound`, `UnsupportedFormat`, `ImageTooLarge`, `Io`, `Internal`; falta `InvalidDimensions`)
- `src-tauri/src/core/pixels.rs` (helpers `decode_with_format`, `encode_to_png` reusables)
- `src-tauri/src/commands/image_load.rs` (patrón de comando con struct de salida)
- `src-tauri/src/lib.rs` (registro de comandos en `generate_handler!`)
- `src/main.ts` (estado de `lastImageData`; sin `lastLoaded` aún)
- `src/lib/api.ts` (patrón de wrappers `invoke<T>`)
- `src/lib/types.ts` (`LoadedImage`, `SupportedImageFormat`)
- `src/components/toolbar.ts` (botón `btn-resize` ya presente sin handler)
- `vitest.setup.ts` (polyfill de `ImageData` existente; añadir mocks de `HTMLDialogElement`)
