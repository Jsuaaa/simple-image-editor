# Tester independiente — Feature #6 `crop_image`

Tests escritos sin mirar el cuerpo del implementer en `src-tauri/src/commands/crop.rs`
ni el informe `progress/impl_crop_image.md`. Solo se leyeron firmas públicas
(`pub struct CroppedImage`, `pub fn crop_image(...)` y los `export function`
de `src/lib/selection.ts`), `feature_list.json#6`, `progress/research_crop_image.md`
(para conocer signaturas), `docs/architecture.md`, `docs/conventions.md`,
`docs/verification.md`, `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs` y
`src-tauri/src/error.rs`.

## Tests Rust añadidos — `src-tauri/tests/crop_acceptance_test.rs`

12 tests, todos PASAN, cada uno cubre un criterio independiente:

| # | Nombre del test | Criterio cubierto |
|---|-----------------|-------------------|
| 1 | `crop_mitad_superior_devuelve_100x50_png` | "Confirmar la selección invoca `crop_image(data, x, y, width, height)`" + `result.width/height/format == "png"` + el PNG re-decodifica con esas dimensiones |
| 2 | `crop_centrado_devuelve_50x50` | Recorte interior arbitrario (50x50) — happy path con offset (25,25) |
| 3 | `crop_border_aligned_esquina_inferior_derecha_es_valido` | Caso límite `x+w == img_w` y `y+h == img_h` NO debe disparar `OutOfBounds` |
| 4 | `crop_fuera_de_bounds_eje_x_devuelve_outofbounds` | "El backend valida que la región esté dentro de la imagen original; si no, error". Verifica todos los 6 campos del struct variant `AppError::OutOfBounds` |
| 5 | `crop_fuera_de_bounds_eje_y_devuelve_outofbounds` | Análogo eje Y con `y+h > img_h` |
| 6 | `crop_0x0_devuelve_invalid_dimensions` | "Recorte 0x0" → `AppError::InvalidDimensions(0, 0)` |
| 7 | `crop_ancho_cero_devuelve_invalid_dimensions` | Ancho 0, alto positivo → `InvalidDimensions(0, 10)` |
| 8 | `crop_alto_cero_devuelve_invalid_dimensions` | Ancho positivo, alto 0 → `InvalidDimensions(10, 0)` |
| 9 | `crop_bytes_no_decodificables_devuelve_error_de_decode` | Bytes basura → `UnsupportedFormat(_)` o `Internal(_)` (no panic) |
| 10 | `crop_protege_contra_overflow_u32` | `x = u32::MAX-1`, `w = 10` → `OutOfBounds` sin panic (verifica `checked_add`) |
| 11 | `crop_preserva_pixeles_del_cuadrante_superior_izquierdo` | Fixture 4x4 con 4 esquinas de color distinto + negro en el resto; tras `crop(0,0,2,2)` el pixel (0,0) sigue siendo rojo, (1,0)/(0,1)/(1,1) negros. Asegura que los píxeles devueltos son los correctos, no shuffles |
| 12 | `crop_reencodea_jpeg_a_png` | Entrada JPEG → `result.format == "png"` y los 4 primeros bytes son la firma PNG `[0x89, 0x50, 0x4E, 0x47]` |

Helpers locales: `red_png(w,h)`, `jpeg_buffer(w,h)`, `patterned_png_4x4()`, `decode(&[u8])`.

Imports usados: `use simple_image_editor_lib::{crop_image, AppError, CroppedImage};` (confirmado vía `src-tauri/src/lib.rs`).

## Tests frontend añadidos — `src/__tests__/selection.acceptance.test.ts`

11 tests, todos PASAN.

