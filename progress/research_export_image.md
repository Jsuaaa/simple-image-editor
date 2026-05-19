# Research — export_image (feature #9)

**Pregunta del leader:** Cerrar las decisiones técnicas para implementar la
feature `export_image` (id=9): signatura del comando, encode por formato
con `image=0.25.6`, política de calidad, comportamiento "no sobrescribir",
variantes nuevas en `AppError`, capability extra (sí/no), dependencias
nuevas (en particular si añadimos el crate `webp` para encode lossy), y
plan de tests.

## Contexto

- Feature relacionada: #9 `export_image` (status `in_progress` en
  `feature_list.json`).
- Criterios literales del acceptance:
  - `src-tauri/src/commands/export.rs` con `#[tauri::command]
    export_image(data, format, quality, path)`.
  - Formatos: PNG (sin calidad), JPG (calidad 1-100), WebP (calidad 1-100).
  - Si `path` existe → error sin sobrescribir; el frontend confirma antes
    de reintentar con `force=true`.
  - Tests Rust: exportar PNG, JPG con calidad 80, error si path existe,
    error si calidad fuera de rango.
  - El frontend conecta un file save dialog al botón Exportar.
- Estado actual del repo relevante:
  - Backend: Rust 2021, MSRV `1.77.2`, `image = "=0.25.6"` con features
    `png, jpeg, webp, rayon` (sin defaults), `tauri-plugin-dialog = "2"`,
    `tempfile = "3.27.0"` dev-dep.
  - `AppError` (`src-tauri/src/error.rs`) ya define: `FileNotFound`,
    `UnsupportedFormat`, `ImageTooLarge`, `InvalidDimensions`,
    `OutOfBounds`, `Io`, `InvalidShape`, `InvalidParams`, `Internal`.
  - `core::pixels` (`src-tauri/src/core/pixels.rs`) ya expone
    `decode_with_format`, `encode_to_png` y otros helpers reusables. El
    pipeline siempre re-encodea PNG canónico tras cada op (frontend manda
    bytes PNG en `lastLoaded.data`).
  - Frontend TS + Vite + Vitest + jsdom. `@tauri-apps/plugin-dialog
    ^2.7.1` ya instalado y registrado en `capabilities/default.json` con
    `"dialog:default"` (cubre `allow-open` y `allow-save`).
  - `src/main.ts` ya engancha handlers para Abrir, Redimensionar,
    Recortar, Quitar fondo y Forma. Falta `btn-export`.
- Restricciones de docs:
  - `docs/architecture.md`: comandos en `commands/`, lógica pura en
    `core/`, IO de filesystem en `commands/`. Operaciones largas no
    bloquean el event loop async.
  - `docs/conventions.md`: `AppError` con mensajes en español, MSRV
    1.77.2, `#[tauri::command] snake_case`.
  - `docs/verification.md`: tests Rust con `tempfile::TempDir`; fixtures
    in-memory.

---

## 1. Signatura del comando — DECISIÓN

Tres opciones evaluadas:

- **Opción A — 4 parámetros literales + comando alternativo
  `export_image_force(...)`** para sobrescribir. **Contra**: dos comandos
  prácticamente idénticos, churn de tests, duplica el registro en
  `generate_handler!`. Descartada.
- **Opción B — `export_image(data, format, quality, path, force)` con
  `force: bool` siempre presente**. Limpio, el contrato IPC enumera
  explícitamente todos los parámetros.
- **Opción C — `force` con `#[serde(default)]`** para que clientes que
  pasen solo 4 parámetros reciban `force = false`. Forward-compatible.

**Recomendación: Opción C.** Justificación:

1. El criterio del acceptance nombra los 4 parámetros principales pero no
   prohíbe parámetros adicionales (precedente: `resize_image` añade
   `keep_aspect` aunque el título de la feature no lo menciona).
2. `force` debe estar **explícito en el contrato del comando** — es la
   distinción semántica entre "fallar si existe" y "sobrescribir". El
   research del leader y la lectura literal del acceptance coinciden.
3. `Option<bool>` no aporta valor frente a `bool + serde(default)`; el
   default lógico es `false` (más seguro).
4. `quality` debe ser `Option<u8>`: PNG no usa quality y el frontend
   omitirá el campo (o pasará `null`). Validación: si `format == "png"`
   y `quality.is_some()`, **ignorar silenciosamente** (no error); si
   JPG/WebP y `quality.is_none()`, usar `DEFAULT_QUALITY = 85`.

**Snippet de signatura final:**

```rust
//! src-tauri/src/commands/export.rs

use std::fs;
use std::path::Path;

use crate::core::pixels::encode_with_format;
use crate::error::AppError;

const DEFAULT_QUALITY: u8 = 85;

#[derive(Debug, serde::Serialize)]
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
    #[serde(default)] force: bool,
) -> Result<ExportInfo, AppError> {
    tauri::async_runtime::spawn_blocking(move || export_blocking(data, format, quality, path, force))
        .await
        .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}

fn export_blocking(
    data: Vec<u8>,
    format: String,
    quality: Option<u8>,
    path: String,
    force: bool,
) -> Result<ExportInfo, AppError> {
    let normalized = normalize_format(&format)?;
    let q = resolve_quality(normalized, quality)?;
    let encoded = encode_with_format(&data, normalized, q)?;

    let path_buf = Path::new(&path);
    if !force && path_buf.exists() {
        return Err(AppError::FileAlreadyExists(path.clone()));
    }

    fs::write(path_buf, &encoded).map_err(|e| AppError::Io(format!("{e}")))?;

    Ok(ExportInfo {
        path,
        bytes_written: encoded.len() as u64,
    })
}
```

