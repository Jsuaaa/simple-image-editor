# Informe del implementer — Feature #8 `shape_mask`

## Archivos modificados

Creados:
- `src-tauri/src/core/shapes.rs` — geometría pura (in_*) + structs de params + `apply_shape_mask_bytes`.
- `src-tauri/src/commands/shape_mask.rs` — comando `apply_shape_mask` async + struct `MaskedImage`.
- `src-tauri/tests/shape_mask_test.rs` — 14 tests de integración.
- `src/components/shape-dialog.ts` — `renderShapeDialog` con selector dinámico.
- `src/__tests__/shape-dialog.test.ts` — 12 tests del dialog.

Modificados:
- `src-tauri/src/error.rs` — añadidas variantes `InvalidShape(String)` e `InvalidParams(String)`.
- `src-tauri/src/core/mod.rs` — registro de `pub mod shapes;`.
- `src-tauri/src/commands/mod.rs` — registro de `pub mod shape_mask;`.
- `src-tauri/src/lib.rs` — `pub use commands::shape_mask::{apply_shape_mask, MaskedImage}` y entrada en `generate_handler!`.
- `src/lib/types.ts` — añadidos `MaskedImage`, `ShapeKind`, `*ShapeParams`, `ShapeParams`, `ShapeChoice`.
- `src/lib/api.ts` — añadido wrapper `applyShapeMask(data, shape, params)`.
- `src/main.ts` — import y registro de `attachShapeHandler(canvas, canvasArea)`.
- `src/styles.css` — bloque de reglas `.shape-dialog`, `.shape-form`, `.shape-field`, `.shape-params`, `.shape-hint`, `.shape-error`, `.shape-actions`, `.shape-btn`, `.shape-btn-primary` (paralelas a `.resize-*`).

## Diseño / signaturas finales

### Backend Rust

```rust
// src-tauri/src/commands/shape_mask.rs
#[derive(Debug, serde::Serialize)]
pub struct MaskedImage {
    pub width: u32,
    pub height: u32,
    pub format: String, // siempre "png"
    pub data: Vec<u8>,
}

#[tauri::command]
pub async fn apply_shape_mask(
    data: Vec<u8>,
    shape: String,
    params: serde_json::Value,
) -> Result<MaskedImage, AppError>;
```

Patrón `async + spawn_blocking` idéntico a `remove_background`.

```rust
// src-tauri/src/core/shapes.rs
#[derive(Debug, Default, Deserialize)] #[serde(deny_unknown_fields)]
pub struct CircleParams { pub cx: Option<i32>, pub cy: Option<i32>, pub radius: Option<u32> }
pub struct EllipseParams { pub cx: Option<i32>, pub cy: Option<i32>, pub rx: Option<u32>, pub ry: Option<u32> }
pub struct TriangleParams { pub vertices: Option<[[i32; 2]; 3]> }
pub struct RoundedRectParams { pub x, pub y, pub width, pub height, pub radius (todos Option) }

pub fn in_circle(px, py, cx, cy, r: u32) -> bool;          // i64, sin floats
pub fn in_ellipse(px, py, cx, cy, rx, ry) -> bool;         // f64 (única vía exacta)
pub fn in_triangle(p: [i32;2], v: [[i32;2];3]) -> bool;    // cross product en i64
pub fn in_rounded_rect(px, py, x, y, w, h, radius) -> bool; // distancia a esquina, clamp radio

pub struct MaskedBytes { pub width, pub height, pub data }
pub fn apply_shape_mask_bytes(bytes: &[u8], shape: &str, params: serde_json::Value)
    -> Result<MaskedBytes, AppError>;
```

Dispatch interno con `serde_json::from_value::<XParams>` por rama, validando radio/dimensiones > 0 antes del loop. Píxel intacto si está dentro; `alpha = 0` (preservando RGB) si está fuera. Output encodeado a PNG canónico via `encode_to_png`.

### Errores nuevos

```rust
#[error("forma no soportada: {0}")] InvalidShape(String),
#[error("parámetros inválidos: {0}")] InvalidParams(String),
```

### Frontend

```ts
// src/components/shape-dialog.ts
export interface ShapeDialogCurrent { width: number; height: number }
export function renderShapeDialog(
  parent: HTMLElement,
  current: ShapeDialogCurrent,
): Promise<ShapeChoice | null>;

// src/lib/api.ts
export async function applyShapeMask(
  data: Uint8Array,
  shape: ShapeKind,
  params: ShapeParams,
): Promise<MaskedImage>;
```

`<dialog>` con `<select id="shape-select">` (4 opciones en español) + `<div id="shape-params">` que se regenera al cambiar el select. Inputs `type="number"` opcionales con placeholder `"auto"`. Validación: enteros vía `Number.isInteger`; triangle "todo o nada" (0 o 6 inputs llenos). Errores inline en `#shape-error`.

## Algoritmos en breve

- **`in_circle`**: `(px-cx)² + (py-cy)² <= r²` en `i64` (sin floats).
- **`in_ellipse`**: `((px-cx)/rx)² + ((py-cy)/ry)² <= 1` en `f64` (forma natural para ejes distintos). Devuelve `false` si `rx==0 || ry==0`.
- **`in_triangle`**: sign-of-cross-products. Tres cross products `i64` (`(p-b) × (a-b)`); el punto está dentro si los signos no son simultáneamente positivos y negativos. Borde inclusivo (`d == 0`). Triángulo degenerado → todos en la línea cuentan como dentro (documentado).
- **`in_rounded_rect`**: clamp del radio al `min(w/2, h/2)`. Si `r==0`, rect normal. Si no, anclamos el "centro" del cuarto de círculo al píxel discreto más interior de cada esquina y comparamos distancia² ≤ r².
- **`apply_shape_mask_bytes`**: decode → `to_rgba8()` → dispatch → loop `for y in 0..h { for x in 0..w { if !is_inside(x as i32, y as i32) { pixel[3] = 0 } } }` → `encode_to_png`.

