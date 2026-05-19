# Research — shape_mask (feature #8)

**Pregunta del leader:** Cerrar 14 decisiones técnicas para implementar la feature `shape_mask` (id=8): modelado de `params` JSON variable, structs de parámetros por forma, algoritmos in-shape (circle/ellipse/triangle/rounded_rect), anti-aliasing, validación, signatura del comando, tests Rust, dialog frontend dinámico, wiring del botón, tests frontend, dependencias nuevas, anti-patrones, y nuevas variantes de `AppError`.

## Contexto

- Feature relacionada: #8 `shape_mask` (status `in_progress`).
- Criterios de aceptación (literal):
  - `src-tauri/src/commands/shape_mask.rs` con `#[tauri::command] apply_shape_mask(data, shape, params)`.
  - Formas: `"circle"`, `"ellipse"`, `"triangle"`, `"rounded_rect"`.
  - `params` es un JSON con los parámetros propios de cada forma (radio, vértices, etc.).
  - El píxel queda intacto si está dentro de la forma, `alpha=0` si está fuera.
  - Tests Rust: 4 esquinas transparentes para círculo inscrito; vértice superior visible para triángulo.
  - El frontend ofrece un selector de forma y un diálogo de parámetros básico.
- Restricciones de `docs/architecture.md`:
  - `commands/` valida input + serializa salida; `core/` sin Tauri. `core::shapes.rs` ya está reservado para "geometría para máscaras" en el árbol oficial. **El research crea ese módulo.**
  - Sin estado global; comandos son funciones `(input) -> output`.
  - Performance: ≤ 5 s para 50 MB en hardware mid-range.
- Restricciones de `docs/conventions.md`:
  - Rust 2021, MSRV 1.77.2, `cargo fmt`/`clippy -D warnings`, `AppError` con mensajes en español, sin `unwrap()`/`expect()` en producción.
  - TS strict; archivos `kebab-case`; comandos Tauri en `snake_case`; serde camelCase ↔ snake_case automático.
- Restricciones de `docs/verification.md`:
  - Tests Rust con `ImageBuffer::from_fn` + `write_to(..., ImageFormat::Png)`. Fixtures in-memory.
- Estado del repo (relevante para esta feature):
  - `image=0.25.6` ya en `Cargo.toml`; `serde_json=1` ya en deps.
  - `AppError`: `FileNotFound`, `UnsupportedFormat`, `ImageTooLarge`, `InvalidDimensions`, `OutOfBounds {...}`, `Io`, `Internal`. **Hay que añadir 2 variantes** para esta feature.
  - `core::pixels.rs` con `decode_with_format`, `encode_to_png`, `resize_bytes`, `crop_bytes`, `remove_background_bytes`. **No** se reusa la lógica de fondo aquí; añadiremos un nuevo módulo `core::shapes` con la geometría pura.
  - `core::shapes` aún no existe — lo creamos con el research.
  - `commands/` tiene `crop.rs`, `greet.rs`, `image_load.rs`, `remove_bg.rs`, `resize.rs`. Añadimos `shape_mask.rs`.
  - Frontend: patrón `<dialog>` ya establecido en `resize-dialog.ts` (HTML nativo + form `method="dialog"` + listener de submit + listeners de cancel + `dialog.showModal()`). Reutilizamos el mismo esqueleto en `shape-dialog.ts`. Polyfill jsdom de `<dialog>` ya está en `vitest.setup.ts`.
  - Estado `lastLoaded`/`lastImageData`/`lastRenderedRect` ya en `main.ts`. Botón `btn-shape` ya en `toolbar.ts` (sin handler). Spinner reusable: `showSpinner(target, options)` en `src/components/spinner.ts`.
  - Tablero de ajedrez CSS sobre `.app-canvas-area` ya activo (será el visual para evidenciar la máscara).

---

## 1. Modelado de `params` JSON variable — DECISIÓN CRÍTICA

### Opciones evaluadas

- **Opción A — `params: serde_json::Value`**: el comando recibe `params: serde_json::Value`. Dispatch por `shape`. Cada handler extrae los campos manualmente con `value.get("radius").and_then(|v| v.as_u64())`.
  - **Pros:** sin enum; máxima flexibilidad; fácil añadir formas sin tocar tipos.
  - **Contras:** validación dispersa por handler; campos opcionales se gestionan ad hoc; mensajes de error pobres si serde no se invoca.
- **Opción B — `enum ShapeParams` con `#[serde(tag = "shape")]`**: enum interno tagged.
  - **Pros:** type-safe; una sola pasada de serde.
  - **Contras:** **rompe la signatura literal del acceptance** (`apply_shape_mask(data, shape, params)`): el tag y los params estarían unidos en un único objeto. El criterio fija que `shape` y `params` son dos argumentos separados.
- **Opción C — `shape: String` + `params: serde_json::Value` con dispatch + `serde_json::from_value::<XParams>(params)`**: el comando recibe `(data, shape, params)` y dispatcha por `shape`; convierte `params` al struct específico (`CircleParams`, `EllipseParams`, etc.) con `serde_json::from_value`. Si la conversión falla, `AppError::InvalidParams(detalle_serde)`.
  - **Pros:** type-safe **dentro de cada handler**; compatible con la signatura literal del acceptance; mensajes de error ricos (provienen de `serde_json::Error`); cada struct tiene `Option<T>` con defaults explícitos en código.
  - **Contras:** una capa de indirección (`from_value`) frente a deserializar directo; muy aceptable.
- **Opción D — `params: ShapeParams` untagged enum**: serde decodifica `params` probando cada variante por la forma del JSON.
  - **Pros:** sin string de `shape`.
  - **Contras:** **redundante** porque `shape: String` ya es parámetro separado del acceptance; además, deserializar untagged con structs cuyos campos son todos `Option<T>` colisiona (varias variantes encajan con `{}`). Frágil.

### Recomendación: **Opción C** — `shape: String` + `params: serde_json::Value` con dispatch interno.