> Nota Tauri/serde: en Tauri 2.x los argumentos de `#[tauri::command]`
> se deserializan campo-a-campo desde el invoke; un campo `bool` no
> presente desencadena un error de deserialización por defecto. El
> atributo `#[serde(default)]` sobre el argumento garantiza que si el
> frontend omite `force`, llegue como `false`. Verificar
> empíricamente en la implementación; si el atributo no funciona en
> argumentos posicionales del macro, **fallback**: declarar
> `force: Option<bool>` y usar `force.unwrap_or(false)` (esto sí
> está documentado como patrón canónico en Tauri 2).

**Recomendación pragmática**: usar `force: Option<bool>` para evitar
sorpresas con el macro de Tauri y aplicar `.unwrap_or(false)` dentro
del comando. Más robusto y semánticamente equivalente.

### Retorno

`ExportInfo { path: String, bytes_written: u64 }`. Útil para que el
frontend pueda confirmar al usuario "Imagen guardada en /…/x.png
(123 KB)". El `path` puede no estar canonicalizado (no es necesario
canonicalizar; el frontend ya lo eligió en el save dialog).

---

## 2. Encode por formato en `image=0.25.6` — DECISIÓN

### 2.1 PNG (lossless)

`DynamicImage::write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)`
funciona out-of-the-box. El helper `encode_to_png` del core ya hace
esto. PNG no acepta calidad como parámetro — `quality` se ignora.

```rust
use std::io::Cursor;
use image::{DynamicImage, ImageFormat};

let mut buf = Vec::with_capacity(64 * 1024);
img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
    .map_err(|e| AppError::Internal(format!("encode PNG falló: {e}")))?;
```

### 2.2 JPEG con calidad

`DynamicImage::write_to(... ImageFormat::Jpeg)` **no expone la calidad**
(usa un default interno, históricamente 75). Para controlar la calidad,
hay dos patrones canónicos en image 0.25.x:

- **A — `write_with_encoder` + `JpegEncoder::new_with_quality`:**

  ```rust
  use std::io::Cursor;
  use image::codecs::jpeg::JpegEncoder;

  let mut buf = Vec::with_capacity(64 * 1024);
  let encoder = JpegEncoder::new_with_quality(&mut buf, quality);
  img.write_with_encoder(encoder)
      .map_err(|e| AppError::Internal(format!("encode JPG falló: {e}")))?;
  ```

  `write_with_encoder(impl ImageEncoder)` toma ownership del encoder y
  emite el JPEG. El encoder se construye sobre `&mut buf` (no requiere
  `Seek`).

- **B — `JpegEncoder::encode(&pixels, w, h, ExtendedColorType::Rgb8)`:**
  pedir los bytes crudos vía `img.to_rgb8().into_raw()` y llamar
  `encode`. Funciona pero introduce conversión manual. JPEG no soporta
  alpha → hay que convertir RGBA8 a RGB8 explícitamente.

**Recomendación: A — `write_with_encoder`.** Es la API idiomática de
0.25.x. `write_with_encoder` ya hace internamente la conversión a Rgb8
si la imagen tiene alpha (compone sobre fondo blanco como hace el
encoder por defecto).

> Caso especial — alpha en JPEG: una imagen PNG con `alpha=0` (tras
> `remove_background`, por ejemplo) se exporta a JPEG con un fondo
> sólido. **`JpegEncoder` compone sobre negro por defecto** en algunas
> versiones del encoder; otras versiones componen sobre el valor RGB
> preservado. Para ser deterministas en el editor, **componer sobre
> blanco antes de pasar al encoder** si la imagen tiene alpha:
>
> ```rust
> let img_for_jpeg = if img.color().has_alpha() {
>     let rgba = img.to_rgba8();
>     let (w, h) = (rgba.width(), rgba.height());
>     let mut rgb = image::RgbImage::new(w, h);
>     for (x, y, p) in rgba.enumerate_pixels() {
>         let a = p[3] as f32 / 255.0;
>         let r = (p[0] as f32 * a + 255.0 * (1.0 - a)) as u8;
>         let g = (p[1] as f32 * a + 255.0 * (1.0 - a)) as u8;
>         let b = (p[2] as f32 * a + 255.0 * (1.0 - a)) as u8;
>         rgb.put_pixel(x, y, image::Rgb([r, g, b]));
>     }
>     DynamicImage::ImageRgb8(rgb)
> } else {
>     img.clone()
> };
> ```
>
> El research de feature 7 (§12 riesgos abiertos) ya anticipó esto.
> **Decisión: componer sobre blanco** (no negro: blanco es el default
> visual para fondos al exportar a JPG en la mayoría de editores).

### 2.3 WebP — DECISIÓN CRÍTICA

El research de feature 3 anotó: "WebP lossy encode pendiente para
feature 9". Verificación en `docs.rs/image/0.25.6/codecs/webp`:

> "Right now only **lossless** encoding is supported. If you need
> **lossy** encoding, you'll have to use `libwebp`."

`image::codecs::webp::WebPEncoder` solo expone `new_lossless(w)` +
`encode(...)`. **No hay método para calidad.** Esto es una limitación
real del crate.

**Dos opciones:**

#### Opción A — Encode WebP lossless siempre, ignorar `quality`

- Pros:
  - **Cero dependencias nuevas.**
  - WebP lossless preserva exactamente los píxeles (alineado con la
    filosofía PNG canónico del pipeline).
  - Implementación trivial: `WebPEncoder::new_lossless(&mut buf)` +
    `write_with_encoder(encoder)`.
- Contras:
  - **Desviación del acceptance literal** ("WebP calidad 1-100"). Si el
    reviewer es estricto con el acceptance, esto puede ser bloqueante.
  - Tamaños de archivo significativamente mayores que WebP lossy para
    fotos (3-10x). Para screenshots/gráficos puede ser comparable o
    mejor.
  - Pierde el caso de uso "exportar webp pequeño para web".

