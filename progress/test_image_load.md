# Tester independiente — Feature #3 `image_load`

> Tests escritos a partir de `feature_list.json#3` y
> `progress/research_image_load.md`, SIN leer el código del implementer
> (`src-tauri/src/commands/image_load.rs`) ni su archivo de tests
> (`src-tauri/tests/image_load_test.rs`).

## Archivo añadido

- `src-tauri/tests/image_load_acceptance_test.rs` — suite de integración
  independiente.

No se modificó ningún archivo de producción ni se añadieron dependencias
nuevas (`tempfile`, `image` ya estaban en `src-tauri/Cargo.toml`).

## Tests añadidos y criterio de aceptación cubierto

| Test | Criterio de `feature_list.json#3` |
|---|---|
| `test_load_image_returns_png_metadata_for_png_input` | "Formatos soportados: PNG", struct `{ width, height, format, data }` |
| `test_load_image_returns_jpg_metadata_for_jpg_input` | "Formatos soportados: JPG" |
| `test_load_image_returns_webp_metadata_for_webp_input` | "Formatos soportados: WebP" |
| `test_load_image_returns_file_not_found_for_missing_path` | "tests cubre: ... rechazar archivo inexistente" |
| `test_load_image_rejects_unsupported_or_corrupt_bytes` | "tests cubre: ... rechazar formato no soportado" |
| `test_load_image_rejects_files_above_50_mib` | "Rechazar archivos > 50 MB con error claro" |
| `test_load_image_data_starts_with_png_signature_when_input_is_jpg` | Decisión del research (Opción 2 = PNG canónico re-encodeado) |

### Decisiones de diseño en los tests

- **WebP**: el research sugería marcarlo `#[ignore]` si `image-webp` no
  exponía encoder. **No fue necesario**: `image::codecs::webp::WebPEncoder::new_lossless`
  está disponible con la feature `webp` que el implementer activó en
  `Cargo.toml`. El test corre normalmente, no se ignora ninguno.
- **Archivo > 50 MiB**: uso `OpenOptions::set_len((50 * 1024 * 1024) + 1)`
  para crear un **sparse file** (instantáneo, no escribe páginas reales).
  El test corrió en milisegundos en local.
- **Formato no soportado**: tolerante a tres variantes
  (`AppError::UnsupportedFormat | Internal | Io`) porque el mapeo exacto
  era una decisión del implementer; el research dejaba dos rutas viables
  (`UnsupportedFormat` vs `Internal/Io` según el path por el que falle el
  decoder). El test pasa: el implementer eligió `UnsupportedFormat` u
  otra dentro del set tolerado.
- **`format` para JPG**: assert estricto a `"jpg"` (no `"jpeg"`) por
  consistencia con la decisión documentada del research. Pasa.
- **PNG canónico**: comprobado tanto con `image::guess_format` como con
  los 4 magic bytes `0x89 0x50 0x4E 0x47` para defensa en profundidad.

## Resultado de `cargo test`

```
test_load_image_returns_file_not_found_for_missing_path ........ ok
test_load_image_rejects_files_above_50_mib ..................... ok
test_load_image_rejects_unsupported_or_corrupt_bytes ........... ok
test_load_image_returns_png_metadata_for_png_input ............. ok
test_load_image_data_starts_with_png_signature_when_input_is_jpg ok
test_load_image_returns_webp_metadata_for_webp_input ........... ok
test_load_image_returns_jpg_metadata_for_jpg_input ............. ok

test result: ok. 7 passed; 0 failed; 0 ignored
```

Suite completa del backend Rust ejecutada con
`cargo test --manifest-path src-tauri/Cargo.toml`:

| Archivo de tests | Pasan | Fallan |
|---|---|---|
| `bootstrap_acceptance_test.rs` | (todos verdes — no inspeccionado en detalle) | 0 |
| `greet_test.rs` | 2 | 0 |
| `image_load_test.rs` (implementer) | 6 | 0 |
| `image_load_acceptance_test.rs` (este informe) | 7 | 0 |
| Doc-tests `simple_image_editor_lib` | 0 (no hay) | 0 |

## Discrepancias detectadas vs. spec / research

**Ninguna.** Los 7 tests escritos contra spec + research pasaron a la
primera. En particular:

- El implementer eligió `format == "jpg"` (no `"jpeg"`), alineado con el
  research.
- El re-encode a PNG canónico está implementado: la `data` devuelta para
  un JPG empieza con la firma `89 50 4E 47`.
- `AppError::FileNotFound` se devuelve cuando el path no existe (variante
  exacta tal como esperaba el research).
- `AppError::ImageTooLarge(actual, max)` se devuelve con los dos `u64` en
  el orden `(tamaño_actual, máximo)`, coincidiendo con la documentación
  de `conventions.md`.
- El comando rechaza bytes basura (en mi test cayeron dentro del set
  tolerado `UnsupportedFormat | Internal | Io`; el assert no es estricto
  porque la spec no dicta la variante exacta, pero la respuesta es una
  variante de error razonable).

## Verificabilidad automática de los criterios 1-6

| # | Criterio | ¿Verificable automáticamente? | Test responsable |
|---|---|---|---|
| 1 | Existe `src-tauri/src/commands/image_load.rs` con `#[tauri::command] load_image` | Indirecto (el test no compila si el símbolo no se exporta) | Todos importan `load_image` |
| 2 | Struct `{ width: u32, height: u32, format: String, data: Vec<u8> }` | Sí | Todos los tests de formato válido |
| 3 | Formatos soportados PNG, JPG, WebP | Sí | tests 1-3 |
| 4 | Rechazar > 50 MB con error claro | Sí (verifica variante exacta `ImageTooLarge`) | `test_load_image_rejects_files_above_50_mib` |
| 5 | Tests cubren PNG, JPG, archivo inexistente, formato no soportado | Sí | tests 1, 2, 4, 5 |
| 6 | Uso de `tempfile::TempDir` + fixtures in-memory con crate `image` | Sí (es como están escritos) | Todos |

**Conclusión:** los 6 criterios son verificables automáticamente y los
tests independientes lo confirman.

## Recomendación para el reviewer

- Suite verde sin discrepancias; la implementación cumple spec.
- Sugerencia menor: si en futuras features el frontend necesita el path
  original para mostrarlo en la UI, valdría la pena añadirlo a
  `LoadedImage` (hoy se pierde tras el comando). No es bloqueante para
  esta feature.
- Sugerencia menor: el research detectó que `docs/verification.md` usa
  `ImageOutputFormat` (API obsoleta `image 0.24`). Mientras escribía
  estos tests confirmé que la API actual es `ImageFormat::Png` para
  `write_to`. Vale la pena la micro-feature de docs mencionada en el
  research §3.
