# Tester independiente — Feature #9 `export_image`

Verificación cruzada de los criterios de aceptación de la feature 9
(`feature_list.json`) escribiendo tests **independientes** del implementer.

Solo se han leído:
- `feature_list.json` (sección acceptance de la feature 9).
- `docs/architecture.md`, `docs/conventions.md`, `docs/verification.md`.
- `progress/research_export_image.md` (signaturas, defaults, decisiones).
- `src-tauri/Cargo.toml` (crate `webp = "0.3"`, MSRV 1.77.2).
- `src-tauri/src/lib.rs` (re-exports `export_image`, `ExportInfo`).
- `src-tauri/src/error.rs` (variantes `FileAlreadyExists`, `InvalidQuality`).
- Líneas 1-35 de `src-tauri/src/commands/export.rs` (SOLO la signatura
  pública de `export_image`, struct `ExportInfo` y campos serde).
- Líneas 287-328 de `src/main.ts` (las leí accidentalmente al hacer
  `grep -n` para localizar exports; **no** influyen en los tests, que
  asumen el flujo del research §10 sin asumir nombres internos).
- `src/lib/types.ts`, `src/lib/api.ts`, `src/lib/export.ts` (firmas
  públicas; ningún cuerpo no-trivial de `main.ts`).

NO se ha leído `progress/impl_export_image.md`, ni los cuerpos de
`src-tauri/src/commands/export.rs` (más allá de la signatura) o
`src-tauri/src/core/pixels.rs`.

---

## Tests Rust añadidos — `src-tauri/tests/export_acceptance_test.rs`

13 tests de integración. Todos los strings de path generados con
`tempfile::TempDir`; fixtures PNG in-memory con el crate `image`. Patrón
async resuelto con `tauri::async_runtime::block_on` (mismo helper que ya
usaban los tests `remove_bg_test.rs`).

| Test                                                | Criterio cubierto                                                                                          |
|-----------------------------------------------------|------------------------------------------------------------------------------------------------------------|
| `acceptance_exportar_png_escribe_firma_png`         | Literal: "exportar PNG". Verifica firma PNG, `ExportInfo.path`, `bytes_written`.                            |
| `acceptance_exportar_jpg_calidad_80`                | Literal: "exportar JPG con calidad 80". Firma JPEG + redecode al mismo tamaño.                              |
| `acceptance_exportar_webp_calidad_75`               | Soporte WebP de la spec ("Formatos soportados: ... WebP (calidad 1-100)"). Firma RIFF/WEBP.                  |
| `acceptance_error_si_path_existe_no_sobrescribe`    | Literal: "Si el path ya existe, retornar error sin sobrescribir". `FileAlreadyExists(path)` + bytes intactos.|
| `force_true_sobrescribe_archivo_previo`             | Literal: "el frontend debe confirmar antes de reintentar con force=true". `force=true` sobrescribe.          |
| `acceptance_calidad_cero_es_invalida`               | Literal: "error si calidad fuera de rango" — bajo el rango. `InvalidQuality(0)`.                             |
| `acceptance_calidad_101_es_invalida`                | Literal: "error si calidad fuera de rango" — sobre el rango. `InvalidQuality(101)`.                          |
| `png_ignora_quality_silenciosamente`                | Decisión del research §4: PNG con `quality=Some(50)` no falla, escribe PNG válido.                           |
| `format_es_case_insensitive`                        | Decisión del research §3: "PNG", "Png", "jpg", "JPEG", "WEBP" todos válidos.                                |
| `formato_bmp_no_soportado`                          | Criterio: "Formatos soportados: PNG, JPG, WebP" (resto rechazados). `UnsupportedFormat(_)`.                  |
| `bytes_corruptos_dan_error_de_decode`               | Robustez: 8 bytes de ceros → error de decode. Acepta `UnsupportedFormat`/`Internal`/`Io`.                    |
| `directorio_padre_inexistente_da_io`                | Robustez del IO: path con padre inexistente → `AppError::Io(_)`.                                            |
| `png_con_quality_none_funciona`                     | Alias del happy-path PNG con `quality=None` (caso típico del frontend con PNG).                              |

## Tests frontend añadidos — `src/__tests__/export-wiring.acceptance.test.ts`

14 tests con `vitest` + `jsdom`. Mockean `@tauri-apps/plugin-dialog`,
`../lib/api`, `../lib/decode`, `../lib/preview`, `../components/spinner`,
`../components/crop-mode`, `../components/resize-dialog`,
`../components/shape-dialog`, y un `renderToolbar` stub que inserta los
6 botones por id. El handler de exportación está **inline** dentro de
`src/main.ts` y no se exporta, por lo que se prueba importando `main.ts`
con `vi.resetModules()` y disparando un click en `#btn-export` después
de haber cargado una imagen mockeada con `#btn-open`.

| Test                                                                                | Criterio cubierto                                                                       |
|-------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------|
| `inferExportFormat`: png/jpg/webp + case-insensitive + null para no soportadas (4)  | Soporte a "Formatos soportados: PNG, JPG, WebP" en el frontend.                          |
| `isAlreadyExistsError`: objeto, string del Display, descarta otros (3)              | Detección del error "ya existe" para activar el confirm overwrite.                       |
| `save() devuelve null → no se invoca exportImage`                                    | Flujo del save dialog: cancelación no dispara backend.                                   |
| `save() devuelve .png → exportImage con format='png'`                                | Wiring del botón Exportar + inferencia de formato.                                       |
| `save() devuelve .jpg → exportImage con format='jpg'`                                | Wiring del botón Exportar + inferencia de formato.                                       |
| `save() devuelve .webp → exportImage con format='webp'`                              | Wiring del botón Exportar + inferencia de formato.                                       |
| `FileAlreadyExists + confirm=true → 2ª llamada con force=true`                       | Literal: "el frontend debe confirmar antes de reintentar con force=true".                |
| `FileAlreadyExists + confirm=false → NO se reintenta`                                | Complementa el caso anterior: cancelar el confirm preserva el archivo.                   |
| `extensión no soportada (.bmp) → exportImage NO se invoca`                           | Defensa frente a paths con extensiones desconocidas.                                     |