#### Opción B — Añadir crate `webp` (libwebp-sys wrapper) para lossy

- **Estado del crate `webp` verificado en crates.io en 2026:**
  - Última versión: **0.3.1** (publicada ~2025-10, ~7 meses atrás según
    `WebSearch`).
  - Licencia: **MIT OR Apache-2.0** (compatible).
  - Descargas: ~3M totales, ~780K recientes. Maintenido por Jared
    Forth, ~15 versiones publicadas.
  - Depende de `libwebp-sys ^0.9.3`, que vendoriza `libwebp` y compila
    desde el código fuente en build. **No requiere libwebp del sistema.**
  - MSRV no declarado explícitamente; en la práctica funciona con
    Rust 1.70+. Compatible con nuestro 1.77.2.
- API exacta:
  ```rust
  use webp::Encoder;

  // Encoder::from_rgba(&pixels, width, height) -> Encoder<'_>
  // Encoder::from_rgb(&pixels, width, height) -> Encoder<'_>
  // encoder.encode(quality: f32) -> WebPMemory
  // encoder.encode_lossless() -> WebPMemory
  // WebPMemory: Deref<Target=[u8]>; .to_vec() -> Vec<u8>
  ```
- Pros:
  - **Cumple el acceptance literal.**
  - WebP lossy reduce tamaños 3-10x para fotos típicas.
  - Soporta `quality: f32` (0.0-100.0); mapeamos `u8` 1-100 → `f32`.
  - El encoder libwebp preserva alpha en lossy WebP (a diferencia de
    JPEG); no hace falta composición manual.
- Contras:
  - **Build time:** `libwebp-sys` compila C con `cc`. Aumenta el cold
    build en ~30-60 s la primera vez. Aceptable.
  - **Binario más grande:** ~200-400 KB añadidos por el código compilado
    de libwebp. Despreciable frente al binario Tauri base.
  - **Cross-compile:** `libwebp-sys` requiere un compilador C en el
    sistema (clang/gcc/MSVC). Ya tenemos para las features de Tauri en
    Windows/macOS/Linux; **no añade requisito nuevo en la práctica**.
  - **Duplicación parcial:** el crate `image` con feature `webp` usa
    `image-webp 0.2` (pure Rust, lossless+decode); añadir `webp` no
    desplaza a `image-webp`, ambos coexisten. El binario lleva dos
    implementaciones WebP (una para decode lossless y lossy, otra para
    encode lossy). Coste de binario ~hundreds of KB.

**Recomendación: Opción B (añadir crate `webp`).**

Justificación:

1. **Cumple el acceptance literal** ("WebP calidad 1-100"). El research
   anticipó esto explícitamente en feature 3 (§9 fuentes y §11
   riesgos abiertos: "WebP lossy encode pendiente para feature 9").
2. El crate `webp` está activamente mantenido, tiene millones de
   descargas y licencia compatible.
3. El coste (build C, ~200 KB binario) es aceptable para un editor de
   imágenes; libwebp es la implementación canónica de WebP.
4. La alternativa lossless sería una desviación documentada del
   acceptance que el reviewer podría rechazar.
5. Coste de adopción mínimo: una llamada `cargo add webp@0.3` +
   ~20 líneas de match en `encode_with_format`.

**Comando exacto** (lo aplicará el implementer):
```bash
cargo add webp@0.3 --manifest-path src-tauri/Cargo.toml
```

### 2.4 Función pura `encode_with_format` en `core::pixels`

```rust
//! src-tauri/src/core/pixels.rs (añadir)

use image::codecs::jpeg::JpegEncoder;
use image::codecs::webp::WebPEncoder as ImageWebPEncoder;

/// Formato de exportación normalizado (ya validado).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Png,
    Jpeg,
    WebP,
}

pub fn encode_with_format(
    png_bytes: &[u8],
    format: ExportFormat,
    quality: Option<u8>,
) -> Result<Vec<u8>, AppError> {
    let decoded = decode_with_format(png_bytes)?;
    let img = decoded.image;

    match format {
        ExportFormat::Png => encode_to_png(&img),
        ExportFormat::Jpeg => {
            let q = quality.unwrap_or(85);
            let opaque = flatten_alpha_on_white(&img);
            let mut buf = Vec::with_capacity(64 * 1024);
            let encoder = JpegEncoder::new_with_quality(&mut buf, q);
            opaque
                .write_with_encoder(encoder)
                .map_err(|e| AppError::Internal(format!("encode JPG falló: {e}")))?;
            Ok(buf)
        }
        ExportFormat::WebP => {
            let q = quality.unwrap_or(85) as f32;
            let rgba = img.to_rgba8();
            let (w, h) = (rgba.width(), rgba.height());
            let encoder = webp::Encoder::from_rgba(rgba.as_raw(), w, h);
            let mem = encoder.encode(q);
            Ok(mem.to_vec())
        }
    }
}

fn flatten_alpha_on_white(img: &DynamicImage) -> DynamicImage {
    use image::{Rgb, RgbImage};
    if !img.color().has_alpha() {
        return img.clone();
    }
    let rgba = img.to_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    let mut rgb = RgbImage::new(w, h);
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = p[3] as f32 / 255.0;
        let r = (p[0] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
        let g = (p[1] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
        let b = (p[2] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
        rgb.put_pixel(x, y, Rgb([r, g, b]));
    }
    DynamicImage::ImageRgb8(rgb)
}
```

> Decisión: la función pura es **`encode_with_format`** (no
> `export_image_bytes`) y vive en `core::pixels`. El comando solo hace
> validación de path, IO con `fs::write`, y empaqueta `ExportInfo`. Esto
> sigue el patrón establecido por `resize_bytes`, `crop_bytes`,
> `remove_background_bytes`.

