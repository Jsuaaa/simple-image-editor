# Tester independiente — Feature #5 `resize_image`

## Contexto

- Tests escritos sin leer `src-tauri/src/commands/resize.rs`,
  `progress/impl_resize_image.md`, ni el cuerpo de
  `src/components/resize-dialog.ts`. Solo se consultaron firmas públicas
  (`renderResizeDialog`, `ResizeDialogResult`, `ResizeDialogCurrent`,
  `resize_image`, `ResizedImage`) y la variante final
  `AppError::InvalidDimensions` en `src-tauri/src/error.rs`.
- Fuentes de decisión: `feature_list.json#5`,
  `progress/research_resize_image.md`, `docs/{architecture,conventions,verification}.md`.

## Tests Rust añadidos

Archivo: `src-tauri/tests/resize_acceptance_test.rs`.

| Test                                                                  | Criterio del acceptance que cubre                                                       |
|-----------------------------------------------------------------------|------------------------------------------------------------------------------------------|
| `reduces_to_exact_dimensions_when_keep_aspect_false`                  | "Tests Rust cubre: reducción" + signatura `resize_image(data, w, h, keep_aspect)`        |
| `enlarges_to_exact_dimensions_when_keep_aspect_false`                 | "Tests Rust cubre: ampliación"                                                           |
| `keep_aspect_square_bbox_clamps_to_width_limit`                       | "keep_aspect=true: se calcula el alto a partir del ancho preservando ratio"              |
| `keep_aspect_low_bbox_clamps_to_height_limit`                         | "(o viceversa si el alto fue el solicitado)"                                             |
| `no_keep_aspect_breaks_ratio_to_exact_dimensions`                     | "Tests Rust cubre: keep_aspect false"                                                    |
| `rejects_zero_width_with_invalid_dimensions_error`                    | "Rechaza width/height <= 0 con error claro" (`AppError::InvalidDimensions(0, 100)`)      |
| `rejects_zero_height_with_invalid_dimensions_error`                   | idem para `(100, 0)`                                                                     |
| `rejects_non_decodable_bytes_with_format_or_decode_error`             | Defensa frente a bytes opacos (path de error del decode, no panic)                        |
| `lanczos3_preserves_central_luminance_when_shrinking_circle`          | "Algoritmo de interpolación: Lanczos3 por defecto" (sanity de que el filtro corre)        |
| `output_is_always_png_even_when_input_is_jpeg`                        | Contrato decidido en research: el backend siempre devuelve PNG canónico (`format: "png"`) |

Helpers locales in-memory (`solid_png`, `circle_png`, `jpeg_buffer`,
`decode`); sin `tempfile` (el comando recibe `data: Vec<u8>`, no archivos).

## Tests frontend añadidos

Archivo: `src/__tests__/resize-dialog.acceptance.test.ts`.

| Test                                                                  | Criterio del acceptance que cubre                                                                 |
|-----------------------------------------------------------------------|----------------------------------------------------------------------------------------------------|
| `renders dialog with width, height and keep-aspect controls prefilled`| "diálogo modal (input ancho/alto + checkbox keep_aspect)" + prefill desde `current`                |
| `resolves with overridden width and default height when confirmed`    | Wiring del confirm → emite `{ width, height, keepAspect }`                                         |
| `resolves to null when cancelled`                                     | El botón Cancelar cierra sin valor (la API documentada del componente)                             |
| `propagates keepAspect=false when checkbox is unchecked before confirm`| El checkbox keep_aspect se propaga correctamente al resultado                                      |
| `does not resolve when width is 0 (invalid) until cancelled`          | Validación cliente: dimensiones inválidas no cierran el diálogo (defensa en profundidad con backend) |

Polyfills idempotentes de `HTMLDialogElement.{showModal, show, close}` en el
archivo (además de los ya existentes en `vitest.setup.ts`), por robustez.

## Resultado de la ejecución

