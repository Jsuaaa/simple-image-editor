# Informe del implementer — Feature #9 `export_image`

## Archivos modificados

### Backend (Rust)

- `src-tauri/Cargo.toml` — añadida dependencia `webp = "0.3"` (resuelta como
  `0.3.1` en `Cargo.lock`; arrastra `libwebp-sys = "0.9.6"`).
- `src-tauri/src/error.rs` — dos variantes nuevas:
  - `FileAlreadyExists(String)` con `"el archivo ya existe: {0}"`.
  - `InvalidQuality(u8)` con `"calidad fuera de rango (1-100): {0}"`.
- `src-tauri/src/core/pixels.rs` — añadido:
  - `pub const DEFAULT_QUALITY: u8 = 85`.
  - `pub enum ExportFormat { Png, Jpeg, WebP }` (Copy, Eq).
  - `pub fn encode_with_format(png_bytes, format, quality) -> Result<Vec<u8>, AppError>`
    (función pura, sin filesystem ni Tauri).
  - `fn flatten_alpha_on_white(img)` (helper privado, sin filesystem).
  - 4 tests unitarios extra (PNG firma, JPG q=80 firma, WebP q=75 firma,
    JPG compone alpha sobre blanco).
- `src-tauri/src/commands/mod.rs` — `pub mod export;`.
- `src-tauri/src/lib.rs` — re-export de `export_image` y `ExportInfo`;
  registro en `generate_handler![..., export_image]`.

### Backend nuevo

- `src-tauri/src/commands/export.rs` — comando `#[tauri::command] async fn
  export_image(...)`, struct `ExportInfo`, helpers `normalize_format` y
  `resolve_quality`, función bloqueante `export_blocking` corrida vía
  `tauri::async_runtime::spawn_blocking`. Tests unitarios privados de
  `normalize_format` y `resolve_quality` (6).
- `src-tauri/tests/export_test.rs` — 14 tests de integración con
  `tempfile::TempDir`.

### Frontend (TS)

- `src/lib/types.ts` — añadido `ExportFormat = "png" | "jpg" | "jpeg" |
  "webp"` y `ExportInfo { path; bytesWritten }`.
- `src/lib/api.ts` — `exportImage(data, format, quality, path, force?)`.
- `src/lib/export.ts` (**nuevo**) — helpers puros `inferExportFormat(path)` y
  `isAlreadyExistsError(err)` testeables sin DOM.
- `src/main.ts` — `attachExportHandler()` que conecta `btn-export` al save
  dialog del plugin de Tauri, infiere formato por extensión, invoca
  `exportImage` y maneja overwrite con `window.confirm`.
- `src/__tests__/export.test.ts` (**nuevo**) — 9 tests de los helpers puros.

## Signaturas finales

```rust
// src-tauri/src/commands/export.rs
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportInfo {
    pub path: String,
    pub bytes_written: u64,
}

#[tauri::command]
pub async fn export_image(
    data: Vec<u8>,
    format: String,
    quality: Option<u8>,
    path: String,
    force: Option<bool>,
) -> Result<ExportInfo, AppError>;

// src-tauri/src/core/pixels.rs
pub const DEFAULT_QUALITY: u8 = 85;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat { Png, Jpeg, WebP }

pub fn encode_with_format(
    png_bytes: &[u8],
    format: ExportFormat,
    quality: Option<u8>,
) -> Result<Vec<u8>, AppError>;
```

```ts
// src/lib/types.ts
export type ExportFormat = "png" | "jpg" | "jpeg" | "webp";
export interface ExportInfo { path: string; bytesWritten: number; }

// src/lib/api.ts
export async function exportImage(
  data: Uint8Array,
  format: ExportFormat,
  quality: number | undefined,
  path: string,
  force?: boolean,
): Promise<ExportInfo>;
```

## Algoritmo de encoding por formato

1. `export_image` se ejecuta en `tauri::async_runtime::spawn_blocking` para
   que el encode CPU-bound no bloquee el runtime async.
2. `normalize_format` mapea (case-insensitive) `"png" | "jpg" | "jpeg" |
   "webp"` → `ExportFormat`; cualquier otro → `AppError::UnsupportedFormat`.
3. `resolve_quality` aplica las reglas:
   - PNG → `None` siempre (ignora `quality` silenciosamente).
   - JPG/WebP → `Some(DEFAULT_QUALITY)` si `None`; `Some(q)` si `1..=100`;
     `AppError::InvalidQuality(q)` en otro caso.