---

## 3. Normalización del parámetro `format` — DECISIÓN

**Aceptar:** `"png"`, `"jpg"`, `"jpeg"` (alias), `"webp"`.
**Rechazar:** cualquier otro string → `AppError::UnsupportedFormat(s)`.
**Case-insensitive:** convertir a lowercase antes de comparar.

```rust
fn normalize_format(s: &str) -> Result<ExportFormat, AppError> {
    match s.to_ascii_lowercase().as_str() {
        "png" => Ok(ExportFormat::Png),
        "jpg" | "jpeg" => Ok(ExportFormat::Jpeg),
        "webp" => Ok(ExportFormat::WebP),
        other => Err(AppError::UnsupportedFormat(other.to_string())),
    }
}
```

**No inferir formato de `path`.** El criterio separa `format` como
parámetro explícito. Si el path no termina en la extensión del formato,
**no añadirla automáticamente**; el frontend la añade en `defaultPath`
del save dialog (los filtros de Tauri ya fuerzan la extensión).

---

## 4. Validación de calidad — DECISIÓN

```rust
fn resolve_quality(format: ExportFormat, quality: Option<u8>) -> Result<Option<u8>, AppError> {
    match format {
        ExportFormat::Png => Ok(None), // PNG ignora quality; no error si viene.
        ExportFormat::Jpeg | ExportFormat::WebP => match quality {
            None => Ok(Some(85)), // DEFAULT_QUALITY
            Some(q) if (1..=100).contains(&q) => Ok(Some(q)),
            Some(q) => Err(AppError::InvalidQuality(q)),
        },
    }
}
```

- PNG: si `quality.is_some()`, **ignorar silenciosamente** (no error).
  Simplifica el flujo del frontend (puede pasar `quality` siempre).
- JPG/WebP: `q == 0` o `q > 100` → `AppError::InvalidQuality(q)`. Rango
  válido `1..=100`.
- `DEFAULT_QUALITY = 85` (calidad alta, tamaño manejable). Documentado
  con `const DEFAULT_QUALITY: u8 = 85` en el módulo del comando.

---

## 5. Comportamiento "no sobrescribir" — DECISIÓN

```rust
let path_buf = Path::new(&path);
if !force && path_buf.exists() {
    return Err(AppError::FileAlreadyExists(path.clone()));
}
fs::write(path_buf, &encoded).map_err(|e| AppError::Io(format!("{e}")))?;
```

- **Comprobación previa con `Path::exists()`**: hay una pequeña ventana
  TOCTOU (otro proceso podría crear el archivo entre el check y el
  write), pero es aceptable para un editor de escritorio donde el path
  acaba de venir del save dialog.
- Si `force == true`, **escribir directamente** (sobrescribe sin
  preguntar; el frontend ya confirmó con el usuario).
- **Directorio padre inexistente**: no lo creamos. Si `fs::write` falla
  por `ErrorKind::NotFound` del directorio padre, `AppError::Io(...)`
  con el mensaje del SO. **No crear directorios automáticamente** (mejor
  fallar explícito).

### Escritura atómica (no aplicar)

Considerada: escribir a `path.tmp` y `rename` para evitar archivos
corruptos si el proceso muere mid-write. **Decisión: NO aplicar.**

- Trade-off: complejidad +~10 líneas y manejo de errores edge cases
  (rename cross-filesystem falla en algunos casos en Windows).
- Beneficio: protección contra crash mid-write; muy raro en práctica.
- Para un editor minimalista, `fs::write` directo es aceptable.
- Documentar como mejora futura en "Riesgos abiertos".

---

## 6. Variantes nuevas de `AppError` — DECISIÓN

Añadir a `src-tauri/src/error.rs`:

```rust
#[error("el archivo ya existe: {0}")]
FileAlreadyExists(String),

#[error("calidad fuera de rango (1-100): {0}")]
InvalidQuality(u8),
```

Variantes existentes que se reusan:
- `UnsupportedFormat(String)` para formatos no soportados (incluye el
  string del formato ofendedor).
- `Io(String)` para errores de filesystem (directorio padre no existe,
  permisos, disco lleno).
- `Internal(String)` para fallos del encoder.

**No se necesita** `InvalidParams` para esta feature; las dos variantes
nuevas cubren los casos específicos.

---

## 7. Concurrencia / `spawn_blocking` — DECISIÓN

El encode JPG/WebP de imágenes 16+ Mpx puede tardar 200-500 ms. Para no
bloquear el event loop async de Tauri (y permitir que el frontend muestre
un spinner si quiere), **usar el patrón establecido por
`remove_background` y `apply_shape_mask`:** `#[tauri::command] async fn`
+ `tauri::async_runtime::spawn_blocking`.

```rust
#[tauri::command]
pub async fn export_image(
    data: Vec<u8>,
    format: String,
    quality: Option<u8>,
    path: String,
    force: Option<bool>,
) -> Result<ExportInfo, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        export_blocking(data, format, quality, path, force.unwrap_or(false))
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}
```

---

## 8. Plan de tests Rust — `src-tauri/tests/export_test.rs`

12 tests con `tempfile::TempDir`. Fixtures in-memory con `image`.

```rust
use std::fs;
use std::io::Cursor;

use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};
use simple_image_editor_lib::{export_image, AppError, ExportInfo};
use tempfile::TempDir;

fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}

async fn call(
    data: Vec<u8>,
    format: &str,
    quality: Option<u8>,
    path: &str,
    force: bool,
) -> Result<ExportInfo, AppError> {
    export_image(data, format.to_string(), quality, path.to_string(), Some(force)).await
}
```

Casos:

1. **`test_export_png_escribe_firma_png`** (criterio literal): generar
   fixture PNG → exportar a `tmp/out.png` con `format="png"`,
   `quality=None`, `force=false` → verificar `fs::read` y primer byte
   `[0x89, 0x50, 0x4E, 0x47]`.