- `cargo test --manifest-path src-tauri/Cargo.toml`:
  - **Mis tests (`resize_acceptance_test.rs`)**: 10 pasan, 0 fallan.
  - Total del suite Rust: tests unitarios + integración pasan todos
    (incluye el `resize_test.rs` del implementer con 10/10 verdes).
- `npm test --silent`:
  - **Mis tests (`resize-dialog.acceptance.test.ts`)**: 5 pasan, 0 fallan.
  - Total del suite frontend: 35 passed | 1 skipped (36) — el `skipped` es
    de `app_shell.acceptance.test.ts`, no introducido por mí.

## Discrepancias detectadas vs. spec

Ninguna. Observaciones positivas:

- El implementer respetó el esquema C (bbox fit) del research: la prueba
  asimétrica con bbox `(200, 50, true)` sobre imagen 2:1 devuelve `100x50`,
  exactamente como dice el criterio "o viceversa si el alto fue el
  solicitado".
- El backend devuelve siempre `format: "png"` y la firma `0x89 0x50 0x4E
  0x47` está en `data[0..4]` aunque la entrada sea JPEG. Consistente con el
  contrato documentado en `research_resize_image.md §4`.
- Sobre la validación cliente de `width=0`: el test marcó rama (a) — el
  diálogo NO resuelve hasta que el usuario cancela. Es la rama deseable
  (defensa en profundidad antes del backend). No se emitió `console.warn`.
- El error `InvalidDimensions` lleva los argumentos en el orden esperado
  (`(width, height)`); `matches!(err, AppError::InvalidDimensions(0, 100))`
  pasa exactamente.

## Criterios 1-6 de aceptación: verificabilidad

| # | Criterio                                                                                              | Estado     |
|---|--------------------------------------------------------------------------------------------------------|------------|
| 1 | `src-tauri/src/commands/resize.rs` con `#[tauri::command] resize_image(data, width, height, keep_aspect)` | Verificado por el re-export que mis tests importan (`simple_image_editor_lib::resize_image`) y el `cargo test` verde. |
| 2 | Con `keep_aspect == true`, se calcula la dimensión limitante preservando ratio                          | Verificado por `keep_aspect_square_bbox_clamps_to_width_limit` y `keep_aspect_low_bbox_clamps_to_height_limit`. |
| 3 | Algoritmo Lanczos3 por defecto (vía crate `image`)                                                     | Verificado indirectamente por `lanczos3_preserves_central_luminance_when_shrinking_circle` (la luminancia central se preserva, lo que no ocurre si el filtro devolviera ceros o si fuera Nearest sobre un círculo). |
| 4 | Rechaza `width/height <= 0` con error claro                                                            | Verificado por `rejects_zero_width_with_invalid_dimensions_error` y `rejects_zero_height_with_invalid_dimensions_error` (variante `AppError::InvalidDimensions(u32, u32)`). |
| 5 | Tests Rust cubren reducción, ampliación, keep_aspect true/false, dimensiones inválidas                  | Mis 10 tests cubren todos esos ejes; los 10 tests del implementer también pasan. |
| 6 | El frontend conecta un diálogo modal (input ancho/alto + checkbox keep_aspect) al botón "Redimensionar" | Verificado parcialmente: mis 5 tests demuestran que `renderResizeDialog` existe con la signatura documentada y expone los inputs/botones con los IDs esperados (`resize-width`, `resize-height`, `resize-keep-aspect`, `resize-confirm`, `resize-cancel`). El wiring concreto al botón `btn-resize` desde `main.ts` no se verifica desde tests unitarios (es smoke manual). |

## Recomendación para el reviewer

- Aceptación cubierta de extremo a extremo en backend y componente de UI.
- Sin discrepancias materiales; el implementer respetó el research.
- Antes de cerrar, comprobar manualmente el wiring `btn-resize → renderResizeDialog → resizeImage`
  en `main.ts` (acceptance criterio 6) — no testeable sin `npm run tauri dev`.