Justificación:
1. **Cumple la signatura literal** del acceptance (`apply_shape_mask(data, shape, params)`).
2. **Type-safety útil** dentro de cada rama del dispatch.
3. **Errores ricos**: serde devuelve "missing field `vertices`" o "invalid type: string, expected u32", que envolvemos en `AppError::InvalidParams(String)`.
4. **Defaults limpios**: cada `XParams` tiene los campos como `Option<T>` y un método `with_defaults(width, height) -> Resolved` que resuelve los `None` a la "forma inscrita" en la imagen.
5. **Compatible con `serde_json` ya en `Cargo.toml`**: cero deps nuevas.

> Nota IPC: `serde_json::Value` se serializa automáticamente vía Tauri 2 (es un tipo serde). El frontend pasa `params` como `object` JS plano y el backend lo recibe como `Value`. Sin conversiones manuales.

---

## 2. Structs de parámetros por forma — DECISIÓN

### Convenciones de tipo

- **`i32` para centros y vértices** (`cx`, `cy`, `vertices[i].x|y`): permite máscaras parcialmente fuera del lienzo (e.g. círculo con centro fuera, triángulo con un vértice negativo). Útil incluso si el dialog por defecto no expone valores negativos: el algoritmo es robusto sin coste extra.
- **`u32` para magnitudes** (`radius`, `rx`, `ry`, `width`, `height`): semánticamente positivas; serde rechaza negativos de forma natural.
- Todos los campos son `Option<T>` y se resuelven a "forma inscrita" si están ausentes (`None`).

### Structs

```rust
//! src-tauri/src/core/shapes.rs (parámetros + algoritmos)

#[derive(Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CircleParams {
    pub cx: Option<i32>,
    pub cy: Option<i32>,
    pub radius: Option<u32>,
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EllipseParams {
    pub cx: Option<i32>,
    pub cy: Option<i32>,
    pub rx: Option<u32>,
    pub ry: Option<u32>,
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TriangleParams {
    /// 3 vértices `[[x,y], [x,y], [x,y]]`. Si está ausente, se usa el
    /// triángulo equilátero inscrito (vértice superior centrado).
    pub vertices: Option<[[i32; 2]; 3]>,
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RoundedRectParams {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub radius: Option<u32>,
}
```

> `deny_unknown_fields` cierra contra typos del frontend (e.g. `"raduis": 30` se rechaza con error claro de serde) y obliga al dialog a mandar nombres correctos. Coste cero.

### Defaults (forma inscrita)

| Param | Default | Justificación |
|-------|---------|---------------|
| `CircleParams.cx` / `cy` | `width as i32 / 2` / `height as i32 / 2` | Centro de la imagen. |
| `CircleParams.radius` | `min(width, height) / 2` | Círculo inscrito tangente al lado menor. |
| `EllipseParams.cx` / `cy` | `width/2` / `height/2` | Centro. |
| `EllipseParams.rx` / `ry` | `width/2` / `height/2` | Elipse del bounding box. |
| `TriangleParams.vertices` | `[(w/2, 0), (0, h-1), (w-1, h-1)]` | Triángulo isósceles apuntando arriba, vértice superior centrado en `y=0`. **Cumple el criterio literal del test**: el píxel `(w/2, 0)` está en el borde superior y queda visible. |
| `RoundedRectParams.x` / `y` | `0` / `0` | Rectángulo desde la esquina. |
| `RoundedRectParams.width` / `height` | `img_width` / `img_height` | Ocupa toda la imagen. |
| `RoundedRectParams.radius` | `min(width, height) / 10` | Esquinas redondeadas suaves (~10% del lado menor). |

> Sub-decisión: rechazada la idea de "triángulo equilátero exacto" (que requeriría altura `√3·base/2` y no encaja con un cuadrado 100x100). El triángulo isósceles inscrito en el bounding box es más previsible y cumple el criterio "vértice superior visible".

### Wrapper de resolución

```rust
pub struct ResolvedCircle { pub cx: i32, pub cy: i32, pub radius: u32 }
pub struct ResolvedEllipse { pub cx: i32, pub cy: i32, pub rx: u32, pub ry: u32 }
pub struct ResolvedTriangle { pub v: [[i32; 2]; 3] }
pub struct ResolvedRoundedRect { pub x: i32, pub y: i32, pub w: u32, pub h: u32, pub r: u32 }

impl CircleParams {
    pub fn resolve(self, w: u32, h: u32) -> ResolvedCircle {
        let cx = self.cx.unwrap_or((w / 2) as i32);
        let cy = self.cy.unwrap_or((h / 2) as i32);
        let radius = self.radius.unwrap_or(w.min(h) / 2);
        ResolvedCircle { cx, cy, radius }
    }
}
// ... idénticos para los otros structs.
```

> No se valida nada en `resolve` (mantiene la función infalible y composable). La validación va en una función `validate_*` previa.

---

## 3. Algoritmos in-shape — DECISIÓN

Todas las funciones viven en `core::shapes` como puras, con tipos primitivos. **No** conocen `image` ni `tauri`. Devuelven `bool`.

### 3.1 Circle

```rust
pub fn in_circle(px: i32, py: i32, cx: i32, cy: i32, r: u32) -> bool {
    let dx = (px - cx) as i64;
    let dy = (py - cy) as i64;
    let r = r as i64;
    dx * dx + dy * dy <= r * r
}
```

Inclusivo en el borde (`<=`). `i64` evita overflow para imágenes >= 46340x46340 (raro pero defensivo).

### 3.2 Ellipse

```rust
pub fn in_ellipse(px: i32, py: i32, cx: i32, cy: i32, rx: u32, ry: u32) -> bool {
    if rx == 0 || ry == 0 { return false; }
    let dx = (px - cx) as f64 / rx as f64;
    let dy = (py - cy) as f64 / ry as f64;
    dx * dx + dy * dy <= 1.0
}
```

> Para elipses se requiere float (no hay forma de evitarlo sin radios iguales). Coste: una división y dos multiplicaciones por píxel. Para 16 Mpx: ~50-100 ms en Rust nativo. Aceptable.

### 3.3 Triangle — cross product (sin floats)