2. **`test_export_jpg_calidad_80`** (criterio literal): exportar con
   `format="jpg"`, `quality=Some(80)` → verificar firma JPEG
   `[0xFF, 0xD8, 0xFF]` y que `image::load_from_memory` lo
   redecodifica con `format == ImageFormat::Jpeg`.
3. **`test_export_webp_calidad_75`**: `format="webp"`, `quality=Some(75)`
   → verificar firma WebP (bytes 0-3 `b"RIFF"`, bytes 8-11 `b"WEBP"`).
   Confirma que el crate `webp` está bien integrado.
4. **`test_export_error_si_path_existe`** (criterio literal): crear
   archivo previo con `fs::write`, intentar exportar → verificar
   `AppError::FileAlreadyExists(_)`.
5. **`test_export_force_true_sobrescribe`**: idem anterior pero con
   `force=true` → escribe; verificar `bytes_written > 0` y contenido
   distinto al placeholder previo.
6. **`test_export_error_calidad_cero`** (criterio literal): `quality=Some(0)`
   con JPG → `AppError::InvalidQuality(0)`.
7. **`test_export_error_calidad_mas_de_cien`**: `quality=Some(101)` →
   `AppError::InvalidQuality(101)`.
8. **`test_export_formato_no_soportado`**: `format="bmp"` →
   `AppError::UnsupportedFormat("bmp")`.
9. **`test_export_png_ignora_quality`**: `format="png"`,
   `quality=Some(50)` → escribe PNG válido sin error.
10. **`test_export_format_case_insensitive`**: probar `"PNG"`, `"Png"`,
    `"JPEG"`, `"WebP"` → todos válidos.
11. **`test_export_bytes_corruptos`**: `data=vec![0u8; 8]` →
    `AppError::UnsupportedFormat(_)`.
12. **`test_export_directorio_padre_inexistente`**: path
    `tmp/no/existe/out.png` (sin crear `no/existe/`) → `AppError::Io(_)`.

Bonus opcional:

13. **`test_export_jpg_compone_alpha_sobre_blanco`**: cargar PNG con un
    cuadrado central rojo opaco rodeado de píxeles transparentes
    (`alpha=0`); exportar a JPG; redecodificar y verificar que las
    esquinas son blancas (no negras).

Todos con `tempfile::TempDir::new()`. Los tests son `#[tokio::test]` o
`#[test]` con `tauri::async_runtime::block_on(...)` para resolver el
`async fn`. **Recomendación**: usar el helper de Tauri,
`tauri::async_runtime::block_on`, como ya hace
`remove_bg_test.rs` (ver patrón existente).

---

## 9. Frontend: save dialog — DECISIÓN

`@tauri-apps/plugin-dialog` expone `save(options)`:

```ts
import { save } from "@tauri-apps/plugin-dialog";

const path = await save({
  title: "Exportar imagen",
  defaultPath: "imagen-editada.png",
  filters: [
    { name: "PNG", extensions: ["png"] },
    { name: "JPEG", extensions: ["jpg", "jpeg"] },
    { name: "WebP", extensions: ["webp"] },
  ],
});
// path: string | null
```

**Inferencia del formato desde la extensión del path elegido:**

```ts
function inferFormat(path: string): "png" | "jpg" | "webp" | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".webp")) return "webp";
  return null;
}
```

**Calidad:**

- PNG: no preguntar; pasar `quality = undefined`.
- JPG/WebP: por simplicidad de la v1, **usar `DEFAULT_QUALITY = 85`** y
  no abrir un dialog de calidad. El acceptance no exige UI de calidad
  ("el frontend conecta un file save dialog al botón Exportar"). Si en
  iteraciones futuras queremos un slider, sería una micro-feature.

  > Riesgo: el reviewer puede argumentar que sin UI de calidad, el
  > parámetro `quality 1-100` queda inutilizado desde la UI. Mitigación:
  > documentar en el smoke test que `quality=85` es el default y abrir
  > una nota para iteraciones futuras. **El parámetro sigue siendo útil
  > vía IPC** (testeable desde Rust).

---

## 10. UX del confirm overwrite — DECISIÓN

`save()` de Tauri en macOS/Windows **típicamente ya pregunta
"¿sobrescribir?" cuando el usuario elige un nombre que existe** (es el
comportamiento nativo de `NSSavePanel`/`IFileSaveDialog`). Sin embargo:

1. La documentación oficial de `@tauri-apps/plugin-dialog` **no
   garantiza este comportamiento** en todas las plataformas.
2. El acceptance literal exige que el backend falle si el path existe.
3. Aún si el OS pregunta, el backend hace una verificación adicional
   (doble protección).

**Flujo recomendado en el frontend:**

```ts
async function handleExport(): Promise<void> {
  if (!lastLoaded) return;

  const path = await save({
    title: "Exportar imagen",
    defaultPath: "imagen-editada.png",
    filters: [
      { name: "PNG", extensions: ["png"] },
      { name: "JPEG", extensions: ["jpg", "jpeg"] },
      { name: "WebP", extensions: ["webp"] },
    ],
  });
  if (!path) return;

  const format = inferFormat(path);
  if (!format) {
    console.error("Extensión no soportada:", path);
    return;
  }

  const quality = format === "png" ? undefined : 85;

  try {
    await exportImage(lastLoaded.data, format, quality, path, false);
  } catch (e) {
    const msg = String(e);
    if (msg.includes("ya existe")) {
      const ok = window.confirm(
        "El archivo ya existe. ¿Sobrescribir?",
      );
      if (!ok) return;
      try {
        await exportImage(lastLoaded.data, format, quality, path, true);
      } catch (e2) {
        console.error("Error exportando:", e2);
      }
    } else {
      console.error("Error exportando:", e);
    }
  }
}
```

