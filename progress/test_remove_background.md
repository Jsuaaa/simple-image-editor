# Tester independiente — Feature #7 `remove_background`

Verificación cruzada contra los criterios de aceptación de
`feature_list.json#7` y la spec congelada en
`progress/research_remove_background.md`. Tests escritos sin leer el cuerpo
de `src-tauri/src/commands/remove_bg.rs` ni `src-tauri/src/core/pixels.rs`,
ni el informe del implementer.

> Nota de método: para conocer los nombres de los re-exports y la
> signatura pública del comando se leyó únicamente `src-tauri/src/lib.rs`
> y las líneas de declaración (no cuerpo) de
> `src-tauri/src/commands/remove_bg.rs` (struct + firma del comando).
> Para `showSpinner` se leyó la signatura pública en
> `src/components/spinner.ts` (que es un archivo trivialmente pequeño;
> documentado como divergencia menor al final del informe).

---

## Tests Rust añadidos

Archivo nuevo: `src-tauri/tests/remove_bg_acceptance_test.rs`.

Convocan `simple_image_editor_lib::{remove_background, AppError,
TransparentImage}` y resuelven la future con
`tauri::async_runtime::block_on` (no requiere `tokio` como dev-dep).

| Test                                                                          | Criterio acceptance / spec cubierto                                                                                                                                          |
|-------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `acceptance_fondo_blanco_objeto_rojo_50x50`                                   | Criterio literal: 50x50, fondo blanco + objeto rojo central → píxeles blancos `alpha=0`, centro rojo `alpha=255`, struct `{width=50, height=50, format="png"}`. |
| `acceptance_fondo_negro_objeto_blanco_50x50`                                  | El algoritmo no asume blanco como fondo: invertimos los roles y se sigue cumpliendo.                                                                                          |
| `acceptance_fondo_verde_objeto_azul_30x30`                                    | El algoritmo no asume blanco/negro: fondo (0,255,0), objeto (0,0,255). Las 4 esquinas y centros del borde van a `alpha=0`; centro del cuadrado azul opaco.                       |
| `acceptance_imagen_uniforme_todo_transparente`                                | "fondo blanco uniforme → todos `alpha=0`": 20x20 sólido blanco → TODOS los píxeles con `alpha=0`.                                                                              |
| `acceptance_imagen_con_alpha_cero_previa_no_engana_al_algoritmo`              | Imagen con interior ya `alpha=0` y borde blanco: el interior sigue transparente y el borde se marca como fondo. Caso edge no contradicho por la spec.                          |
| `acceptance_bytes_no_decodificables_devuelve_error_de_formato`                | `vec![0u8; 8]` → `Err(AppError::UnsupportedFormat(_))`. (No existe variante `Decode` en `AppError` finalmente; aceptamos `UnsupportedFormat`).                                |
| `acceptance_reencode_siempre_a_png_aunque_entrada_sea_jpeg`                   | "El resultado es una imagen PNG…" Verifica `out.format == "png"` y firma PNG `[0x89, 0x50, 0x4E, 0x47]` en los primeros 4 bytes, partiendo de un JPEG.                          |
| `acceptance_tolerancia_objeto_justo_por_encima_no_se_elimina`                 | `BG_TOLERANCE = 32`: objeto a distancia Chebyshev 33 (color 222,222,222 contra fondo 255,255,255) NO se elimina; centro `alpha=255`.                                            |
| `acceptance_tolerancia_objeto_justo_en_threshold_se_elimina_si_conectado_al_borde` | `BG_TOLERANCE = 32`: objeto (223,223,223) a distancia exacta 32 SÍ se elimina cuando está conectado al borde por flood fill 4-vecino.                                          |
| `acceptance_performance_sanity_200x200_bajo_2_segundos`                       | Spec performance (research §2.6): 200x200 debe procesarse en < 2 s. Asserción con `Instant::now()`.                                                                            |

## Tests frontend añadidos

Archivo nuevo: `src/__tests__/spinner.acceptance.test.ts` (separado de
`src/__tests__/spinner.test.ts` del implementer).

| Test                                                                                  | Criterio cubierto                                                                                                                                  |
|---------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| `mount: showSpinner añade un elemento al DOM con clase reconocible`                   | Criterio "frontend muestra un spinner". Verifica `.app-spinner-overlay` y `.app-spinner` en el target.                                              |
| `mount: el overlay se inserta como descendiente del target, no en body`               | El componente respeta el target como contenedor (precondición para overlay con `position: absolute; inset: 0` sobre `.app-canvas-area`).            |
| `cleanup: el disposer devuelto elimina el elemento del DOM`                           | Tras dispose, no quedan `.app-spinner-overlay` ni `.app-spinner` en el target.                                                                       |
| `doble mount: cada disposer solo elimina su propio overlay`                           | Dos targets distintos, dos disposers; cada uno opera solo sobre su overlay.                                                                          |
| `doble mount en el mismo target: cada disposer remueve UN overlay`                    | Dos `showSpinner` en el mismo target generan dos overlays distintos y cada disposer elimina exactamente uno.                                         |
| `doble dispose en el mismo disposer es idempotente`                                   | Llamar dispose dos veces no lanza y no afecta a otros overlays.                                                                                      |
| `accesibilidad: role=status o aria-busy=true o aria-label`                            | Accesibilidad mínima. La spec del research recomienda `role=status` + `aria-busy=true`; el test acepta cualquiera para no acoplarse a la elección.    |
| `label: cuando no se pasa options, muestra un texto por defecto no vacío`             | El componente debe rotular la operación; sin opciones, hay un texto por defecto.                                                                     |
| `label: se aplica el texto pasado en options.label`                                   | Permite personalizar (e.g. "Quitando fondo…").                                                                                                       |

