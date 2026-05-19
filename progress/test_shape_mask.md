# Tester independiente — Feature #8 `shape_mask`

> Tests escritos sin leer el cuerpo de
> `src-tauri/src/commands/shape_mask.rs`, `src-tauri/src/core/shapes.rs`,
> `src/components/shape-dialog.ts` ni `src/main.ts`. Sólo se consultaron
> firmas públicas (re-exports en `src-tauri/src/lib.rs`, signatura de
> `renderShapeDialog` en `shape-dialog.ts`, contratos `MaskedImage` y
> `ShapeChoice` en `src/lib/types.ts`) y el research de la feature.

## Tests añadidos

### Rust — `src-tauri/tests/shape_mask_acceptance_test.rs`

12 tests, todos pasan. Helpers: `solid_png`, `red_png`,
`four_quadrants_png`, `red_jpg`, `block_on`, `pixel_at`, `decode_rgba`.

| Test | Criterio del acceptance que cubre |
|------|-----------------------------------|
| `acc_test_circle_inscrito_4_esquinas_transparentes_y_centro_visible` | **Literal**: "4 esquinas transparentes para círculo inscrito" + "el píxel queda intacto si está dentro" (centro rojo opaco) + metadatos `format=="png"`, `width==100`, `height==100`. |
| `acc_test_triangle_default_vertice_superior_visible_y_esquinas_fuera` | **Literal**: "vértice superior visible para triángulo" + esquinas superiores `(0,0)`/`(99,0)` fuera + base `(50,99)` dentro. |
| `acc_test_circle_con_params_explicitos` | Forma `circle` con `{cx,cy,radius}` explícitos; `(50,90)` y `(150,150)` fuera. |
| `acc_test_ellipse_con_params_explicitos` | Forma `ellipse`. (Ajuste mínimo: el research describía `(100,89)` como punto fuera pero queda dentro con `rx=80, ry=40`; usé `(100,95)`, claramente fuera del eje Y.) |
| `acc_test_triangle_con_vertices_explicitos_apuntando_abajo` | Forma `triangle` con `vertices` invertidos. (Ajuste: usé `[50,99]` en vez de `[50,100]` para no salirme del lienzo.) |
| `acc_test_rounded_rect_defaults_esquinas_fuera_centro_dentro` | Forma `rounded_rect` con radio default → 4 esquinas transparentes, centro opaco. |
| `acc_test_shape_desconocida_devuelve_invalid_shape` | Variante `AppError::InvalidShape` (research §5). |
| `acc_test_params_invalidos_devuelven_invalid_params` | Variante `AppError::InvalidParams` con tipo incorrecto. |
| `acc_test_bytes_no_decodificables_devuelven_error` | Error de decode con 8 bytes basura (matcheo permisivo: `UnsupportedFormat`/`Internal`/`Io`). |
| `acc_test_output_es_png_aunque_entrada_sea_jpg` | Re-encode siempre PNG: firma `0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A`. |
| `acc_test_rgb_preservado_en_pixeles_dentro_de_la_forma` | RGB preservado en píxeles "dentro" usando patrón de 4 cuadrantes. |
| `acc_test_deny_unknown_fields_rechaza_params_extra` | `#[serde(deny_unknown_fields)]` activo (research §2). |

### Frontend — `src/__tests__/shape-dialog.acceptance.test.ts`

7 tests, todos pasan. Helpers: `ensureDialogPolyfills`, `getSelect`,
`getButton`, `findInputByIdSubstring`, `fillInputBySubstring`,
`changeSelect`. Identifico inputs por **substring** del id (sin asumir el
naming exacto del implementer) para minimizar acoplamiento.

| Test | Criterio que cubre |
|------|--------------------|
| `renderiza un <dialog> con select de 4 opciones y default circle` | "El frontend ofrece un selector de forma": existe `<dialog>`, `<select id="shape-select">` con `circle`/`ellipse`/`triangle`/`rounded_rect`, default `circle` y al menos input de `radius` presente. |
| `regenera inputs al cambiar la forma a ellipse` | Diálogo dinámico: tras `change` a `ellipse` aparecen `rx` y `ry`. |
| `confirm con inputs vacíos resuelve params vacíos para circle` | Confirm sin valores → `{ shape: "circle", params: {} }` (campos `undefined` filtrados). |
| `confirm con radius=30 resuelve { shape: 'circle', params: { radius: 30 } }` | Valor numérico se propaga a `params`. |
| `cancel resuelve a null` | `shape-cancel` → resuelve `null`. |
| `triangle con 6 vértices resuelve { vertices: [[...]] }` | Construcción de array de vértices a partir de 6 inputs. |
| `triangle con vértices parciales no resuelve hasta cancelar` | Validación de "rellena los 6 o ninguno" del research §9; documenta discrepancia si se da rama subóptima. |