```rust
fn cross(p: [i32; 2], a: [i32; 2], b: [i32; 2]) -> i64 {
    (p[0] - b[0]) as i64 * (a[1] - b[1]) as i64
        - (a[0] - b[0]) as i64 * (p[1] - b[1]) as i64
}

pub fn in_triangle(p: [i32; 2], v: [[i32; 2]; 3]) -> bool {
    let d1 = cross(p, v[0], v[1]);
    let d2 = cross(p, v[1], v[2]);
    let d3 = cross(p, v[2], v[0]);
    let has_neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
    let has_pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
    !(has_neg && has_pos)
}
```

`i64` evita overflow. Puntos en el borde (`d == 0`) cuentan como dentro. Funciona para cualquier orientación de los vértices (CW o CCW); equivale a "el signo es uniforme en los 3 cross products".

> **Triángulo degenerado** (3 puntos colineales): los tres cross products son 0 → `has_neg=false, has_pos=false` → `in_triangle = true`. Esto haría que **todos** los píxeles del segmento estuvieran "dentro" y los del resto no, dando un dibujo de 1px de espesor. Decisión §5: permitir (consistente con la geometría; el frontend rara vez produce este caso).

### 3.4 RoundedRect — distancia a la esquina más cercana

```rust
pub fn in_rounded_rect(
    px: i32, py: i32,
    x: i32, y: i32, w: u32, h: u32, radius: u32,
) -> bool {
    let x_end = x + w as i32;
    let y_end = y + h as i32;
    if px < x || px >= x_end || py < y || py >= y_end { return false; }

    // Clamp del radio para que no exceda la mitad del lado menor.
    let r = radius.min(w / 2).min(h / 2) as i32;
    if r == 0 { return true; } // rectángulo sin esquina redondeada

    // Coordenada del "centro virtual" del cuarto de círculo más cercano.
    let cx = if px < x + r { x + r }
             else if px >= x_end - r { x_end - r - 1 }
             else { px };
    let cy = if py < y + r { y + r }
             else if py >= y_end - r { y_end - r - 1 }
             else { py };

    // Si (px,py) cae en el cuerpo central, los clamps dejan cx=px, cy=py → dist=0.
    let dx = (px - cx) as i64;
    let dy = (py - cy) as i64;
    let r = r as i64;
    dx * dx + dy * dy <= r * r
}
```

> El `-1` en `x_end - r - 1` y `y_end - r - 1` es porque las coordenadas del píxel son discretas y `x_end = x + w` es **exclusivo**. El centro del cuarto de círculo de la esquina inferior-derecha debe estar en el píxel `(x_end-1-r+r, ...)` = `(x_end-1-r... no, debe estar en (x_end-1-r, y_end-1-r)`. Detalle a verificar con el test 6 del §8.

---

## 4. Anti-aliasing — DECISIÓN

El criterio del acceptance es literal: *"El píxel queda intacto si está dentro de la forma, alpha=0 si está fuera"* → **máscara binaria, sin transición suave**.

- **Recomendación: sin anti-aliasing.** Tests píxel-perfect deterministas; cumple criterio.
- **Mejora futura documentada**: aplicar SDF (signed distance field) + smoothstep en los bordes para una transición suave de 1-2 píxeles. Reservar para una iteración de "shape_mask v2".

---

## 5. Validación de params — DECISIÓN

### Regla por struct

| Caso | Decisión |
|------|----------|
| `shape` desconocido (no `circle`/`ellipse`/`triangle`/`rounded_rect`) | `Err(AppError::InvalidShape(shape))` |
| `params` no deserializa al struct esperado | `Err(AppError::InvalidParams(detalle_serde))` |
| `CircleParams.radius == Some(0)` | `Err(AppError::InvalidParams("radio debe ser > 0".into()))` |
| `EllipseParams.rx == Some(0)` o `ry == Some(0)` | `Err(AppError::InvalidParams("radios deben ser > 0".into()))` |
| `TriangleParams.vertices` parcial (e.g. solo 2) | Imposible: `[[i32;2];3]` es array fijo; serde falla con InvalidParams. |
| `TriangleParams.vertices` con 3 puntos colineales (degenerado) | **Permitido.** El algoritmo produce el segmento como "dentro"; documentar. |
| `RoundedRectParams.width == Some(0)` o `height == Some(0)` | `Err(AppError::InvalidParams("dimensiones deben ser > 0".into()))` |
| `RoundedRectParams.radius > min(w, h)/2` | **Clamp interno** (no error); ya lo hace `in_rounded_rect`. |

> El rationale: rechazamos lo que es absurdo o ambiguo (radio 0, dimensiones 0); aceptamos lo que la geometría puede manejar (centros/vértices fuera de la imagen, triángulo degenerado, radio rounded_rect demasiado grande).

### Variantes nuevas en `AppError`

```rust
#[error("forma no soportada: {0}")]
InvalidShape(String),

#[error("parámetros inválidos: {0}")]
InvalidParams(String),
```

Mensajes en español, coherentes con las variantes existentes.

---

## 6. Signatura del comando — DECISIÓN

```rust
//! src-tauri/src/commands/shape_mask.rs

use crate::core::pixels::{decode_with_format, encode_to_png};
use crate::core::shapes::{apply_shape_mask_bytes};
use crate::error::AppError;

#[derive(Debug, serde::Serialize)]
pub struct MaskedImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png" porque el resultado requiere canal alpha.
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub async fn apply_shape_mask(
    data: Vec<u8>,
    shape: String,
    params: serde_json::Value,
) -> Result<MaskedImage, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = apply_shape_mask_bytes(&data, &shape, params)?;
        Ok::<MaskedImage, AppError>(MaskedImage {
            width: out.width,
            height: out.height,
            format: "png".to_string(),
            data: out.data,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}
```

### Sync vs async

**`async` + `spawn_blocking`** (mismo patrón que `remove_background`):
- Es O(W·H) y puede tardar 100-500 ms en 16 Mpx → no es instantáneo pero tampoco es de varios segundos.
- Asegura que la UI sigue respondiendo (importante porque vamos a mostrar spinner durante la operación).
- Consistencia con `remove_background`.