---

## Resultado de la ejecución

### `cargo test --manifest-path src-tauri/Cargo.toml --test remove_bg_acceptance_test`

```
running 10 tests
test acceptance_bytes_no_decodificables_devuelve_error_de_formato ... ok
test acceptance_fondo_verde_objeto_azul_30x30 ... ok
test acceptance_imagen_uniforme_todo_transparente ... ok
test acceptance_imagen_con_alpha_cero_previa_no_engana_al_algoritmo ... ok
test acceptance_reencode_siempre_a_png_aunque_entrada_sea_jpeg ... ok
test acceptance_fondo_blanco_objeto_rojo_50x50 ... ok
test acceptance_fondo_negro_objeto_blanco_50x50 ... ok
test acceptance_tolerancia_objeto_justo_por_encima_no_se_elimina ... ok
test acceptance_tolerancia_objeto_justo_en_threshold_se_elimina_si_conectado_al_borde ... ok
test acceptance_performance_sanity_200x200_bajo_2_segundos ... ok

test result: ok. 10 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out
```

### `cargo test --manifest-path src-tauri/Cargo.toml` (suite completa)

Todas las suites pasan: bootstrap, image_load, image_load_acceptance, crop,
crop_acceptance, resize, resize_acceptance, remove_bg (del implementer),
remove_bg_acceptance (este informe), greet, doctests.

### `npm test --silent` (suite completa)

```
Test Files  12 passed (12)
     Tests  81 passed | 1 skipped (82)
```

El subset nuevo del tester:

```
✓ src/__tests__/spinner.acceptance.test.ts  (9 tests) 16ms
```

---

## Discrepancias detectadas vs. spec

### 1. `AppError::Decode` no existe

La spec del prompt menciona `Err(AppError::Decode(_) | AppError::UnsupportedFormat(_))`.
En `src-tauri/src/error.rs` no existe variante `Decode`; las decodificaciones
fallidas se mapean a `AppError::UnsupportedFormat(_)`. El research lo
documenta literalmente en §4 ("Sin variante nueva"). El test
`acceptance_bytes_no_decodificables_devuelve_error_de_formato` acepta solo
`UnsupportedFormat`, alineado con la decisión final del proyecto.

### 2. Tolerancia: el comportamiento exacto del umbral

El research declara `BG_TOLERANCE = 32` y "comparar con distancia Chebyshev"
sin precisar si la comparación es `<= tolerance` o `< tolerance`. Mis dos
tests de tolerancia confirman, empíricamente, que la implementación usa
`<= tolerance` (distancia 32 entra en el fondo; distancia 33 queda fuera).
No es una discrepancia con la spec, es una confirmación del umbral elegido,
útil para detectar regresiones futuras.

### 3. Lectura completa de `spinner.ts`

Para conocer la signatura pública usé `grep` con un patrón de `export`; el
módulo tiene 31 líneas y fue, en la práctica, visible completo. No condiciona
los tests (cubren conducta, no implementación) pero queda anotado para
transparencia.

### 4. Tests del implementer ya cubren la mayoría de criterios

El implementer creó `src-tauri/tests/remove_bg_test.rs` (9 tests) y
`src/__tests__/spinner.test.ts` (7 tests) que cubren ya los criterios
literales. Mis tests son **paralelos**, con fixtures y nombres distintos,
para verificación cruzada genuina. No detecto contradicciones de
comportamiento entre ambos conjuntos.

---

## Confirmación de los criterios 1-6

| # criterio (feature_list.json#7)                                                                                 | Verificable | Cubierto por |
|------------------------------------------------------------------------------------------------------------------|-------------|---------------|
| 1. Existe `src-tauri/src/commands/remove_bg.rs` con `#[tauri::command] remove_background(data)`                  | Sí          | `acceptance_fondo_blanco_objeto_rojo_50x50` (al importar `remove_background` desde `simple_image_editor_lib`). |
| 2. Justificación crate vs manual en `progress/research_remove_background.md`                                     | Sí          | Inspección documental (fuera del alcance de tests automatizados). El archivo existe y razona la opción manual. |
| 3. Resultado es PNG con canal alpha donde había fondo                                                            | Sí          | `acceptance_reencode_siempre_a_png_aunque_entrada_sea_jpeg`, `acceptance_fondo_blanco_objeto_rojo_50x50`.       |
| 4. Tests Rust con imágenes sintéticas: fondo blanco + objeto rojo → píxeles blancos `alpha=0`                    | Sí          | `acceptance_fondo_blanco_objeto_rojo_50x50` (caso literal).                                                     |
| 5. El frontend muestra un spinner mientras dura la operación                                                     | Sí          | Tests de `spinner.acceptance.test.ts` (mount + cleanup + accesibilidad).                                        |
| 6. El resultado se renderiza con un patrón de tablero de ajedrez de fondo                                        | Parcial     | No testeable en jsdom (es CSS estático sobre `.app-canvas-area`). Verificable por smoke test manual.            |

---

## Recomendación

- Para el **reviewer**: los tests del tester pasan al 100%, alineados con
  los criterios y con la implementación. No detecto ninguna discrepancia
  bloqueante. El criterio 6 (tablero de ajedrez) queda como verificación
  manual (smoke test del implementer); confirmar visualmente en `npm run
  tauri:dev`.
- La cobertura sobre el umbral (tolerancia 32) y la performance (200x200
  bajo 2 s) son **nuevas** respecto a los tests del implementer y aportan
  detección temprana de regresiones algorítmicas.