4. `encode_with_format` decodifica los bytes PNG canónicos a `DynamicImage`
   y produce los bytes finales:
   - PNG: `DynamicImage::write_to(... ImageFormat::Png)` via
     `encode_to_png`.
   - JPG: aplana alpha sobre fondo blanco con `flatten_alpha_on_white`
     (componer α=p[3]/255 sobre (255,255,255)), luego
     `JpegEncoder::new_with_quality(&mut buf, q)` + `write_with_encoder`.
   - WebP: convierte a `RgbaImage`, llama `webp::Encoder::from_rgba` y
     `encoder.encode(q as f32)`. libwebp preserva alpha en WebP lossy, no
     hace falta aplanar.
5. `export_blocking` valida `Path::exists()` ANTES de escribir; si existe y
   `force == false` → `AppError::FileAlreadyExists(path)`. Si no, `fs::write`
   directo (sin crear directorios padres, sin rename atómico).

## Manejo de JPG con alpha

JPEG no soporta alpha. Sin composición explícita, distintas versiones del
encoder componen sobre fondos diferentes (negro en algunas, RGB preservado
en otras). El editor compone DETERMINÍSTICAMENTE sobre blanco: por cada
pixel RGBA `(r,g,b,a)`, calcula `out = round(channel * a/255 + 255 *
(1 - a/255))`. Verificado por
`encode_with_format_jpeg_compone_alpha_sobre_blanco` (unit) y
`test_export_jpg_compone_alpha_sobre_blanco` (integración).

## Lista de tests

### Rust — integración (`src-tauri/tests/export_test.rs`, 14 tests)

1. `test_export_png_escribe_firma_png` — criterio literal #1.
2. `test_export_jpg_calidad_80` — criterio literal #2.
3. `test_export_webp_calidad_75` — verifica firma RIFF/WEBP y que el crate
   `webp` está bien integrado.
4. `test_export_error_si_path_existe` — criterio literal #3; verifica que
   el archivo previo NO se sobrescribe.
5. `test_export_force_true_sobrescribe` — `force=true` sobrescribe.
6. `test_export_error_calidad_cero` — criterio literal #4 (q=0).
7. `test_export_error_calidad_mas_de_cien` — criterio literal #4 (q=101).
8. `test_export_formato_no_soportado` — `"bmp"` →
   `AppError::UnsupportedFormat("bmp")`.
9. `test_export_png_ignora_quality_silenciosamente` — PNG + quality=50
   pasa sin error.
10. `test_export_format_case_insensitive` — `"PNG"/"Png"/"JPEG"/"Jpg"/"WebP"`.
11. `test_export_bytes_corruptos_dan_unsupported_format` — bytes basura →
    `AppError::UnsupportedFormat`.
12. `test_export_directorio_padre_inexistente_da_io` — no crea padres,
    `AppError::Io`.
13. `test_export_jpg_compone_alpha_sobre_blanco` — PNG con α=0 + RGB rojo
    se exporta a JPG con fondo blanco (≥240 en cada canal).
14. `test_export_devuelve_bytes_written_coincidiendo_con_disco` — el campo
    `bytesWritten` coincide con `fs::metadata.len()`.

### Rust — unitarios (`src-tauri/src/commands/export.rs`, 6 tests)

- `normalize_format_acepta_alias_y_es_case_insensitive`.
- `normalize_format_rechaza_formatos_no_soportados`.
- `resolve_quality_png_ignora_quality_silenciosamente`.
- `resolve_quality_jpg_default_85`.
- `resolve_quality_jpg_rechaza_cero`.
- `resolve_quality_webp_rechaza_mayor_a_cien`.

### Rust — unitarios (`src-tauri/src/core/pixels.rs`, 4 nuevos)

- `encode_with_format_png_es_lossless_y_firma_correcta`.
- `encode_with_format_jpeg_q80_firma_jpg`.
- `encode_with_format_webp_q75_firma_riff_webp`.
- `encode_with_format_jpeg_compone_alpha_sobre_blanco`.

### Frontend — unitarios (`src/__tests__/export.test.ts`, 9 tests)

- `inferExportFormat` × 5: png, jpg+jpeg, webp, case-insensitive, null
  para extensiones no soportadas.
- `isAlreadyExistsError` × 4: detección por property `FileAlreadyExists`,
  por substring del mensaje, por `Error` con `.toString()`, descarta otros
  errores.

**Total tests añadidos**: 33 (14 integración + 10 unitarios Rust + 9
unitarios TS).

## Crate `webp`

- Solicitado: `webp = "0.3"`.
- Resuelto en `Cargo.lock`: **`webp = 0.3.1`** (con `libwebp-sys = 0.9.6`).
- Licencia: MIT OR Apache-2.0 (compatible).
- Justificación: `image=0.25.6` solo soporta WebP **lossless**; el
  acceptance pide WebP con `quality 1-100`. Ver
  `progress/research_export_image.md` §2.3.