> Alternativa rechazada: `#[tauri::command] fn` síncrono. Para imágenes grandes (16+ Mpx) bloquearía el runtime y el spinner se vería rígido.

---

## 7. Lógica del comando — DECISIÓN

`core::shapes::apply_shape_mask_bytes(&[u8], &str, serde_json::Value) -> Result<MaskedBytes, AppError>`:

1. **Decodificar** los bytes a `RgbaImage` con `decode_with_format` (reusa la pieza existente).
2. **Convertir a RGBA8** con `image.to_rgba8()` (in-place mutable).
3. **Dispatch sobre `shape`**:
   - `"circle"` → `serde_json::from_value::<CircleParams>(params)?.resolve(w, h)` → `validate_circle(&resolved)?` → loop píxeles + `in_circle`.
   - `"ellipse"` → ídem `EllipseParams` + `in_ellipse`.
   - `"triangle"` → ídem `TriangleParams` + `in_triangle`.
   - `"rounded_rect"` → ídem `RoundedRectParams` + `in_rounded_rect`.
   - otro → `Err(AppError::InvalidShape(shape.into()))`.
4. **Para cada píxel `(x, y)`**: si **NO** está dentro, setear `alpha = 0`; **preservar RGB** (consistencia con `remove_background`, defensa para casos de undo/export).
5. **Encodear a PNG canónico** con `encode_to_png`.

> El loop es trivial:
> ```rust
> for y in 0..h {
>     for x in 0..w {
>         if !is_inside(x as i32, y as i32, &resolved) {
>             rgba.get_pixel_mut(x, y)[3] = 0;
>         }
>     }
> }
> ```

> Pseudocódigo del dispatch:
> ```rust
> let result = match shape {
>     "circle" => {
>         let p: CircleParams = serde_json::from_value(params)
>             .map_err(|e| AppError::InvalidParams(e.to_string()))?;
>         let r = p.resolve(w, h);
>         validate_circle(&r)?;
>         mask_with(&mut rgba, |x, y| in_circle(x, y, r.cx, r.cy, r.radius))
>     }
>     "ellipse" => { /* análogo */ }
>     "triangle" => { /* análogo */ }
>     "rounded_rect" => { /* análogo */ }
>     other => return Err(AppError::InvalidShape(other.to_string())),
> };
> ```

---

## 8. Tests Rust — DECISIÓN

`src-tauri/tests/shape_mask_test.rs` con `block_on` helper (igual que `remove_bg_test.rs`):

```rust
fn block_on<F: std::future::Future>(future: F) -> F::Output {
    tauri::async_runtime::block_on(future)
}
```

### Casos

1. **`test_circle_inscrito_100x100_4_esquinas_transparentes`** (CRITERIO LITERAL) — PNG 100x100 todo rojo opaco, `apply_shape_mask(data, "circle", json!({}))`. Defaults: círculo de radio 50 centrado en (50,50). Verifica: `pixel(0,0)`, `(99,0)`, `(0,99)`, `(99,99)` con `alpha == 0`; `pixel(50,50)` con `alpha == 255` y RGB `[255,0,0]`.
2. **`test_circle_con_params_explicitos`** — 200x200 rojo, `params = {"cx":50,"cy":50,"radius":30}`. Verifica `pixel(50,50)` opaco; `pixel(50,80)` en borde (`d² = 0 + 900 = 900 == 30²` → dentro); `pixel(50,90)` fuera; `pixel(150,150)` fuera.
3. **`test_ellipse_con_params`** — 200x100 rojo, `params = {"cx":100,"cy":50,"rx":80,"ry":40}`. Verifica `pixel(100,50)` opaco (centro); `pixel(20,50)` dentro (en `rx`); `pixel(100,10)` dentro (en `ry`); `pixel(0,0)` fuera.
4. **`test_triangle_default_vertice_superior_visible`** (CRITERIO LITERAL) — 100x100 rojo, `apply_shape_mask(data, "triangle", json!({}))`. Defaults: `[(50,0),(0,99),(99,99)]`. Verifica: `pixel(50,0)` opaco (vértice superior); `pixel(0,0)` y `pixel(99,0)` con `alpha == 0` (esquinas vacías junto al vértice superior); `pixel(50,99)` opaco (en la base).
5. **`test_triangle_con_vertices_explicitos`** — 100x100 rojo, `params = {"vertices":[[0,0],[99,0],[50,99]]}` (apunta hacia abajo). Verifica `pixel(50,99)` opaco; `pixel(50,0)` opaco (borde superior); `pixel(0,99)` y `pixel(99,99)` con `alpha == 0`.
6. **`test_rounded_rect_defaults`** — 100x100 rojo, `apply_shape_mask(data, "rounded_rect", json!({}))`. Defaults: rect (0,0)-100x100 con radius=10. Verifica: `pixel(0,0)` con `alpha == 0` (esquina redondeada); `pixel(50,50)` opaco; `pixel(99,99)` con `alpha == 0`; `pixel(10,10)` opaco (justo dentro del cuarto de círculo).
7. **`test_rounded_rect_radius_cero_es_rect_normal`** — 100x100, `params = {"radius":0}`. Todas las esquinas opacas; toda la imagen visible.
8. **`test_shape_desconocida_devuelve_invalid_shape`** — `apply_shape_mask(data, "hexagon", json!({}))` → `Err(AppError::InvalidShape(s))` con `s == "hexagon"`.
9. **`test_params_invalidos_devuelven_invalid_params`** — `apply_shape_mask(data, "circle", json!({"radius":"not-a-number"}))` → `Err(AppError::InvalidParams(_))`.
10. **`test_radio_cero_devuelve_invalid_params`** — `params = {"radius":0}` → `Err(AppError::InvalidParams(_))`.
11. **`test_bytes_no_decodificables`** — `vec![0u8; 8]` → `Err(AppError::UnsupportedFormat(_))`.
12. **`test_output_es_png_aunque_entrada_sea_jpg`** — fixture JPG (sin alpha), aplicar circle default, verificar los primeros 8 bytes contra firma PNG `[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]`. Garantiza output con canal alpha.
13. **`test_unknown_field_se_rechaza`** — `params = {"raduis": 30}` (typo) → `Err(AppError::InvalidParams(_))`. Cubre `deny_unknown_fields`.
14. **`test_preserva_rgb_de_pixeles_fuera`** — 50x50 con fondo `[100, 150, 200, 255]` y circle de radio 5 centrado → píxeles del borde tienen `Rgba([100, 150, 200, 0])` (RGB preservado).