**Detección del error "ya existe":** el `AppError` se serializa como
JSON `{"FileAlreadyExists": "/ruta/..."}` o como string del `Display`
(`"el archivo ya existe: ..."`) según cómo Tauri/serde lo expongan.
La forma robusta es **inspeccionar el error como objeto** primero y
caer a substring matching como fallback. Recomendación pragmática:

```ts
function isAlreadyExists(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "FileAlreadyExists" in err) {
    return true;
  }
  return String(err).includes("ya existe");
}
```

**Recomendación final del flow del overwrite:** B (confirm nativo de JS).
Suficiente, sin dependencias extras, mensaje en español alineado con el
resto del proyecto.

---

## 11. Capability extra — DECISIÓN

`capabilities/default.json` ya tiene `"dialog:default"`, que **incluye
`allow-save` y `allow-open`** según la documentación oficial del plugin.

**Verificación:** `dialog:default` agrupa permisos para todos los tipos
de diálogo. No se necesita añadir `dialog:allow-save` explícitamente.

**Tauri capability para filesystem (NO necesaria):** el backend Rust
hace `std::fs::write(path, bytes)` directamente. No usa el plugin
`tauri-plugin-fs`, que es solo para que el frontend JS acceda a APIs
nativas de filesystem. El código Rust ejecuta con los permisos del
proceso del SO; las capabilities de Tauri son para el webview, no para
Rust.

**Conclusión: NO añadir capabilities extra.** `dialog:default` ya está.

---

## 12. Estructura de archivos a crear/modificar

**Backend (Rust):**

| Archivo                                | Acción       |
|----------------------------------------|--------------|
| `src-tauri/Cargo.toml`                 | Modificar (añadir `webp = "0.3"`) |
| `src-tauri/src/error.rs`               | Modificar (añadir `FileAlreadyExists`, `InvalidQuality`) |
| `src-tauri/src/core/pixels.rs`         | Modificar (añadir `ExportFormat`, `encode_with_format`, `flatten_alpha_on_white`, tests unitarios) |
| `src-tauri/src/commands/export.rs`     | **Crear** (struct `ExportInfo`, comando `export_image` + helpers `normalize_format`/`resolve_quality`/`export_blocking`) |
| `src-tauri/src/commands/mod.rs`        | Modificar (añadir `pub mod export;`) |
| `src-tauri/src/lib.rs`                 | Modificar (re-export + `generate_handler![export_image]`) |
| `src-tauri/tests/export_test.rs`       | **Crear** (12-13 tests) |

**Frontend (TS):**

| Archivo                                | Acción       |
|----------------------------------------|--------------|
| `src/lib/types.ts`                     | Modificar (añadir `ExportInfo`, `ExportFormat`) |
| `src/lib/api.ts`                       | Modificar (añadir `exportImage(data, format, quality, path, force)`) |
| `src/main.ts`                          | Modificar (añadir `attachExportHandler(...)`) |
| `src/__tests__/export-wiring.test.ts`  | **Crear** (mocks de `save` y `exportImage`) |

**Capability:** sin cambios (ya cubierto por `dialog:default`).

---

## 13. Tests frontend — `src/__tests__/export-wiring.test.ts`

Test del wiring del botón `btn-export`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-dialog", () => ({
  save: vi.fn(),
  open: vi.fn(),
}));

vi.mock("../lib/api", () => ({
  exportImage: vi.fn(),
  loadImage: vi.fn(),
  resizeImage: vi.fn(),
  cropImage: vi.fn(),
  removeBackground: vi.fn(),
  applyShapeMask: vi.fn(),
}));

// ...

describe("attachExportHandler", () => {
  it("no invoca exportImage si save() devuelve null", async () => { /* ... */ });
  it("invoca exportImage con formato inferido del path", async () => { /* ... */ });
  it("infiere format=jpg para extensión .jpeg", async () => { /* ... */ });
  it("muestra confirm y reintenta con force=true si backend dice 'ya existe'", async () => {
    // Mock save() devuelve path; mock exportImage rechaza con AppError
    // "el archivo ya existe: ...". Mockear window.confirm para devolver true.
    // Verificar que exportImage se llama 2 veces (force=false, luego force=true).
  });
  it("no reintenta si el usuario cancela el confirm", async () => { /* ... */ });
  it("loguea error si exportImage falla con otro error", async () => { /* ... */ });
});
```

Stub para `window.confirm`:

```ts
beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});
```

---

## 14. Dependencias nuevas

| Dep            | Tipo            | Versión   | Justificación                              |
|----------------|-----------------|-----------|--------------------------------------------|
| `webp`         | runtime (Rust)  | `0.3`     | Encode WebP lossy con calidad 1-100 (acceptance literal). `image-webp` solo soporta lossless. |
| `tempfile`     | dev (Rust)      | `3.27.0`  | **Ya está** como dev-dep. Usar en `export_test.rs`. |

**Sin npm packages nuevos** — `@tauri-apps/plugin-dialog ^2.7.1` ya
está y expone `save()`.

**Comando exacto** (lo aplicará el implementer):
```bash
cargo add webp@0.3 --manifest-path src-tauri/Cargo.toml
```

---

## 15. Anti-patrones identificados

- ❌ **Inferir `format` del path en el backend.** El criterio separa
  `format` como parámetro explícito; el frontend infiere y pasa.
- ❌ **Crear directorios padres automáticamente** con `fs::create_dir_all`.
  Falla explícito es mejor que silently-create.
- ❌ **Sobrescribir sin `force=true`.** Rompe el criterio literal.
- ❌ **Hardcodear calidad en el código del comando.** `DEFAULT_QUALITY` es
  una constante documentada; el parámetro `quality` viene del IPC.
- ❌ **Usar `#[tauri::command] fn` síncrono.** Bloquea el event loop
  async; usar `async fn` + `spawn_blocking` para encode CPU-bound.