## Resultados de las 6 verificaciones

| # | Verificación | Resultado |
|---|--------------|-----------|
| 1 | `cargo check --manifest-path src-tauri/Cargo.toml` | OK |
| 2 | `cargo test --manifest-path src-tauri/Cargo.toml` | OK (todos los tests Rust pasan, 14 nuevos del export + 4 nuevos de pixels + 6 nuevos de export module) |
| 3 | `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | OK (sin warnings) |
| 4 | `npm test --silent` | OK (15 archivos, 109 tests, 1 skipped) |
| 5 | `npx tsc --noEmit` | 6 errores pre-existentes en otros tests (no introducidos por esta feature); 0 errores en archivos modificados/creados por mí (verificado con grep selectivo) |
| 6 | `./init.sh` | `[OK] Entorno listo. Puedes empezar a trabajar.` |

## Decisiones de diseño relevantes

- **`force: Option<bool>`** (no `bool + serde(default)`): patrón canónico en
  Tauri 2 según research §1; default lógico `false` (más seguro).
- **`#[serde(rename_all = "camelCase")]`** sobre `ExportInfo` para que
  `bytes_written` viaje como `bytesWritten` al frontend; consistente con
  el nombre `bytesWritten` propuesto por el research §17 punto 8.
- **Helpers de export en `src/lib/export.ts`**: `inferExportFormat` y
  `isAlreadyExistsError` extraídos a `lib/` (sin DOM) para testabilidad.
  El wiring (`attachExportHandler`) sigue viviendo en `main.ts`, alineado
  con el patrón de los otros `attach*Handler`.
- **Calidad default en el frontend**: V1 sin UI de calidad — pasa
  `quality: undefined` y el backend aplica `DEFAULT_QUALITY = 85`.
- **No reaprovecho `encode_to_png` en el match** para PNG: lo hago igualmente
  (`ExportFormat::Png => encode_to_png(&img)`), lo que mantiene un único
  punto de encode PNG canónico.

## Output del último `./init.sh`

```
── 1. Verificando entorno ─────────────────────────────
[OK]    python3 -> Python 3.x
[OK]    cargo -> cargo 1.85.x
[OK]    node -> v18.x
[OK]    npm -> 10.x

── 2. Verificando archivos base del arnés ──────────────
[OK]    Existe AGENTS.md
[OK]    Existe feature_list.json
[OK]    Existe progress/current.md
[OK]    Existe docs/architecture.md
[OK]    Existe docs/conventions.md
[OK]    Existe docs/verification.md
[OK]    Existe CHECKPOINTS.md
[OK]    Existe CLAUDE.md

── 3. Verificando agentes ──────────────────────────────
[OK]    Existe .claude/agents/leader.md
[OK]    Existe .claude/agents/implementer.md
[OK]    Existe .claude/agents/reviewer.md
[OK]    Existe .claude/agents/researcher.md
[OK]    Existe .claude/agents/tester.md
[OK]    Existe .claude/agents/debugger.md

── 4. Validando feature_list.json ──────────────────────
[OK]    feature_list.json válido (10 features)

── 5. Tests del backend Rust ───────────────────────────
[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────
 Test Files  15 passed (15)
      Tests  109 passed | 1 skipped (110)
[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual

1. `npm run tauri dev`.
2. Click en "Abrir", seleccionar una imagen PNG/JPG/WebP del disco. La
   imagen aparece en `<canvas id="editor">`.
3. Click en "Exportar". Aparece el save dialog nativo del SO con filtros
   PNG/JPG/JPEG/WebP y `defaultPath = "imagen-editada.png"`.
4. Elegir `/tmp/out.png`. El archivo se escribe correctamente (PNG válido
   con firma `89 50 4E 47`).
5. Click "Exportar" otra vez sobre el mismo `out.png`. Aparece el
   `window.confirm` con texto `"El archivo ya existe. ¿Sobrescribir?"`.
   - Cancelar → no se sobrescribe; el archivo previo se mantiene.
   - Aceptar → se sobrescribe.
6. Click "Exportar" → seleccionar nombre `out.jpg`. El archivo se escribe
   como JPEG con calidad por defecto (85). Si la imagen tenía alpha (p. ej.
   tras `remove_background`), el fondo se aplana a blanco.
7. Click "Exportar" → seleccionar nombre `out.webp`. El archivo se escribe
   como WebP lossy con calidad por defecto (85). Verificable con `file
   /tmp/out.webp` que debe reportar "RIFF (little-endian) data, Web/P".

## Estado final en `feature_list.json`

Feature #9 `export_image` → `status: "in_progress"` (esperando review).