### Tests unitarios en `core::shapes`

Tests del módulo (en `#[cfg(test)] mod tests`) cubren funciones puras:

- `in_circle_centro_dentro`, `in_circle_radio_cero_solo_centro`, `in_circle_borde_inclusivo`.
- `in_ellipse_ejes_principales`, `in_ellipse_radios_cero_es_fuera`.
- `in_triangle_dentro_y_fuera`, `in_triangle_en_borde`, `in_triangle_degenerado_no_panica`.
- `in_rounded_rect_radius_cero_equivale_a_rect`, `in_rounded_rect_radius_clamp_no_panica`.

---

## 9. Frontend dialog dinámico — DECISIÓN

### Tipo

```ts
// src/lib/types.ts (añadir)
export interface MaskedImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

export type ShapeChoice =
  | { shape: "circle"; params: { cx?: number; cy?: number; radius?: number } }
  | { shape: "ellipse"; params: { cx?: number; cy?: number; rx?: number; ry?: number } }
  | {
      shape: "triangle";
      params: { vertices?: [[number, number], [number, number], [number, number]] };
    }
  | {
      shape: "rounded_rect";
      params: {
        x?: number;
        y?: number;
        width?: number;
        height?: number;
        radius?: number;
      };
    };
```

### Componente

`src/components/shape-dialog.ts`:

```ts
export interface ShapeDialogCurrent {
  width: number;
  height: number;
}

export function renderShapeDialog(
  parent: HTMLElement,
  current: ShapeDialogCurrent,
): Promise<ShapeChoice | null>;
```

### UI

`<dialog>` con:
- `<select id="shape-select">` con 4 opciones (textos en español: "Círculo", "Elipse", "Triángulo", "Rectángulo redondeado").
- `<div id="shape-params">` cuyo contenido se regenera al cambiar el select. Cada forma muestra los inputs específicos (todos `number`, `min="0"` salvo cx/cy/vertices que pueden ser negativos, placeholder = "auto" para señalar que vacío = default del backend).
- `<p class="shape-error" hidden>` para validación inline.
- Botones `#shape-confirm` y `#shape-cancel`.

### Inputs por forma

| Forma | Inputs |
|-------|--------|
| circle | `cx` (auto), `cy` (auto), `radius` (auto) |
| ellipse | `cx`, `cy`, `rx`, `ry` |
| triangle | 6 inputs `x1`, `y1`, `x2`, `y2`, `x3`, `y3` (todos opcionales; o los 6 llenos o ninguno) |
| rounded_rect | `x`, `y`, `width`, `height`, `radius` |

### Lógica de confirm

1. Lee `shape-select.value` (`"circle"` | `"ellipse"` | `"triangle"` | `"rounded_rect"`).
2. Lee inputs de la forma activa.
3. Construye `params` con **solo los campos no vacíos**:
   - Si input es `""` → omitir (backend usa default).
   - Si input es no-numérico (e.g. `"abc"`) → mostrar error inline, no confirmar.
   - Si para triangle hay entre 1 y 5 inputs llenos (parciales) → mostrar error inline "Rellena los 6 vértices o ninguno", no confirmar.
4. Resuelve la promesa con `{ shape, params }`.

### Snippet (resumido)

```ts
function buildParams(
  shape: ShapeChoice["shape"],
  inputs: Record<string, HTMLInputElement>,
): ShapeChoice["params"] | { error: string } {
  const num = (name: string): number | undefined | "invalid" => {
    const raw = inputs[name].value.trim();
    if (raw === "") return undefined;
    const n = Number(raw);
    if (!Number.isFinite(n) || !Number.isInteger(n)) return "invalid";
    return n;
  };

  if (shape === "circle") {
    const cx = num("cx"), cy = num("cy"), radius = num("radius");
    if (cx === "invalid" || cy === "invalid" || radius === "invalid") {
      return { error: "Los valores deben ser enteros." };
    }
    const out: { cx?: number; cy?: number; radius?: number } = {};
    if (cx !== undefined) out.cx = cx;
    if (cy !== undefined) out.cy = cy;
    if (radius !== undefined) out.radius = radius;
    return out;
  }
  // ... casos análogos para ellipse y rounded_rect

  if (shape === "triangle") {
    const xs = ["x1","y1","x2","y2","x3","y3"].map(num);
    if (xs.some((v) => v === "invalid")) {
      return { error: "Los valores deben ser enteros." };
    }
    const filled = xs.filter((v) => v !== undefined).length;
    if (filled === 0) return {}; // backend usa default
    if (filled === 6) {
      const [x1,y1,x2,y2,x3,y3] = xs as number[];
      return { vertices: [[x1,y1],[x2,y2],[x3,y3]] };
    }
    return { error: "Rellena los 6 vértices o ninguno." };
  }
  // ...
}
```

### IDs DOM (`kebab-case` per convención)

`shape-dialog`, `shape-select`, `shape-params`, `shape-confirm`, `shape-cancel`, `shape-error`, e inputs específicos:
- circle: `shape-circle-cx`, `shape-circle-cy`, `shape-circle-radius`.
- ellipse: `shape-ellipse-cx`, `shape-ellipse-cy`, `shape-ellipse-rx`, `shape-ellipse-ry`.
- triangle: `shape-triangle-x1`, ..., `shape-triangle-y3`.
- rounded_rect: `shape-rrect-x`, `shape-rrect-y`, `shape-rrect-width`, `shape-rrect-height`, `shape-rrect-radius`.

### Estilos