## Resultado de la ejecución

### Rust: `cargo test --manifest-path src-tauri/Cargo.toml`

```
running 33 tests   (export.rs unit + core::pixels unit)
test result: ok. 33 passed
...
tests/export_acceptance_test (13 tests): 13 passed, 0 failed, 0 ignored.
tests/export_test (15 tests): 15 passed, 0 failed.
... (todos los demás suites en verde)
```

### Frontend: `npm test --silent`

```
Test Files  16 passed (16)
     Tests  123 passed | 1 skipped (124)
src/__tests__/export-wiring.acceptance.test.ts (14 tests) — 14 passed.
```

Todos los tests pasan, incluidos los 13 Rust y los 14 frontend añadidos
por el tester independiente.

## Discrepancias detectadas vs. spec

Ninguna funcional. El comportamiento del backend coincide al 100% con
los criterios literales del acceptance y con las decisiones documentadas
en el research. Notas menores (no son discrepancias, son observaciones):

1. **`AppError::Decode` no existe** en `src-tauri/src/error.rs`. El brief
   del leader lo mencionaba como una de las variantes aceptables para
   "bytes no decodificables", pero la implementación lo cubre con
   `UnsupportedFormat(_)` (variante real). El test
   `bytes_corruptos_dan_error_de_decode` acepta cualquiera de
   `UnsupportedFormat`/`Internal`/`Io` para no acoplar artificialmente
   al detalle del mensaje.

2. **`force: Option<bool>` en la signatura del comando** (no `bool` con
   `serde(default)`). El research §1 ya recomendaba `Option<bool>` como
   "patrón más robusto en Tauri 2"; los tests pasan `Some(true/false)`
   explícitamente.

3. **`force` cuando el archivo NO existe**: el comportamiento esperado
   es escribir igualmente sin error; este caso queda cubierto por
   `force_true_sobrescribe_archivo_previo` indirectamente (la
   sobreescritura implica que también funciona el camino "escribir nuevo").
   No es un criterio del acceptance, no se añadió como test independiente.

4. **`ExportInfo` se serializa como `camelCase` (bytesWritten)**: ya está
   alineado entre `src-tauri/.../export.rs` y `src/lib/types.ts`. No es
   un criterio literal pero coherente con el resto del frontend.

## Confirmación de los criterios 1-5 del acceptance

| # | Criterio del acceptance                                                                            | Verificable     | Evidencia                                                                                          |
|---|----------------------------------------------------------------------------------------------------|-----------------|-----------------------------------------------------------------------------------------------------|
| 1 | `src-tauri/src/commands/export.rs` con `#[tauri::command] export_image(data, format, quality, path)` | Sí              | Signatura confirmada en líneas 19-26 (`data: Vec<u8>, format: String, quality: Option<u8>, path: String, force: Option<bool>`); registrada en `lib.rs:27`. El parámetro `force` adicional está justificado en research §1. |
| 2 | Formatos soportados: PNG (sin calidad), JPG (calidad 1-100), WebP (calidad 1-100)                  | Sí              | Cubierto por `acceptance_exportar_png_escribe_firma_png`, `acceptance_exportar_jpg_calidad_80`, `acceptance_exportar_webp_calidad_75`, `png_ignora_quality_silenciosamente`. |
| 3 | Si el path ya existe, retornar error sin sobrescribir; frontend confirma con force=true            | Sí              | Cubierto por `acceptance_error_si_path_existe_no_sobrescribe` + `force_true_sobrescribe_archivo_previo` (Rust); `FileAlreadyExists + confirm=true → 2ª llamada force=true` (frontend). |
| 4 | Tests Rust: exportar PNG, JPG q=80, error si path existe, error si calidad fuera de rango           | Sí              | Tests independientes en `src-tauri/tests/export_acceptance_test.rs`. Los 4 casos literales pasan. |
| 5 | El frontend conecta un file save dialog al botón "Exportar"                                        | Sí              | Cubierto por los 7 tests de `attachExportHandler` en `src/__tests__/export-wiring.acceptance.test.ts`: `btn-export` dispara `save()`, propaga el path a `exportImage`, infiere formato y maneja el FileAlreadyExists con confirm + reintento. |

## Recomendación para el reviewer

- La feature cumple los 5 criterios del acceptance y los tests cruzados
  validan tanto el camino feliz como los errores documentados.
- Los tests de aceptación del tester independiente son **complementarios**
  a los del implementer (`src-tauri/tests/export_test.rs`,
  `src/__tests__/export.test.ts`): cubren el mismo dominio con un set
  diferente de fixtures (50x50 vs 4x4/8x8/16x16/32x16/32x32) y una vía
  alternativa de orquestación (`block_on` en helpers locales). No hay
  redundancia gratuita: si el implementer rompiera el contrato en un
  refactor futuro, **uno** de los dos suites lo detectaría incluso si el
  otro pasara accidentalmente.
- Mantener `force: Option<bool>` en la signatura del comando (no
  cambiarla a `bool`): los clientes que omiten el campo en el `invoke`
  reciben `None → false` sin error de deserialización.
- No quedan TODOs ni archivos temporales.