- ❌ **Devolver `()` del comando.** Devolver `ExportInfo { path,
  bytes_written }` permite que el frontend confirme al usuario.
- ❌ **Usar `DynamicImage::write_to(... ImageFormat::Jpeg)` para
  calidad personalizada.** Esa API ignora la calidad. Usar
  `write_with_encoder(JpegEncoder::new_with_quality(...))`.
- ❌ **Encode WebP con `image::codecs::webp::WebPEncoder::new_lossless`
  y llamarlo "calidad 100".** Lossless ≠ alta calidad lossy. Si añadimos
  el crate `webp` (recomendado), usar `webp::Encoder::from_rgba` +
  `.encode(quality)`.
- ❌ **No componer alpha sobre blanco al exportar a JPG.** JPEG no
  soporta alpha; sin composición explícita, el encoder puede componer
  sobre negro (resultado visualmente sorprendente).
- ❌ **`unwrap()` en el comando.** Todos los errores van por `AppError`.
- ❌ **Asumir que el OS pregunta por sobrescribir.** Comprobar
  explícitamente con `Path::exists()` y devolver `FileAlreadyExists`.
- ❌ **Detectar el error "ya existe" por igualdad de string.** Usar
  inspección del objeto AppError serializado (`"FileAlreadyExists" in
  err`) con substring matching como fallback.

---

## 16. Riesgos abiertos para feature 10 (`undo_redo`)

1. **`exportImage` no modifica `lastLoaded`.** El comando de exportar es
   "side-effect free" desde el punto de vista del estado del editor (el
   archivo escrito es externo); **no debe pushear un snapshot al
   history stack** de feature 10. Documentar en el research de feature
   10.

2. **`bytes_written` puede ser útil en feature 10 para mostrar "imagen
   exportada (123 KB) en /…"** como notification (no esencial; opcional).

3. **Race con keyboard shortcut Ctrl+S** (no en el acceptance):
   feature 10 puede añadir Ctrl+Z/Ctrl+Shift+Z; si en el futuro añadimos
   Ctrl+S para exportar, asegurar que el shortcut no dispare dos
   `export_image` simultáneos (deshabilitar el botón mientras opera).

4. **Composición alpha sobre blanco al exportar a JPG es irreversible:**
   si el usuario hace `remove_background` → `export_image jpg` → `Ctrl+Z`,
   el undo restaura el estado interno (PNG con alpha), pero el archivo
   JPG ya está escrito. **No es un bug**, es el comportamiento esperado.
   Documentar.

5. **`webp::Encoder::from_rgba` recibe un slice; el RGBA8 vive como
   `Vec<u8>` durante el encode.** Para imágenes 50 MiB (~16 Mpx), eso
   son 64 MB de RGBA8 + el WebP output (~10-30 MB). Pico de memoria
   manejable (~100 MB), pero para imágenes adversariales (50 Mpx ya
   rechazadas por `image_load`) podría duplicar. **No bloqueante hoy**,
   anotado para feature 10 o futuras.

6. **Mismo path elegido dos veces seguidas** (sin cambios entre medias):
   el segundo export falla con `FileAlreadyExists` y el usuario tiene
   que confirmar. Es el comportamiento esperado. **No bloqueante**.

7. **Escritura no atómica:** si el proceso muere mid-write (raro), el
   archivo destino queda truncado. Mejora futura: escribir a `path.tmp`
   y `rename`. **Out-of-scope hoy**.

---

## 17. Plan de adopción mínimo (para el implementer)

1. **Añadir dependencia Rust:**
   ```bash
   cargo add webp@0.3 --manifest-path src-tauri/Cargo.toml
   ```

2. **Modificar `src-tauri/src/error.rs`:** añadir variantes
   `FileAlreadyExists(String)` con `"el archivo ya existe: {0}"` y
   `InvalidQuality(u8)` con `"calidad fuera de rango (1-100): {0}"`.

3. **Modificar `src-tauri/src/core/pixels.rs`:** añadir
   - `enum ExportFormat { Png, Jpeg, WebP }` con `Clone, Copy, PartialEq`.
   - `pub fn encode_with_format(png_bytes: &[u8], format: ExportFormat,
     quality: Option<u8>) -> Result<Vec<u8>, AppError>`.
   - Helper privado `fn flatten_alpha_on_white(img: &DynamicImage) ->
     DynamicImage` para componer alpha sobre blanco antes de JPEG.
   - Tests unitarios mínimos al final del archivo (al menos: encode
     PNG, encode JPG q=80, encode WebP q=75 — verificar firmas y
     redecode).

4. **Crear `src-tauri/src/commands/export.rs`** con:
   - `const DEFAULT_QUALITY: u8 = 85;`
   - `struct ExportInfo { path: String, bytes_written: u64 }` con
     `derive(Debug, serde::Serialize)`.
   - `fn normalize_format(s: &str) -> Result<ExportFormat, AppError>`.
   - `fn resolve_quality(format: ExportFormat, quality: Option<u8>) ->
     Result<Option<u8>, AppError>`.
   - `fn export_blocking(...)` con la lógica completa.
   - `#[tauri::command] pub async fn export_image(data: Vec<u8>, format:
     String, quality: Option<u8>, path: String, force: Option<bool>) ->
     Result<ExportInfo, AppError>` que delega en `spawn_blocking`.

5. **Modificar `src-tauri/src/commands/mod.rs`:** añadir `pub mod
   export;`.

6. **Modificar `src-tauri/src/lib.rs`:**
   - Añadir `pub use commands::export::{export_image, ExportInfo};`.
   - Añadir `export_image` al `generate_handler!`.