Reusar las clases `.resize-dialog`, `.resize-form`, `.resize-field`, `.resize-btn`, `.resize-btn-primary`, `.resize-error`, `.resize-hint` (renombrarlas a `.dialog-*` sería mejor a largo plazo; **decisión**: dejar como está; ya las usa `resize-dialog.ts`. Para `shape-dialog.ts`, **añadir las mismas clases** o crear un alias CSS. Recomendación: añadir clases `.shape-dialog`, `.shape-form`, `.shape-field`, `.shape-btn`, `.shape-btn-primary`, `.shape-error`, `.shape-hint` que **comparten reglas** con sus contrapartes `.resize-*` mediante un selector agrupado, o duplicar las reglas con nuevos nombres. **Recomendación final**: duplicar reglas (paralelismo con `.resize-*`); el coste de CSS es trivial y mantiene la separación visual de cada componente).

---

## 10. Wiring `btn-shape` — DECISIÓN

En `src/main.ts`:

```ts
function attachShapeHandler(canvas: HTMLCanvasElement, canvasArea: HTMLElement): void {
  const button = document.getElementById("btn-shape");
  if (!button) return;

  button.addEventListener("click", async () => {
    if (!lastLoaded) return;

    const choice = await renderShapeDialog(document.body, {
      width: lastLoaded.width,
      height: lastLoaded.height,
    });
    if (!choice) return;

    const dispose = showSpinner(canvasArea, { label: "Aplicando forma…" });
    const toolbarButtons = document.querySelectorAll<HTMLButtonElement>(".toolbar-btn");
    toolbarButtons.forEach((b) => { b.disabled = true; });

    try {
      const out = await applyShapeMask(lastLoaded.data, choice.shape, choice.params);
      lastLoaded = {
        width: out.width,
        height: out.height,
        format: "png",
        data: out.data,
      };
      lastImageData = await decodePngToImageData(out.data);
      lastRenderedRect = renderPreview(canvas, lastImageData);
    } catch (e) {
      console.error("Error aplicando forma:", e);
    } finally {
      dispose();
      toolbarButtons.forEach((b) => { b.disabled = false; });
    }
  });
}
```

Llamar `attachShapeHandler(canvas, canvasArea)` en el bootstrap, junto a los demás `attach*Handler`.

### `src/lib/api.ts` (añadir)

```ts
export async function applyShapeMask(
  data: Uint8Array,
  shape: ShapeChoice["shape"],
  params: ShapeChoice["params"],
): Promise<MaskedImage> {
  return invoke<MaskedImage>("apply_shape_mask", { data, shape, params });
}
```

---

## 11. Tests frontend — DECISIÓN

`src/__tests__/shape-dialog.test.ts`:

1. **`renderiza_select_con_4_opciones`** — montar dialog; verificar `#shape-select` tiene 4 `<option>` con valores `circle`/`ellipse`/`triangle`/`rounded_rect`.
2. **`cambio_de_select_regenera_inputs`** — seleccionar `triangle` → existen los 6 inputs `shape-triangle-x1`...`y3`; seleccionar `ellipse` → existen `shape-ellipse-rx` y `ry`, los del triangle desaparecen.
3. **`confirm_con_inputs_vacios_resuelve_params_vacios`** — submit con todos los inputs en blanco → `{ shape: "circle", params: {} }`.
4. **`confirm_con_radio_30_para_circle`** — `shape-circle-radius.value = "30"` → submit → `{ shape: "circle", params: { radius: 30 } }`.
5. **`cancel_resuelve_null`** — click `shape-cancel` → resuelve `null`.
6. **`triangle_con_6_vertices_construye_array`** — seleccionar `triangle`, rellenar `x1=0,y1=0,x2=99,y2=0,x3=50,y3=99` → submit → `{ shape: "triangle", params: { vertices: [[0,0],[99,0],[50,99]] } }`.
7. **`triangle_parcial_no_confirma_y_muestra_error`** — seleccionar `triangle`, rellenar solo `x1=0,y1=0` → submit → promesa pendiente, `shape-error` visible con el texto esperado, dialog sigue abierto. Tras cancel → resuelve `null`.
8. **`inputs_no_numericos_no_confirman`** — `shape-circle-radius.value = "abc"` → submit → promesa pendiente, error visible. Tras cancel → `null`.
9. **`limpia_dialog_del_dom_al_cerrarse`** — tras confirm/cancel, `document.getElementById("shape-dialog") === null`.

`src/__tests__/shape-dialog.acceptance.test.ts` (opcional, sigue patrón de `resize-dialog.acceptance.test.ts`).

> Pre-requisito: el polyfill de `<dialog>` en `vitest.setup.ts` ya está. No hay extensión adicional.

---

## 12. Dependencias nuevas — DECISIÓN

**Ninguna.** Recapitulación:

| Necesidad | Cobertura |
|-----------|-----------|
| Decode + encode imagen | `image=0.25.6` ya en `Cargo.toml`. |
| `params: serde_json::Value` | `serde_json=1` ya en `Cargo.toml`. |
| Async + CPU-bound | `tauri::async_runtime::spawn_blocking` (parte de `tauri`). |
| Spinner | `src/components/spinner.ts` ya existe. |
| Dialog modal | HTML nativo `<dialog>` + polyfill en `vitest.setup.ts` ya instalado. |
| Geometría | stdlib (`i64` arith, `f64` para elipse). |
| Tests Rust | `tempfile` no aplica (no toca disco); fixtures con `ImageBuffer::from_fn`. |
| Tests frontend | Vitest + jsdom ya configurados. |

**Cero `cargo add`. Cero `npm install`.**

---

## 13. Anti-patrones identificados