| # | Nombre del test | Criterio cubierto |
|---|-----------------|-------------------|
| 1 | `toCanvasCoords ... canvas 400x200 con rect 200x100 → factor 2 en cada eje` | Mapeo viewport→canvas, ratio 2 en ambos ejes |
| 2 | `toCanvasCoords ... canvas 400x200 con rect 100x50 → factor 4` | Pixel ratio alto (canvas backing 4x del rect CSS) |
| 3 | `canvasToImage ... centro del rendered cae en el centro de la imagen (imgW/imgH = 400)` | Mapeo canvas→imagen, punto en el centro del rendered con escalado x4 |
| 4 | `canvasToImage ... origen del rendered se traduce a (0,0) en imagen` | Punto en la esquina del rendered → origen de la imagen |
| 5 | `normalizeRect ... drag invertido: start=(80,60), current=(20,30)` | Drag arriba-izquierda invertido → `{x:20,y:30,w:60,h:30}` |
| 6 | `normalizeRect ... drag normal: start=(10,10), current=(50,40)` | Drag normal → `{x:10,y:10,w:40,h:30}` |
| 7 | `normalizeRect ... punto idéntico: start=current=(50,50)` | Click sin drag → rect 0x0 |
| 8 | `clampRectToImage ... rect totalmente dentro: {x:10,y:10,w:50,h:50} con 200x200` | Sin cambios |
| 9 | `clampRectToImage ... rect parcialmente fuera (derecha+abajo): {x:150,y:150,w:100,h:100} con 200x200` | `{x:150,y:150,w:50,h:50}` |
| 10 | `clampRectToImage ... rect con x/y negativos: {x:-10,y:-10,w:50,h:50} con 200x200` | `{x:0,y:0,w:40,h:40}`. La firma usa `number`, así que negativos son válidos como input |
| 11 | `clampRectToImage ... rect completamente fuera: {x:300,y:300,w:50,h:50} con 200x200` | `width=0, height=0`. Aceptamos `x ∈ {0, 200}` e `y ∈ {0, 200}` (la convención del implementer fija el origen en `imgW/imgH=200` por clamp del origen + width 0) |

## Resultado de la ejecución

### Backend (Rust)
- `cargo test --manifest-path src-tauri/Cargo.toml`: **76 passed, 0 failed** (incluye 12 nuevos + 64 previos).
- Solo los nuevos: `cargo test --manifest-path src-tauri/Cargo.toml --test crop_acceptance_test` → `12 passed, 0 failed`.

### Frontend (Vitest)
- `npm test --silent`: **65 passed, 1 skipped** (incluye 11 nuevos + 54 previos). 0 failed.
- Solo los nuevos: `npm test --silent -- src/__tests__/selection.acceptance.test.ts` → `11 passed`.

## Discrepancias detectadas vs. spec

Ninguna bloqueante. Dos observaciones menores:

1. **`clampRectToImage` con rect totalmente fuera**: la implementación devuelve
   `{x: 200, y: 200, width: 0, height: 0}` (clamp del origen a `imgW/imgH`).
   El research §9 dice "width==0 && height==0" sin fijar dónde queda el origen.
   El test #11 acepta ambas convenciones (`x ∈ {0, 200}`). Es un detalle de
   implementación, no contradice la spec.

2. **`crop_image` con bytes no decodificables**: el test #9 acepta tanto
   `AppError::UnsupportedFormat(_)` como `AppError::Internal(_)` (la spec del
   research §4 dice "decode_with_format propaga `UnsupportedFormat`", pero
   no se compromete a una variante exacta para todos los inputs de basura).
   En la práctica los bytes `vec![0u8; 8]` resuelven a una de las dos —
   ambas son aceptables por el contrato del comando.

## Confirmación de criterios

Criterios 1-6 del `feature_list.json#6` son **verificables y verificados**:

1. "Al pulsar 'Recortar', el cursor entra en modo selección; arrastrar pinta
   el rectángulo de selección" → cubierto por los tests existentes
   `src/__tests__/crop-mode.test.ts` (no son míos; verificados vía `npm test`
   global verde). Mi suite añade defensa adicional a las funciones puras
   sobre las que descansa el componente: `toCanvasCoords`, `normalizeRect`,
   `clampRectToImage`, `canvasToImage`.
2. "Confirmar la selección invoca `crop_image(data, x, y, width, height)`
   en el backend" → la signatura está confirmada por mis tests Rust (12
   invocaciones del comando con esa signatura exacta).
3. "El backend valida que la región esté dentro de la imagen original; si
   no, error" → tests #3 (caso límite), #4 (eje X), #5 (eje Y) y #10
   (overflow) cubren todas las rutas de validación.
4. "src-tauri/src/commands/crop.rs implementa el comando" → confirmado
   (`pub fn crop_image` re-exportado en `lib.rs`).
5. "Tests Rust cubren: recorte válido, recorte fuera de bounds, recorte
   0x0" → tests #1, #2, #3 (válido), #4, #5 (fuera de bounds), #6, #7, #8
   (0x0, 0xH, Wx0).
6. "Test de UI manual documentado" → no aplica al tester (es trabajo del
   implementer en `progress/impl_crop_image.md`).

## Recomendación para el reviewer

- El implementer ha respetado la signatura del research y los tests
  cruzados pasan. No detecto código que se ajuste a los tests (mis tests
  son independientes y descubren las mismas garantías).
- Sugerencia menor para futuras features: clarificar en `docs/conventions.md`
  o en el research la convención de origen para `clampRectToImage` cuando
  el rect cae completamente fuera (cosmética; no afecta corrección).