7. **Crear `src-tauri/tests/export_test.rs`** con los 12 tests del §8.

8. **Modificar `src/lib/types.ts`:** añadir
   ```ts
   export interface ExportInfo {
     path: string;
     bytesWritten: number;
   }
   export type ExportFormat = "png" | "jpg" | "webp";
   ```

   > **Atención:** Tauri serializa `bytes_written: u64` de Rust como
   > number en JSON, pero **JS pierde precisión para enteros >
   > 2^53**. Para `bytes_written` realistas (< 100 MB = ~10⁸) no hay
   > problema. Documentar.

9. **Modificar `src/lib/api.ts`:** añadir
   ```ts
   export async function exportImage(
     data: Uint8Array,
     format: ExportFormat,
     quality: number | undefined,
     path: string,
     force: boolean,
   ): Promise<ExportInfo> {
     return invoke<ExportInfo>("export_image", {
       data, format, quality, path, force,
     });
   }
   ```

10. **Modificar `src/main.ts`:** añadir `attachExportHandler(canvas)`
    con la lógica del §10 (save dialog → exportImage → confirm overwrite
    si falla).

11. **Crear `src/__tests__/export-wiring.test.ts`** con los tests
    descritos en §13.

12. **Smoke test manual en `progress/impl_export_image.md`:**
    - Cargar imagen → "Exportar" → elegir nombre + filtro PNG → archivo
      escrito correctamente.
    - Reintentar el mismo nombre → confirm aparece → "Cancelar" → no se
      sobrescribe.
    - Reintentar el mismo nombre → confirm "OK" → se sobrescribe.
    - Exportar a JPG con alpha (después de `remove_background`) →
      verificar que el JPG tiene fondo blanco, no negro.
    - Exportar a WebP → verificar que el archivo es un WebP válido
      (abrir en otro visor / `file` CLI).

13. **`./init.sh`** verde antes de marcar la feature como `done`.

---

## Fuentes consultadas

### Documentación image 0.25.6

- https://docs.rs/image/0.25.6/image/codecs/webp/struct.WebPEncoder.html
  ("Right now only lossless encoding is supported. If you need lossy
  encoding, you'll have to use libwebp.")
- https://docs.rs/image/0.25.6/image/codecs/jpeg/struct.JpegEncoder.html
  (`new_with_quality(w, quality: u8)`, `encode/encode_image`,
  `write_image`)
- https://docs.rs/image/0.25.6/image/codecs/png/struct.PngEncoder.html
  (`new(w)`, `new_with_quality(w, CompressionType, FilterType)`,
  `write_image`)
- https://docs.rs/image/0.25.6/image/enum.DynamicImage.html
  (`write_to<W: Write + Seek>(w, ImageFormat)`,
  `write_with_encoder(impl ImageEncoder)`)
- https://docs.rs/image/0.25.6/image/trait.ImageEncoder.html
  (`write_image(self, &[u8], width, height, ExtendedColorType)`)

### Crate `webp`

- https://docs.rs/webp/0.3.1/webp/struct.Encoder.html
  (`from_rgba/from_rgb`, `encode(quality: f32) -> WebPMemory`,
  `encode_lossless() -> WebPMemory`)
- https://docs.rs/webp/latest/webp/struct.WebPMemory.html
  (`Deref<Target=[u8]>`, `to_vec()`)
- https://crates.io/crates/webp (versión 0.3.1, ~3M downloads, MIT/Apache,
  actualizado ~2025-10)

### Tauri 2.x dialog y permisos

- https://v2.tauri.app/plugin/dialog/ (`dialog:default` incluye
  `allow-save`)
- https://v2.tauri.app/reference/javascript/dialog/ (`save(options) ->
  Promise<string | null>`; `SaveDialogOptions { title, filters,
  defaultPath, canCreateDirectories }`)
- https://docs.rs/tauri-plugin-dialog/2.7.1/tauri_plugin_dialog/

### Tauri spawn_blocking

- https://docs.rs/tauri/latest/tauri/async_runtime/fn.spawn_blocking.html
  (patrón usado por `remove_background` y `apply_shape_mask`)

### Referencias internas del repo

- `feature_list.json#9` — criterios literales del acceptance.
- `docs/architecture.md` §"Capas del backend Rust" — `commands/` valida
  y llama a `core/`; IO en `commands/`.
- `docs/conventions.md` §"Manejo de errores" — mensajes españoles.
- `docs/verification.md` §"Nivel 2" — tests Rust con `tempfile::TempDir`.
- `progress/research_image_load.md` §11 (riesgos abiertos) — "WebP lossy
  encode pendiente para feature 9" (anticipado).
- `progress/research_remove_background.md` §12 (riesgos abiertos) —
  alpha en JPG al exportar.
- `src-tauri/Cargo.toml:21-31` — deps actuales.
- `src-tauri/src/error.rs` — `AppError` actual.
- `src-tauri/src/core/pixels.rs:35-77` — helpers reusables
  (`decode_with_format`, `encode_to_png`).
- `src-tauri/src/commands/remove_bg.rs:17-33` — patrón
  `spawn_blocking`.
- `src-tauri/src/commands/shape_mask.rs:17-37` — patrón
  `spawn_blocking` con argumentos múltiples.
- `src-tauri/src/lib.rs:7-26` — patrón de registro de comandos.
- `src-tauri/capabilities/default.json:6` — `dialog:default` ya
  presente.
- `src/lib/api.ts:1-46` — patrón wrappers `invoke<T>`.
- `src/lib/types.ts:1-39` — interfaces de comandos.
- `src/main.ts:103-242` — patrón de handlers del toolbar.
- `src/components/toolbar.ts:6-13` — `btn-export` ya renderizado.