- ❌ **Usar floats donde enteros bastan**: `in_triangle` con barycentric en `f64` introduce ruido. El cross product en `i64` es exacto y más rápido.
- ❌ **Cambiar la signatura `(data, shape, params)`**: el criterio fija el orden. Usar Opción B (enum tagged) la rompería.
- ❌ **Mascarar dejando RGB en 0 cuando alpha=0**: pierde información para undo/export (feature 9 puede querer mostrar la imagen sin máscara). Preservar RGB es defensivo.
- ❌ **Variantes nuevas de `AppError` en inglés**: la convención es mensajes en español ("forma no soportada", "parámetros inválidos"). 
- ❌ **Geometría en `core::pixels`**: ese módulo es para buffers; la geometría va en `core::shapes` (camino oficial documentado en `docs/architecture.md`).
- ❌ **Side-effects en `core::shapes`**: las funciones in-shape devuelven `bool`. La mutación de `alpha` la hace `apply_shape_mask_bytes` (que también vive en `core::shapes` pero opera sobre `&mut RgbaImage`).
- ❌ **`#[tauri::command] fn` síncrono**: en 16+ Mpx bloquea el runtime; usa `async + spawn_blocking`.
- ❌ **Anti-aliasing implícito** (sin documentar): el criterio pide binario; añadir suavizado oculto contradice la spec.
- ❌ **Inputs partidos para triangle (e.g. solo 4 de 6)**: el frontend debe rechazar parciales; si lo pasa al backend, serde fallaría con "expected array of length 3" → confuso para el usuario.
- ❌ **`deny_unknown_fields` ausente**: typos del frontend (`"raduis"`) se ignorarían silenciosamente, dando defaults inesperados. Mejor rechazo explícito.
- ❌ **Permitir `radius == 0` para circle**: produce un círculo de un solo píxel (el centro); confuso. Rechazar.
- ❌ **No clampear el `radius` de rounded_rect**: si el frontend manda `radius=999` en un rect 100x100, el algoritmo debe hacer clamp (no fallar) para que el usuario tenga UX tolerante.
- ❌ **Validar dimensiones con `i32` y aceptar negativas**: para `width`/`height`/`radius`, `u32` es lo natural; permitir negativas no tiene sentido.
- ❌ **Documentar tests "el píxel está dentro o fuera" con tolerancias decimales**: la máscara es binaria exacta; las aserciones deben ser `assert_eq!(alpha, 0)` o `assert_eq!(alpha, 255)`, no rangos.

---

## 14. Variantes nuevas en `AppError`

```rust
#[derive(Debug, Error, serde::Serialize)]
pub enum AppError {
    // ... variantes existentes ...

    #[error("forma no soportada: {0}")]
    InvalidShape(String),

    #[error("parámetros inválidos: {0}")]
    InvalidParams(String),
}
```

Mensajes en español, coherentes con la convención de `docs/conventions.md`. **2 variantes nuevas en total.**

---

## Plan de adopción mínimo (para el implementer)

1. **Modificar `src-tauri/src/error.rs`**: añadir variantes `InvalidShape(String)` e `InvalidParams(String)` con sus mensajes en español.

2. **Crear `src-tauri/src/core/shapes.rs`** con:
   - Structs `CircleParams`, `EllipseParams`, `TriangleParams`, `RoundedRectParams` (todos `Default + serde::Deserialize + #[serde(deny_unknown_fields)]`).
   - Structs `ResolvedCircle`, etc., con método `resolve(w, h) -> Resolved*`.
   - Funciones `in_circle`, `in_ellipse`, `in_triangle`, `in_rounded_rect` (todas `pub`, primitivos, sin `image`).
   - Función pública `apply_shape_mask_bytes(bytes: &[u8], shape: &str, params: serde_json::Value) -> Result<MaskedBytes, AppError>` que orquesta decode → dispatch → mask in-place → encode_to_png.
   - Struct `MaskedBytes { width, height, data }`.
   - Tests unitarios al final del archivo (geometría + happy path de `apply_shape_mask_bytes`).

3. **Modificar `src-tauri/src/core/mod.rs`**: añadir `pub mod shapes;`.

4. **Crear `src-tauri/src/commands/shape_mask.rs`** con:
   - Struct `MaskedImage { width, height, format: String, data: Vec<u8> }` con `derive(serde::Serialize)`.
   - `#[tauri::command] pub async fn apply_shape_mask(data: Vec<u8>, shape: String, params: serde_json::Value) -> Result<MaskedImage, AppError>` que delega en `spawn_blocking` + `apply_shape_mask_bytes`.

5. **Modificar `src-tauri/src/commands/mod.rs`**: añadir `pub mod shape_mask;`.

6. **Modificar `src-tauri/src/lib.rs`**:
   - `pub use commands::shape_mask::{apply_shape_mask, MaskedImage};`.
   - Añadir `apply_shape_mask` al `generate_handler!`.

7. **Crear `src-tauri/tests/shape_mask_test.rs`** con los 14 tests del §8 (helper `block_on` igual que `remove_bg_test.rs`).

8. **Modificar `src/lib/types.ts`**: añadir `MaskedImage` y `ShapeChoice`.

9. **Modificar `src/lib/api.ts`**: añadir `applyShapeMask(data, shape, params)`.

10. **Crear `src/components/shape-dialog.ts`** con `renderShapeDialog(parent, current) -> Promise<ShapeChoice | null>` siguiendo el patrón de `resize-dialog.ts`.

11. **Modificar `src/main.ts`**:
    - Importar `renderShapeDialog`, `applyShapeMask`.
    - Llamar `attachShapeHandler(canvas, canvasArea)` en el bootstrap.
    - Implementar `attachShapeHandler` siguiendo el snippet de §10.

12. **Modificar `src/styles.css`**: añadir reglas `.shape-dialog`, `.shape-form`, `.shape-field`, `.shape-btn`, `.shape-btn-primary`, `.shape-error`, `.shape-hint` (paralelas a `.resize-*`). Añadir reglas para `#shape-select` y `#shape-params`.

13. **Crear `src/__tests__/shape-dialog.test.ts`** con los 9 tests del §11.

14. **Documentar smoke manual** en `progress/impl_shape_mask.md` siguiendo el patrón de `impl_remove_background.md`:
    - Pasos: abrir imagen → click "Forma" → seleccionar "Círculo" → confirm sin params → ver patrón de ajedrez en las esquinas y la imagen circular en el centro.
    - Probar las 4 formas.
    - Probar triangle con vértices explícitos.