## Tests Rust (14 tests de integración + 10 unitarios)

`src-tauri/tests/shape_mask_test.rs`:
1. `test_circle_inscrito_100x100_4_esquinas_transparentes` — CRITERIO LITERAL del acceptance.
2. `test_circle_con_params_explicitos` — `cx, cy, radius` no por defecto, borde inclusivo.
3. `test_ellipse_con_params` — ejes asimétricos.
4. `test_triangle_default_vertice_superior_visible` — CRITERIO LITERAL del acceptance.
5. `test_triangle_con_vertices_explicitos` — triángulo apuntando hacia abajo.
6. `test_rounded_rect_defaults` — esquinas redondeadas; cuerpo opaco.
7. `test_rounded_rect_radius_cero_es_rect_normal` — degenera a rectángulo simple.
8. `test_shape_desconocida_devuelve_invalid_shape` — `Err(InvalidShape("hexagon"))`.
9. `test_params_invalidos_devuelven_invalid_params` — `radius: "not-a-number"` → `InvalidParams`.
10. `test_radio_cero_devuelve_invalid_params` — `radius: 0` → `InvalidParams("radio debe ser > 0")`.
11. `test_bytes_no_decodificables` — bytes no-imagen → `UnsupportedFormat`.
12. `test_output_es_png_aunque_entrada_sea_jpg` — firma PNG en los 8 primeros bytes incluso si la entrada es JPG.
13. `test_unknown_field_se_rechaza` — `{"raduis": 30}` (typo) → `InvalidParams` (gracias a `deny_unknown_fields`).
14. `test_preserva_rgb_de_pixeles_fuera` — píxel transparente conserva RGB del fondo.

Tests unitarios en `core::shapes` (10):
- `in_circle_centro_dentro`, `in_circle_radio_cero_solo_centro`, `in_circle_borde_inclusivo`.
- `in_ellipse_ejes_principales`, `in_ellipse_radios_cero_es_fuera`.
- `in_triangle_dentro_y_fuera`, `in_triangle_en_borde`, `in_triangle_degenerado_no_panica`.
- `in_rounded_rect_radius_cero_equivale_a_rect`, `in_rounded_rect_radius_clamp_no_panica`.

## Tests frontend (12 tests)

`src/__tests__/shape-dialog.test.ts`:
1. Renderiza el select con las 4 formas y valor inicial `circle`.
2. Cambiar select regenera los inputs específicos de cada forma.
3. Confirm con inputs vacíos resuelve `{ shape: "circle", params: {} }`.
4. Confirm con `radius=30` para circle produce `{ radius: 30 }`.
5. Cancel resuelve `null`.
6. Triangle con 6 vértices construye el array `vertices`.
7. Triangle con vértices parciales muestra error y no confirma.
8. Inputs decimales (1.5) no confirman y muestran error.
9. Limpia el dialog del DOM tras confirm.
10. Limpia el dialog del DOM tras cancel.
11. Ellipse con `rx=80 ry=40` produce params completos.
12. Rounded_rect con `radius=20` produce `{ radius: 20 }`.

## Resultados de las 6 verificaciones

1. `cargo check --manifest-path src-tauri/Cargo.toml` → OK.
2. `cargo test --manifest-path src-tauri/Cargo.toml` → 14 tests integración + 10 unit (shape) + resto (~70) → todos pasan.
3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` → OK, 0 warnings.
4. `npm test --silent` → 13 archivos, 93 tests pasan, 1 skipped.
5. `npx tsc --noEmit` → sin nuevos errores; persiste deuda preexistente en `app_shell.acceptance.test.ts` (tipos node/jsdom) y `resize-dialog.acceptance.test.ts:189` (sin relación con esta feature).
6. `./init.sh` → `[OK] Entorno listo. Puedes empezar a trabajar.`

## Output del último `./init.sh`

```
── 6. Tests del frontend ───────────────────────────────
 ✓ src/__tests__/shape-dialog.test.ts (12 tests) 44ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 10ms
 ...
 Test Files  13 passed (13)
      Tests  93 passed | 1 skipped (94)
[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual

1. `npm run tauri dev`.
2. Click "Abrir", cargar una imagen (PNG/JPG/WebP).
3. Click "Forma". Aparece el dialog con el select inicial en "Círculo" y 3 inputs (`cx`, `cy`, `radius`) con placeholder `auto`.
4. Click "Aceptar" sin tocar nada. El spinner "Aplicando forma…" aparece sobre el canvas; al terminar, la imagen queda recortada en un círculo inscrito y el patrón de ajedrez del fondo se ve en las 4 esquinas.
5. Click "Forma" otra vez, seleccionar "Triángulo" en el select (los inputs se regeneran a `x1 y1 x2 y2 x3 y3`), click "Aceptar" sin rellenar. La imagen queda con un triángulo isósceles apuntando hacia arriba (vértice superior en el centro).
6. Click "Forma" otra vez, seleccionar "Elipse", introducir `rx=80` y `ry=40`, click "Aceptar". La imagen queda recortada con una elipse achatada.
7. Click "Forma" otra vez, seleccionar "Rectángulo redondeado", introducir `radius=20`, click "Aceptar". Las 4 esquinas redondeadas dejan transparente solo el redondeo; el cuerpo queda intacto.
8. Click "Forma" otra vez, click "Cancelar". El dialog se cierra y la imagen no cambia.

## Estado final en `feature_list.json`

Feature #8 `shape_mask` → `status: "in_progress"` (esperando review).