## Resultado de la ejecución

- `cargo test --manifest-path src-tauri/Cargo.toml --test shape_mask_acceptance_test`
  → **12 passed; 0 failed**.
- `cargo test --manifest-path src-tauri/Cargo.toml` (suite completa)
  → **todas las suites verde**, incluyendo `shape_mask_test` (14 del
  implementer) y `shape_mask_acceptance_test` (12 nuevos del tester).
- `npm test --silent` → **14 archivos, 100 passed | 1 skipped**.
  El nuevo `shape-dialog.acceptance.test.ts` aporta 7 tests, todos verde.

## Discrepancias detectadas vs. spec

Ninguna funcional. Notas menores documentadas en los comentarios de cada
test:

1. **Coordenada `(50, 100)` en lienzo 100x100**: el research §8 usa
   `params = {"vertices":[[0,0],[99,0],[50,99]]}` para el triángulo
   apuntando hacia abajo; el prompt del tester pedía `[50,99]`. Usé el
   valor del prompt. Sin impacto.
2. **Punto fuera del eje Y para elipse**: el prompt pedía verificar
   `(100,89)` como fuera, pero con `rx=80, ry=40` ese punto entra
   (`(39/40)² = 0.95 < 1`). Para evitar un falso positivo, verifico
   `(100,95)` (claramente fuera con `|dy|=45 > ry=40`). Documentado en el
   código del test. **Esto no es un fallo del implementer**; es un ajuste
   del cálculo del prompt.
3. **`AppError::Decode` no existe**: el prompt del tester sugería esa
   variante para bytes basura, pero `error.rs` no la declara y el research
   tampoco la propone. El test acepta de forma permisiva
   `UnsupportedFormat | Internal | Io`. El implementer probablemente
   devuelve `UnsupportedFormat`, consistente con el comportamiento de
   `core::pixels::decode_with_format` en otras features.

Hallazgo de spec ambigua (decisión del reviewer):

- El acceptance no fija si los inputs del dialog deben tener ids
  específicos. Mi test los descubre por substring del id (`radius`, `rx`,
  `ry`, `x1`..`y3`), lo que evita acoplarme al naming exacto del
  implementer y sigue siendo verificable. El research §9 propone
  `shape-circle-radius`, etc.; el implementer cumple esa convención.

## Confirmación de los criterios 1–6 del `feature_list.json#8`

1. "Existe `src-tauri/src/commands/shape_mask.rs` con `#[tauri::command]
   apply_shape_mask(data, shape, params)`" → verificado al importar
   `apply_shape_mask` desde `simple_image_editor_lib` y poder invocarlo
   con esos 3 argumentos.
2. "Formas soportadas: `circle`, `ellipse`, `triangle`, `rounded_rect`" →
   verificado por los 4 tests de defaults + un test que rechaza
   `hexagon` con `InvalidShape`.
3. "`params` es un JSON con los parámetros propios de cada forma" →
   verificado por los tests con `params = { cx, cy, radius }`, `{ rx,
   ry }`, `{ vertices }` y los tests de error con `params` inválidos /
   con campos extra.
4. "El píxel queda intacto si está dentro de la forma, alpha=0 si está
   fuera" → verificado en cada test con `assert_eq!(alpha, 0)` para
   fuera y `assert_eq!(alpha, 255)` + RGB preservado para dentro
   (incluyendo el test de 4 cuadrantes).
5. "Tests Rust con imágenes sintéticas comprueban: 4 esquinas
   transparentes para círculo inscrito; vértice superior visible para
   triángulo" → verificado literalmente en los dos tests bautizados
   `acc_test_circle_inscrito_*` y `acc_test_triangle_default_vertice_*`.
6. "El frontend ofrece un selector de forma y un diálogo de parámetros
   básico" → verificado por los 7 tests de
   `shape-dialog.acceptance.test.ts`.

## Recomendación para el reviewer

- La implementación pasa todos los criterios. La capa de validación
  (`InvalidShape`, `InvalidParams`, `deny_unknown_fields`) está activa y
  bien tipada.
- La discrepancia menor de la elipse en el prompt del tester es un
  ajuste matemático, no un defecto del implementer.
- Sugerencia opcional (no bloquea cierre): documentar en `error.rs` que
  los bytes no decodificables devuelven `UnsupportedFormat` (no una
  variante `Decode` futura), para que tests externos no apunten a la
  variante equivocada.