15. Ejecutar `./init.sh` y verificar verde.

---

## Riesgos abiertos para features futuras

1. **Encadenar `remove_background` + `shape_mask`**: el alpha generado por `remove_background` se preserva fuera de la forma (los píxeles fuera ya tenían `alpha=0`); dentro de la forma, los píxeles con alpha=0 del paso previo siguen con alpha=0 (es lo deseable: la forma no "reaparece" píxeles transparentes). **Sin trabajo extra.**
2. **`export_image` (feature 9) con JPG**: si exportamos a JPG tras `shape_mask`, JPG no soporta alpha → habrá que componer sobre un color (preguntar) o forzar PNG. Misma consideración que tras `remove_background`.
3. **`undo_redo` (feature 10)**: el stack guarda snapshots PNG completos; revertir tras `shape_mask` es trivial. **Sin trabajo extra.**
4. **Anti-aliasing v2**: si los usuarios piden bordes suaves, añadir parámetro opcional `aa: Option<bool>` y aplicar SDF + smoothstep en una iteración futura. Out-of-scope hoy.
5. **Performance en 30+ Mpx**: el loop pixel-a-pixel es O(W·H); para 30 Mpx unos 200-400 ms en Rust nativo. Aceptable. Si es lento, paralelizar con `rayon::par_iter` sobre filas.
6. **Triángulo degenerado**: el algoritmo produce un segmento de "dentro"; documentarlo en el smoke test ("evita pasar 3 puntos colineales: el resultado es una línea de 1 px").
7. **Dialog UX para vértices del triángulo**: 6 inputs es feo. Mejora futura: selección interactiva con clicks en el canvas (overlay sobre la imagen). Out-of-scope hoy.
8. **Conflicto con `crop-mode`**: ambos modos no deberían coexistir. El bootstrap actual no se preocupa de esto; al pulsar "Forma" mientras `crop-mode` está activo, ambos podrían chocar. Mitigación: en `attachShapeHandler`, si hay `dispose` de crop-mode activo, llamarlo antes de abrir el dialog. **Documentar en el research** y dejar la implementación al implementer (siguiendo patrón ya usado en `attachCropHandler`).
9. **`core::shapes.rs` empieza vacío pero crece con la feature**: si en el futuro queremos soportar más formas (estrella, polígono N-lados, path SVG), considerar extraer cada forma a su propio sub-módulo (`core/shapes/circle.rs`, etc.). Out-of-scope hoy.

---

## Fuentes consultadas

### Documentación oficial y referencias web

- https://docs.rs/serde_json/latest/serde_json/fn.from_value.html (conversión `Value -> T` con `serde::Deserialize`).
- https://docs.rs/serde_json/latest/serde_json/enum.Value.html (semántica de `Value` como tipo IPC universal).
- https://serde.rs/container-attrs.html#deny_unknown_fields (atributo `#[serde(deny_unknown_fields)]`).
- https://docs.rs/image/0.25.6/image/struct.ImageBuffer.html (`get_pixel_mut`, mutación in-place).
- https://docs.rs/tauri/latest/tauri/async_runtime/fn.spawn_blocking.html (mismo patrón que en `remove_background`).
- https://en.wikipedia.org/wiki/Point_in_polygon (cross product como algoritmo canónico para "punto en triángulo").
- https://stackoverflow.com/questions/2049582/how-to-determine-if-a-point-is-in-a-2d-triangle (variantes de implementación; el del §3.3 es la del sign-of-cross-products).
- https://iquilezles.org/articles/distfunctions2d/ (SDFs para rounded rect; usado conceptualmente, no se implementa SDF aquí).
- https://www.w3.org/TR/SVG2/shapes.html (semántica estándar de rounded rectangle).

### Referencias internas del repo

- `feature_list.json#8` (criterios literales de `shape_mask`).
- `docs/architecture.md` §"Capas del backend Rust" (camino `core/shapes.rs`).
- `docs/conventions.md` §"Manejo de errores" (formato `AppError`); §"Llamadas a comandos Tauri".
- `docs/verification.md` §"Tests de integración Rust"; §"Patrones para tests con imágenes".
- `progress/research_remove_background.md` (patrón `async + spawn_blocking`, struct de respuesta, spinner, dispatch).
- `progress/research_resize_image.md` (modelado de dialog modal `<dialog>`, polyfill jsdom, validación frontend + backend, defensa en profundidad).
- `src-tauri/Cargo.toml:21-31` (`serde_json=1` ya disponible).
- `src-tauri/src/error.rs:5-36` (variantes actuales; añadir 2 nuevas).
- `src-tauri/src/core/pixels.rs:29-74` (`decode_with_format`, `encode_to_png` reusables).
- `src-tauri/src/core/pixels.rs:190-202` (patrón de `*_bytes` en `core`).
- `src-tauri/src/commands/remove_bg.rs:17-33` (patrón `async + spawn_blocking`).
- `src-tauri/src/commands/crop.rs:16-31` (patrón comando sync; aquí elegimos async por consistencia con remove_bg).
- `src-tauri/src/lib.rs:7-26` (`generate_handler!` y `pub use`).
- `src-tauri/tests/remove_bg_test.rs:77-79` (helper `block_on`).
- `src/components/resize-dialog.ts:1-136` (patrón de `<dialog>` con HTML, form submit, listeners de cancel, idempotencia de close).
- `src/components/spinner.ts` (reusable para mostrar progreso).
- `src/lib/api.ts:1-31` (patrón wrappers `invoke<T>`).
- `src/lib/types.ts:1-30` (patrón `*Image` interfaces).
- `src/main.ts:7-30` y `:202-234` (estado `lastLoaded`/`lastImageData`/`lastRenderedRect`; patrón de attach handlers + spinner + disable toolbar).
- `src/styles.css:102-184` (reglas `.resize-*` reusables/paralelas para `.shape-*`).
- `vitest.setup.ts:38-59` (polyfill `<dialog>` ya instalado).
- `src/__tests__/resize-dialog.test.ts:1-122` (patrón de tests de dialog).
