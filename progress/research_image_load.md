# Research — image_load (feature #3)

**Pregunta del leader:** Cerrar 9 decisiones técnicas para implementar la feature `image_load` (id=3): crate `image` (versión/features/API), `tempfile` como dev-dep, diseño del file dialog (Rust nativo vs `tauri-plugin-dialog`), validación >50 MB, forma de los bytes devueltos, `format: String` en la respuesta, wiring frontend mínimo, lista exacta de dependencias a añadir, y patrones para mocks/fixtures.

## Contexto
- Feature relacionada: #3 `image_load` (status `in_progress`).
- Criterios de aceptación (resumen):
  - `src-tauri/src/commands/image_load.rs` con `#[tauri::command] load_image`.
  - Struct retorno `{ width: u32, height: u32, format: String, data: Vec<u8> }`.
  - PNG + JPG + WebP soportados.
  - Rechazar archivos > 50 MB con error claro.
  - Tests en `src-tauri/tests/image_load_test.rs`: PNG válido, JPG válido, archivo inexistente, formato no soportado.
  - Tests usan `tempfile::TempDir` e imágenes generadas in-memory.
- Restricciones de `docs/architecture.md`:
  - Comando es la frontera Tauri; valida input, llama a `core/`, serializa salida.
  - `core/` no conoce Tauri.
  - Sin estado global; cada comando es función pura `(input) → output`.
  - IO (lectura de archivos) vive en `commands/`, no en `core/`.
  - Dependencia `image` ya está justificada en la tabla para esta feature; `tempfile` no aparece (debe quedar como dev-dep, no runtime).
- Restricciones de `docs/conventions.md`:
  - `AppError` con `thiserror`, sin `unwrap()` en producción, mensajes en español.
  - Variantes ya nombradas (extensibles aquí): `FileNotFound`, `UnsupportedFormat`, `ImageTooLarge(u64, u64)`, `InvalidDimensions`, `Internal`.
  - Rust edición 2021, MSRV `1.77` (actual en `src-tauri/Cargo.toml`).
- Restricciones de `docs/verification.md`:
  - Tests Rust generan imágenes in-memory con `DynamicImage::write_to`. **No** PNG commiteados.
  - Tests de integración llaman al comando como función Rust normal.
- Estado del repo: Tauri 2.11 con TS + Vite + Vitest, frontend vanilla, `@tauri-apps/api ^2` ya instalado. Botón `btn-open` ya renderizado por `src/components/toolbar.ts` (sin handler).

---

## 1. Crate `image`

### Versión y MSRV — DECISIÓN CRÍTICA

**Decisión:** `image = { version = "0.25.6", default-features = false, features = ["png", "jpeg", "webp", "rayon"] }`.

**Motivos del pin a `0.25.6` y no a la última `0.25.10`:**

| Versión        | MSRV       | Release    |
|----------------|------------|------------|
| 0.25.0         | 1.67.1     | 2024       |
| **0.25.6**     | **1.70**   | 2025-03-25 |
| 0.25.7 (yanked)| 1.85       | 2025       |
| 0.25.8, 0.25.9 | ≥ 1.85     | 2025       |
| 0.25.10        | 1.88       | 2026-03-10 |

Nuestro proyecto declara `rust-version = "1.77"` en `src-tauri/Cargo.toml`. Si añadimos `image = "0.25"` cargo resuelve a `0.25.10`, lo cual **rompe la MSRV declarada** (1.77 < 1.88) y `cargo check` fallará con un error de "package requires rustc 1.88". 

Dos opciones plausibles:

- **Opción A (recomendada): pinear `image = "=0.25.6"`** y no actualizar MSRV. Pros: MSRV intacto, el research del bootstrap no se contradice, builds reproducibles. Contras: nos perdemos mejoras de WebP decoder (2x-2.5x) que llegaron en 0.25.4 — **ya están en 0.25.6** así que no se pierden; las correcciones de detección de formato y escritura ICC que llegaron en 0.25.6 **sí están**. Realmente solo nos perdemos cambios menores de 0.25.8-0.25.10.
- **Opción B: bumpear MSRV del proyecto a `1.88`** y permitir `image = "0.25"`. Pros: siempre la última. Contras: cambia una decisión documentada en `progress/research_bootstrap_tauri.md` y `impl_bootstrap_tauri.md`; nadie con Rust <1.88 (relativamente reciente) puede compilar; introduce churn de docs.

**Recomendación final: Opción A — pin a `=0.25.6`.** Es la opción más conservadora y respeta el research previo. El leader puede revisar más adelante si quiere unificar bumpeo de MSRV en una feature dedicada. Documentar la pin en el `Cargo.toml` con un comentario `// MSRV-compat: 0.25.7+ requiere rustc >= 1.85`.

**Comando exacto:**
```bash
cargo add image@=0.25.6 --no-default-features --features png,jpeg,webp,rayon --manifest-path src-tauri/Cargo.toml
```

### Features a habilitar

`image 0.25.x` tiene en `default = ["rayon", "default-formats"]`, donde `default-formats = ["avif", "bmp", "dds", "exr", "ff", "gif", "hdr", "ico", "jpeg", "png", "pnm", "qoi", "tga", "tiff", "webp"]`. Habilitar `default-features = true` trae 14 formatos + dependencias transitivas (libavif, libheif vía features, etc.) que no necesitamos.

**Decisión: `default-features = false` + `features = ["png", "jpeg", "webp", "rayon"]`.** Justificación:

- `png`, `jpeg`, `webp`: estrictamente requeridos por el acceptance.
- `rayon`: el resize Lanczos3 de feature 5 (`resize_image`) se beneficia muchísimo del paralelismo de `rayon` para imágenes grandes. No añadirlo aquí significa que feature 5 tendrá que volver a tocar `Cargo.toml` para añadirlo, pero sí lo añadimos ya nos ahorra ese churn y el coste de compilación es mínimo (`rayon` es liviano).
- **No** `avif`, `tiff`, `gif`, `bmp`, `dds`, `exr`, `hdr`, `ico`, `pnm`, `qoi`, `tga`, `ff`: no requeridos por ninguna feature del backlog. Reducen tiempo de compilación y bloat del binario.

**WebP out-of-the-box:** `image 0.25.x` lo soporta vía la dependencia `image-webp ^0.2`. **Soporta decode lossless y lossy** ambos (mejora de 2-2.5x para lossless decoder llegó en 0.25.4). No requiere bindings nativos (no necesita `libwebp` instalado en el sistema; `image-webp` es pure Rust). Encode WebP también funciona; quality 0-100 en `WebPEncoder::new_lossy(...)`.

### API de decode + detección de formato

**Decisión: usar `image::ImageReader::new(...).with_guessed_format()?.decode()?`** y NO `image::load_from_memory(...)`. Motivos:

- `load_from_memory(bytes)` internamente llama a `guess_format(bytes)` y luego decodifica. Funciona pero **no expone el `ImageFormat`** intermedio, así que para conocer el formato hay que volver a llamar `guess_format(bytes)` (duplicación).
- `ImageReader::new(Cursor::new(bytes)).with_guessed_format()?` devuelve un `ImageReader` con `.format() -> Option<ImageFormat>` accesible **antes** de decodificar. Esto encaja perfectamente con nuestra struct de retorno (`format: String`).
- Es el patrón documentado oficialmente en docs.rs.

**Snippet de referencia:**

```rust
use std::io::Cursor;
use image::{DynamicImage, ImageFormat, ImageReader};

fn decode_with_format(bytes: &[u8]) -> Result<(DynamicImage, ImageFormat), AppError> {
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| AppError::Internal(format!("error leyendo bytes: {e}")))?;
    let format = reader
        .format()
        .ok_or_else(|| AppError::UnsupportedFormat("formato desconocido".into()))?;
    let img = reader
        .decode()
        .map_err(|e| AppError::UnsupportedFormat(format!("no se pudo decodificar: {e}")))?;
    Ok((img, format))
}
```

### Extracción de width, height, format

- `DynamicImage::width() -> u32` y `DynamicImage::height() -> u32`: directos.
- `ImageFormat::extensions_str() -> &'static [&'static str]`: devuelve el array de extensiones; tomar `[0]` para el formato canónico:
  - `Png` → `"png"`
  - `Jpeg` → `"jpg"` (no `"jpeg"`)
  - `WebP` → `"webp"`
  
**Atención**: la primera extensión de `Jpeg` es `"jpg"`, no `"jpeg"`. Si queremos `"jpeg"` consistente con MIME, usar `to_mime_type()` y partir por `/`, o un `match` explícito. Recomendación: usar `extensions_str()[0]` y aceptar `"jpg"` como string canónico — es lo que el ecosistema Rust usa por defecto y queda consistente con la extensión real del archivo. Documentar este detalle en `commands/image_load.rs`.

```rust
let format_str = format.extensions_str().first().copied().unwrap_or("unknown").to_string();
```

### Re-encoding vs bytes originales — ver §5.

### Casos de error a mapear a AppError

Variantes nuevas a añadir a `src-tauri/src/error.rs`:

```rust
#[error("archivo no encontrado: {0}")]
FileNotFound(String),

#[error("formato no soportado: {0}")]
UnsupportedFormat(String),

#[error("imagen demasiado grande: {0} bytes (máx {1})")]
ImageTooLarge(u64, u64),

#[error("error de IO: {0}")]
Io(String),
```

`InvalidDimensions(u32, u32)` ya está documentada en `conventions.md` pero la dejamos para feature 5 (`resize_image`) — aquí no aplica.

Mapeo:
- `std::io::ErrorKind::NotFound` (al hacer `fs::metadata(path)` o `fs::read(path)`) → `AppError::FileNotFound(path.to_string())`.
- Otro IO error → `AppError::Io(format!("{e}"))`.
- `ImageReader::with_guessed_format()` devuelve un `io::Error` (raro porque usamos `Cursor`); también va a `AppError::Io`.
- `reader.format()` → `None` cuando los magic bytes no coinciden con ningún formato conocido → `AppError::UnsupportedFormat("formato desconocido")`.
- `reader.decode()` → `ImageError` cuando los bytes están corruptos o son de un formato soportado pero malformado → `AppError::UnsupportedFormat(format!("decodificación falló: {e}"))`.
- Imagen 0x0: tras decodificar, `img.width() == 0 || img.height() == 0` → tratarlo como `UnsupportedFormat("imagen vacía")`. En la práctica, `image` ya rechaza estas durante el decode, pero defendemos en profundidad.
- Tamaño excesivo: ver §4.

---

## 2. `tempfile` como dev-dependency

### Versión

**Decisión:** `tempfile = "3"` (resuelve a `3.27.0` o superior). El semver minor de tempfile 3.x es muy estable.

**Comando exacto:**
```bash
cargo add tempfile@3 --dev --manifest-path src-tauri/Cargo.toml
```

### Por qué solo como dev-dep

- `docs/architecture.md` lista las dependencias runtime permitidas. `tempfile` **no** aparece, por lo que va a `[dev-dependencies]`.
- El acceptance pide explícitamente `tempfile::TempDir` para los tests de filesystem.
- En producción, el comando recibe un `path: String` ya resuelto por el frontend (ver §3); no necesita crear temporales.

### Snippet de uso típico para tests

```rust
use std::fs;
use std::io::Cursor;
use tempfile::TempDir;
use image::{DynamicImage, ImageFormat, ImageBuffer, Rgba};

fn red_png_bytes(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .unwrap();
    bytes
}

#[test]
fn test_load_png_from_temp_file() {
    let dir = TempDir::new().expect("crear TempDir");
    let path = dir.path().join("red.png");
    fs::write(&path, red_png_bytes(64, 32)).expect("escribir PNG");

    let result = simple_image_editor_lib::load_image(path.to_string_lossy().to_string())
        .expect("load_image debe funcionar");
    assert_eq!(result.width, 64);
    assert_eq!(result.height, 32);
    assert_eq!(result.format, "png");
}
```

> Nota sobre `ImageFormat` vs `ImageOutputFormat`: en `image 0.25.x` se consolidó la API. Para `write_to`, **el segundo argumento es `ImageFormat`**, no `ImageOutputFormat` como aparecía en versiones anteriores y en el snippet de `docs/verification.md`. El snippet actual de `docs/verification.md` usa `ImageOutputFormat::Png` lo cual es de la API antigua (0.24.x). El implementer debe usar `ImageFormat::Png` directamente. **Riesgo abierto**: `docs/verification.md` está desactualizado; el leader puede abrir una micro-feature de docs después para arreglarlo, pero la decisión inmediata es seguir la API 0.25 en los nuevos tests.

---

## 3. File dialog: Diseño A (path como parámetro) vs Diseño B (dialog desde Rust)

### Diseño A — `load_image(path: String) -> LoadedImage`

El frontend abre el file picker (vía `tauri-plugin-dialog`) y pasa el path absoluto al backend, que lo lee con `fs::read`.

- **Pros:**
  - **Testeable como función Rust pura**: los tests pueden crear un PNG en `TempDir`, pasar su `path.to_string()` al comando y verificar el resultado. **Esto es exactamente lo que pide el acceptance**.
  - Encaja con el flow de `export_image` (feature 9: `export_image(data, format, quality, path)`) — homogeneidad: todos los comandos que tocan filesystem reciben `path` como string.
  - Separación de capas limpia: el dialog es UI, vive en el frontend; el IO de archivo es backend.
  - Si en el futuro queremos cargar imágenes desde otra fuente (drag-and-drop, URL, paste de clipboard), el backend ya está agnóstico del origen.
- **Contras:**
  - Necesita `tauri-plugin-dialog` (o equivalente) en el frontend.
  - Una vuelta más por IPC (frontend invoca dialog, recibe path, invoca `load_image`). Despreciable en práctica.

### Diseño B — `load_image() -> LoadedImage` (dialog desde Rust)

El comando abre internamente un file dialog (con `rfd::FileDialog` o `tauri-plugin-dialog` desde el contexto de la app).

- **Pros:**
  - Un solo invoke desde el frontend.
- **Contras:**
  - **No testeable como función Rust normal**: necesita levantar el runtime Tauri o mockear `tauri::AppHandle`. Esto **rompe el acceptance** que exige tests con `tempfile::TempDir`.
  - Bloquea hasta que el usuario elija; comportamiento difícil de razonar en tests.
  - `rfd` introduciría una nueva dependencia runtime que **no está justificada** por architecture.md; habría que abrir un research aparte.
  - Mezcla la capa de comando con UI nativa.

### Recomendación final

**Diseño A.** El criterio de aceptación es decisivo: los tests con `tempfile::TempDir` solo son posibles si el comando recibe el path como parámetro. Coincide con la intuición del leader y mantiene la arquitectura limpia. Signatura final:

```rust
#[tauri::command]
pub fn load_image(path: String) -> Result<LoadedImage, AppError>
```

> Nota sobre `path: String` vs `path: PathBuf`: el IPC de Tauri serializa `PathBuf` como string en JSON, así que ambos funcionan. Usar `String` porque (a) es lo que devuelve `open()` del plugin de dialog, (b) es coherente con `export_image(... path: String)` y otros comandos.

### Necesidad de `tauri-plugin-dialog`

`<input type="file">` HTML estándar en un webview Tauri devuelve un `File` con `name` y bytes accesibles vía `arrayBuffer()`, pero **NO un path absoluto del sistema de archivos**. Como nuestro backend lee con `fs::read(path)`, **necesitamos `tauri-plugin-dialog`** para que el frontend obtenga el path absoluto y se lo pase al backend.

**Alternativa descartada**: leer los bytes en el frontend con `<input type="file">` + `FileReader` y mandarlos directo a `load_image(data: Vec<u8>)`. Funcional pero (1) no aprovecha el `path` (no podemos guardar metadatos como "imagen abierta desde /Users/.../foo.png" para reabrir), (2) duplica los bytes en memoria del webview Y del proceso Rust durante el IPC, (3) `<input type="file">` no se integra bien estéticamente con apps de escritorio (estilo browser).

### Versión y registro de `tauri-plugin-dialog`

**Decisión:** `tauri-plugin-dialog = "2"` (resuelve a `2.7.1`).

**Comandos exactos:**
```bash
cargo add tauri-plugin-dialog@2 --manifest-path src-tauri/Cargo.toml
npm install @tauri-apps/plugin-dialog@^2
```

**Registro en Rust** (modificar `src-tauri/src/lib.rs`):

```rust
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())              // <-- añadir
        .invoke_handler(tauri::generate_handler![greet, load_image])
        .run(tauri::generate_context!())
        .expect("error al arrancar la aplicación Tauri");
}
```

**Permisos en `src-tauri/capabilities/default.json`**: añadir `"dialog:default"` (incluye `allow-open`, `allow-save`, `allow-message`):

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "Permisos por defecto para la ventana principal",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "dialog:default"
  ]
}
```

**API desde TypeScript** (`@tauri-apps/plugin-dialog`):

```ts
import { open } from "@tauri-apps/plugin-dialog";

const path = await open({
  multiple: false,
  directory: false,
  filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg", "webp"] }],
});
// path: string | string[] | null
```

`open()` devuelve `string` (path absoluto del sistema de archivos en Linux/macOS/Windows) o `null` si el usuario cancela. En iOS/Android devolvería URIs (`file://` / `content://`), pero no aplicamos a esos targets.

---

## 4. Validación >50 MB

### Cuándo validar

**Decisión: validar con `fs::metadata(path)?.len()` ANTES de leer el archivo.** Motivos:

- Leer 50+ MB a memoria solo para descartar es desperdicio masivo. Una operación de `metadata` es ~µs.
- El usuario ve el error en milisegundos en vez de esperar a que se cargue todo.
- Si el archivo cambia entre `metadata` y `read` (TOCTOU), el peor caso es que se cargue un archivo ligeramente más grande del que medimos. Para el límite de 50 MB no es un riesgo de seguridad real; es un sanity check.

### Constante y unidades

**Decisión: 50 MiB binarios (52,428,800 bytes).** `50 * 1024 * 1024 = 52_428_800`. El criterio dice "50 MB" sin especificar binario/decimal; los usuarios de aplicaciones de escritorio (especialmente devs) entienden "MB" como MiB en el contexto de límites técnicos. Documentar la unidad en el comentario de la constante:

```rust
// 50 MiB en bytes binarios (52_428_800). Si en el futuro queremos
// 50 MB decimales (50_000_000), cambiar aquí.
const MAX_IMAGE_BYTES: u64 = 50 * 1024 * 1024;
```

### Snippet de validación

```rust
use std::fs;
use std::path::Path;

pub fn load_image(path: String) -> Result<LoadedImage, AppError> {
    let p = Path::new(&path);

    let meta = fs::metadata(p).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => AppError::FileNotFound(path.clone()),
        _ => AppError::Io(format!("{e}")),
    })?;

    let size = meta.len();
    if size > MAX_IMAGE_BYTES {
        return Err(AppError::ImageTooLarge(size, MAX_IMAGE_BYTES));
    }

    let bytes = fs::read(p).map_err(|e| AppError::Io(format!("{e}")))?;
    // ... decode, validate, return
}
```

`AppError::ImageTooLarge(u64, u64)` ya está documentada en `docs/conventions.md` como `(tamaño_actual, máximo)`.

---

## 5. Forma de los bytes devueltos

### Opciones

- **Opción 1 — Bytes originales (`fs::read(path)`)**: devolvemos lo que está en disco tal cual.
- **Opción 2 — PNG canónico re-encodeado**: decodificamos → `DynamicImage` → `write_to(... ImageFormat::Png)`.
- **Opción 3 — RGBA8 crudo**: decodificamos → `to_rgba8()` → `into_raw()` → `Vec<u8>` con 4 bytes por píxel.

### Análisis para features siguientes

| Feature siguiente            | Opción 1 (originales) | Opción 2 (PNG canónico) | Opción 3 (RGBA8 crudo) |
|------------------------------|-----------------------|--------------------------|------------------------|
| `image_preview` (feature 4)  | `createImageBitmap(new Blob([...]))` decodifica el formato original | igual, decodifica PNG | `ImageData` directo (más rápido) pero hay que conocer width/height |
| `resize_image` (feature 5)   | Backend re-decodifica (formato variable, JPG aceptable) | Backend re-decodifica PNG | Backend reconstruye `ImageBuffer` directo desde RGBA8 |
| `crop_image` (feature 6)     | Re-decodifica | Re-decodifica | Memcpy de rectángulos, ultra-rápido |
| `remove_background` (7)      | Re-decodifica | Re-decodifica | Itera buffer directo |
| `export_image` (9)           | Re-decodifica para cambiar formato | Re-decodifica | Reconstruye `ImageBuffer`, sin doble decode |

### Trade-offs

- **Opción 1**: payload IPC más pequeño (JPG comprimido vs PNG sin compresión); cada operación posterior paga el coste de decode.
- **Opción 2**: payload medio (PNG); decode siempre desde PNG; ventaja menor: PNG sin pérdida garantiza que las features de edición no se compongan con artefactos JPG.
- **Opción 3**: payload **enorme** (1024×1024 RGBA8 = 4 MB; con un PNG comprimido equivalente serían ~500 KB). Ganancia de performance solo si las features de edición se encadenan sin guardar/cargar en medio.

### Recomendación final

**Opción 2 — PNG canónico re-encodeado.** Motivos:

1. **Lossless garantizado**: cargar un JPG y exportarlo después no introduce doble compresión JPG (artefactos acumulativos). El usuario edita en PNG y elige el formato final al exportar.
2. **Payload IPC manejable**: para una imagen típica (1080p), un PNG suele ser 1-5 MB. Aceptable para el IPC de Tauri.
3. **Pipeline backend uniforme**: todas las features posteriores reciben bytes que sabemos son PNG; el código de decode puede asumir formato sin re-detectar.
4. **El coste de CPU al cargar es pequeño** (~50-200 ms para imágenes típicas).
5. **No es Opción 3** porque (a) infla el payload IPC, (b) obliga a transportar width/height fuera de banda (ya lo hacemos en la struct, ok, pero introduce un acoplamiento extra), (c) hace que el frontend tenga que reconstruir un `ImageBitmap` desde un `Uint8ClampedArray` + dimensiones, que es más torpe que `createImageBitmap(new Blob([...]))`.

**Snippet del re-encode:**

```rust
fn encode_to_png(img: &DynamicImage) -> Result<Vec<u8>, AppError> {
    let mut buf = Vec::with_capacity(64 * 1024);
    img.write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| AppError::Internal(format!("encode PNG falló: {e}")))?;
    Ok(buf)
}
```

> Riesgo abierto para feature 7 (`remove_background`): si decidimos usar un crate externo como `rembg-rs` que espera RGBA8 directo, habrá que decodificar el PNG en el backend de nuevo. No es problema, pero queda anotado.

> Riesgo abierto: si una imagen carga a 10 MB de PNG canónico y empezamos a encadenar ops (resize → crop → mask), el IPC empieza a pagar el coste de serializar 10 MB de `Vec<u8>` en cada round-trip. Para 50 MB de input puede llegar a ser visible. Mitigaciones futuras: (a) cache de bytes en el backend con un handle (rompería "no estado global", pero podría justificarse con un research aparte), (b) IPC binario con `tauri::ipc::Channel`. **No bloqueante para esta feature.**

---

## 6. Manejo del `format: String`

**Decisión:** devolver el **formato detectado del archivo original**, no el formato canónico al que re-encodeamos.

Justificación: el frontend quiere mostrar al usuario "Imagen JPG cargada (1920×1080)" o adaptar la UI (p. ej. "Exportar como JPG" preseleccionado en el dropdown si la imagen vino como JPG). Si devolvemos `"png"` siempre porque re-encodeamos, perdemos esa información.

**Implementación:**

```rust
let reader = ImageReader::new(Cursor::new(&bytes))
    .with_guessed_format()
    .map_err(|e| AppError::Io(format!("{e}")))?;

let detected_format = reader
    .format()
    .ok_or_else(|| AppError::UnsupportedFormat("formato desconocido".into()))?;

// Restricción explícita: solo aceptamos PNG/JPG/WebP en esta feature.
let format_str = match detected_format {
    ImageFormat::Png => "png",
    ImageFormat::Jpeg => "jpg",
    ImageFormat::WebP => "webp",
    other => {
        return Err(AppError::UnsupportedFormat(format!(
            "formato no soportado: {:?}",
            other
        )));
    }
}
.to_string();

let img = reader.decode().map_err(|e| AppError::UnsupportedFormat(format!("decode: {e}")))?;
let canonical_bytes = encode_to_png(&img)?;
```

> Nota sobre `Jpeg` → `"jpg"`: usar el match explícito en vez de `extensions_str()[0]` nos da control total sobre los strings que el frontend recibe. Documentar el contrato: el frontend debe esperar exactamente `"png"` | `"jpg"` | `"webp"` (no `"jpeg"`).

---

## 7. Wiring frontend mínimo

### `src/lib/types.ts` (nuevo)

```ts
export interface LoadedImage {
  width: number;
  height: number;
  format: "png" | "jpg" | "webp";
  data: Uint8Array;
}
```

> Nota: Tauri serializa `Vec<u8>` de Rust como un array de números en JSON por defecto, lo cual es **muy ineficiente** para payloads grandes (cada byte se vuelve un dígito-coma en JSON, ~3x más). Tauri 2.x ya transporta `Vec<u8>` como binario nativo si el comando lo retorna y el cliente lo recibe con `invoke()` normal. Verificar en el implementer; si vemos payloads inflados, anotar para investigar `tauri::ipc::Response`. **No bloqueante.**

### `src/lib/api.ts` (nuevo)

```ts
import { invoke } from "@tauri-apps/api/core";

import type { LoadedImage } from "./types";

export async function loadImage(path: string): Promise<LoadedImage> {
  return invoke("load_image", { path });
}
```

> Nota: en Tauri 2.x el módulo es `@tauri-apps/api/core`, no `@tauri-apps/api/tauri` (que es Tauri 1.x). El research de bootstrap ya menciona Tauri 2.11. El snippet de `docs/conventions.md` muestra `@tauri-apps/api/tauri` que está desactualizado; el implementer debe usar `@tauri-apps/api/core`. **Riesgo abierto**: `docs/conventions.md` también está ligeramente desactualizado en este import. Anotar al leader.

### `src/main.ts` — handler del botón `btn-open`

El acceptance de feature 3 **NO exige pintar la imagen** (eso es feature 4). El implementer se limita a:

1. Esperar a que el botón exista.
2. Abrir el dialog.
3. Invocar `loadImage(path)`.
4. Hacer `console.log` del resultado.

```ts
import { open } from "@tauri-apps/plugin-dialog";

import { loadImage } from "./lib/api";

// ... después del setup del shell:
document.getElementById("btn-open")?.addEventListener("click", async () => {
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg", "webp"] }],
  });
  if (typeof selected !== "string") return; // usuario canceló o seleccionó múltiples

  try {
    const img = await loadImage(selected);
    // Feature 4 pintará en el canvas. Por ahora solo loguear.
    console.log("Imagen cargada:", { width: img.width, height: img.height, format: img.format, bytes: img.data.length });
  } catch (e) {
    console.error("Error cargando imagen:", e);
  }
});
```

> **Importante: no inflar el alcance.** No añadir overlays de loading, no manipular el canvas, no introducir un módulo `lib/preview.ts` (es de feature 4). El handler queda como ~10 líneas en `main.ts`.

---

## 8. Dependencias nuevas a añadir

| Dep                       | Tipo            | Versión           | Comando exacto |
|---------------------------|-----------------|-------------------|----------------|
| `image`                   | runtime (Rust)  | `=0.25.6`         | `cargo add image@=0.25.6 --no-default-features --features png,jpeg,webp,rayon --manifest-path src-tauri/Cargo.toml` |
| `tempfile`                | dev (Rust)      | `3` (latest 3.27) | `cargo add tempfile@3 --dev --manifest-path src-tauri/Cargo.toml` |
| `tauri-plugin-dialog`     | runtime (Rust)  | `2` (latest 2.7)  | `cargo add tauri-plugin-dialog@2 --manifest-path src-tauri/Cargo.toml` |
| `@tauri-apps/plugin-dialog` | dep (npm)     | `^2`              | `npm install @tauri-apps/plugin-dialog@^2` |

**Justificación por dep:**
- `image`: requerida por architecture.md y acceptance (`image_load`).
- `tempfile`: requerida por acceptance ("tests usan `tempfile::TempDir`").
- `tauri-plugin-dialog` (Rust + npm): requerida por Diseño A (§3) — el frontend necesita un path absoluto y `<input type="file">` no lo da.

**NO añadir:**
- `rfd` (Rust file dialog crate): solo aplicaría en Diseño B; descartado.
- `webp` crate independiente: `image-webp` ya entra como dependencia transitiva del feature `webp` de `image`.
- Ningún otro plugin de Tauri.

---

## 9. Mocks/fixtures para tests

### Generar PNG válido in-memory

```rust
use std::io::Cursor;
use image::{DynamicImage, ImageBuffer, ImageFormat, Rgba};

fn red_png(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG");
    bytes
}
```

### Generar JPG válido in-memory

JPG no soporta canal alpha; usar `Rgb` en vez de `Rgba`. La quality va dentro del encoder, no en el `ImageFormat`.

```rust
use image::{DynamicImage, ImageBuffer, Rgb};
use image::codecs::jpeg::JpegEncoder;

fn red_jpg(w: u32, h: u32, quality: u8) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgb([255u8, 0, 0]));
    let dynimg = DynamicImage::ImageRgb8(img);
    let mut bytes = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut bytes, quality);
    dynimg.write_with_encoder(encoder).expect("encode JPG");
    bytes
}
```

(`quality = 90` es razonable para fixtures.)

### Generar WebP válido in-memory

```rust
use image::codecs::webp::WebPEncoder;

fn red_webp(w: u32, h: u32) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |_, _| Rgba([255u8, 0, 0, 255]));
    let dynimg = DynamicImage::ImageRgba8(img);
    let mut bytes = Vec::new();
    let encoder = WebPEncoder::new_lossless(&mut bytes);
    dynimg.write_with_encoder(encoder).expect("encode WebP");
    bytes
}
```

> Nota: `WebPEncoder` solo expone lossless en `image-webp` 0.2 (la versión usada por `image 0.25`). Para lossy hay que recurrir al crate `webp` independiente. Como nuestro acceptance solo pide *decodear* WebP (no encodear), basta con lossless para tests.

### Generar archivo no soportado

```rust
fn unsupported_bytes() -> Vec<u8> {
    // Bytes aleatorios que no coinciden con magic bytes de ningún formato.
    vec![0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4A]
}
```

O bien escribir `b"this is not an image"` con `fs::write` a un `.png` falso.

### Provocar "archivo demasiado grande"

**Decisión recomendada por el leader:** escribir 51 MiB de ceros con `fs::write` y comprobar que el comando rechaza antes de decodificar.

```rust
#[test]
fn test_rejects_files_above_50mib() {
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("huge.png");
    let huge = vec![0u8; (50 * 1024 * 1024) + 1]; // 50 MiB + 1 byte
    fs::write(&path, &huge).unwrap();

    let err = simple_image_editor_lib::load_image(path.to_string_lossy().to_string())
        .expect_err("debe rechazar archivos > 50 MiB");
    match err {
        AppError::ImageTooLarge(actual, max) => {
            assert_eq!(actual, (50 * 1024 * 1024) + 1);
            assert_eq!(max, 50 * 1024 * 1024);
        }
        other => panic!("error inesperado: {:?}", other),
    }
}
```

**Coste y validación:**
- Escribir 50 MiB de ceros con `fs::write` toma < 500 ms en SSD moderno (<200 ms en NVMe). En CI cloud puede tardar hasta 1-2 s en discos lentos. **Aceptable** según `docs/architecture.md` ("imágenes hasta 50 MB en < 5 s").
- Mantenerlo a un único test (no parametrizar 5 variantes).
- `vec![0u8; ...]` reserva en RAM 50 MiB; pico de memoria del test ~150 MiB (Vec + Vec escrito a disco + page cache). No bloqueante en runners CI estándar (4-8 GB).
- Alternativa rechazada: comprobar el tamaño *del Vec en memoria* sin escribir a disco. No funciona porque nuestro comando recibe un `path` y hace `fs::metadata(path).len()`; tiene que existir el archivo.

Si el test resulta demasiado lento en CI, una alternativa final es **truncar** un archivo a 51 MiB con `File::set_len()`, que en la mayoría de filesystems es instantáneo y no escribe páginas:

```rust
use std::fs::OpenOptions;

let f = OpenOptions::new().write(true).create(true).truncate(true).open(&path).unwrap();
f.set_len((50 * 1024 * 1024) + 1).unwrap();
```

`fs::metadata().len()` reportará 51 MiB sin que el archivo ocupe espacio real (sparse file). **Recomendación: usar `set_len()`** por ser ~10-100x más rápido. Documentar el uso de sparse file en el comentario del test.

---

## Anti-patrones identificados

- ❌ Usar `image::load_from_memory()` y luego volver a llamar `guess_format()` para obtener el formato (duplica decode/scan). Solución: usar `ImageReader::with_guessed_format()`.
- ❌ Devolver `format: "jpeg"` cuando `extensions_str()[0]` es `"jpg"`. Inconsistente. Usar match explícito.
- ❌ Validar tamaño leyendo todos los bytes y comparando `len()`. Desperdicia memoria y tiempo. Usar `fs::metadata().len()`.
- ❌ Devolver bytes RGBA8 crudos (Opción 3). Infla payload IPC y obliga al frontend a reconstruir manualmente. Usar PNG canónico.
- ❌ Abrir el file dialog desde Rust (`rfd` o el plugin desde el comando). Rompe la testeabilidad como función pura.
- ❌ Olvidar `default-features = false` en `image`. Trae 14 formatos y dependencias innecesarias.
- ❌ Usar `image = "0.25"` sin pin: cargo resuelve a 0.25.10 que requiere rustc 1.88 (rompemos MSRV 1.77).
- ❌ Usar `ImageOutputFormat::Png` como en el snippet de `docs/verification.md`: API antigua (0.24). En 0.25 se llama `ImageFormat::Png` y se pasa a `write_to(..., ImageFormat::Png)`.
- ❌ Importar `@tauri-apps/api/tauri` (Tauri 1.x). En Tauri 2.x es `@tauri-apps/api/core`.
- ❌ Pintar la imagen en el canvas dentro de feature 3. Es feature 4.

---

## Riesgos abiertos para features futuras

1. **Payload IPC con PNG grande**: si una imagen 50 MB JPG re-encodeada a PNG supera los 200 MB, el IPC puede degradar. Mitigaciones futuras vía `tauri::ipc::Channel` o store en backend con handle (requiere research aparte por romper "sin estado global").
2. **MSRV del proyecto vs MSRV del ecosistema**: muchos crates de imagen avanzan rápido. Pinear `image=0.25.6` funciona ahora; en el futuro `tauri-plugin-dialog` u otros pueden requerir rustc más reciente. Plan: revisar MSRV en un research dedicado antes de cada bump mayor de Tauri o `image`.
3. **`docs/verification.md` y `docs/conventions.md` ligeramente desactualizados**: usan `ImageOutputFormat` (API 0.24) y `@tauri-apps/api/tauri` (Tauri 1). Sugiero al leader micro-feature de docs después de cerrar feature 3.
4. **WebP encode lossy**: si en feature 9 (`export_image`) queremos WebP con `quality 1-100`, el encoder de `image-webp` solo expone lossless. Habrá que añadir el crate `webp` (libwebp bindings nativos) o usar `ravif`/equivalente. **No bloqueante hoy**, pero anotar.
5. **Tamaño máximo 50 MiB binarios vs 50 MB decimales**: si un product manager dice "el límite son 50 MB en disco" (decimal), nuestros tests con 50 MiB están fuera por 2.4 MB. Defendido en comentario; revisable.
6. **Format string `"jpg"` vs `"jpeg"`**: si el frontend espera MIME (`"image/jpeg"`), habrá que ajustar. Mantener el contrato documentado en `src/lib/types.ts`.
7. **WebP lossy decode**: el acceptance dice "WebP soportado". `image-webp 0.2` decodifica lossless y lossy, así que está cubierto. Verificar en tests con un fixture lossy real si surge duda.

---

## Plan de adopción mínimo (para el implementer)

1. Modificar `src-tauri/Cargo.toml`:
   - `cargo add image@=0.25.6 --no-default-features --features png,jpeg,webp,rayon --manifest-path src-tauri/Cargo.toml`
   - `cargo add tempfile@3 --dev --manifest-path src-tauri/Cargo.toml`
   - `cargo add tauri-plugin-dialog@2 --manifest-path src-tauri/Cargo.toml`
2. Modificar `src-tauri/src/error.rs`: añadir variantes `FileNotFound(String)`, `UnsupportedFormat(String)`, `ImageTooLarge(u64, u64)`, `Io(String)`.
3. Crear `src-tauri/src/commands/image_load.rs` con:
   - Const `MAX_IMAGE_BYTES`.
   - Struct `LoadedImage { width: u32, height: u32, format: String, data: Vec<u8> }` con `derive(serde::Serialize)`.
   - `#[tauri::command] pub fn load_image(path: String) -> Result<LoadedImage, AppError>`.
4. Modificar `src-tauri/src/commands/mod.rs`: añadir `pub mod image_load;`.
5. Modificar `src-tauri/src/lib.rs`:
   - Añadir `pub use commands::image_load::{LoadedImage, load_image};` para tests.
   - Registrar `.plugin(tauri_plugin_dialog::init())` antes del `invoke_handler`.
   - Añadir `load_image` al `generate_handler!`.
6. Modificar `src-tauri/capabilities/default.json`: añadir `"dialog:default"` al array `permissions`.
7. Crear `src-tauri/tests/image_load_test.rs` con tests: PNG, JPG, WebP, archivo inexistente, formato no soportado, tamaño >50 MiB (usar `set_len` sparse).
8. Crear `src/lib/types.ts` con interface `LoadedImage`.
9. Crear `src/lib/api.ts` con `loadImage(path: string)`.
10. Modificar `src/main.ts`: añadir handler de `btn-open` que invoca `open()` + `loadImage()` + `console.log`. **Sin** pintar canvas.
11. `npm install @tauri-apps/plugin-dialog@^2`.
12. Ejecutar `./init.sh` y verificar verde.

---

## Fuentes consultadas

- https://crates.io/crates/image (versión 0.25.10 latest, MSRV 1.88)
- https://docs.rs/image/0.25.10/image/ (API ImageReader, guess_format, ImageFormat)
- https://docs.rs/image/0.25.10/image/struct.ImageReader.html (patrón with_guessed_format)
- https://docs.rs/image/0.25.10/image/fn.guess_format.html (signatura `&[u8] -> ImageResult<ImageFormat>`)
- https://docs.rs/image/0.25.10/image/enum.ImageFormat.html (extensions_str, to_mime_type)
- https://github.com/image-rs/image/blob/main/Cargo.toml (default = ["rayon", "default-formats"])
- https://github.com/image-rs/image/blob/v0.25.6/Cargo.toml (MSRV 1.70)
- https://github.com/image-rs/image/blob/main/CHANGES.md (timeline MSRV 0.25.x: 1.67→1.85→1.88)
- https://docs.rs/tempfile/latest/tempfile/ (versión 3.27.0, TempDir usage)
- https://v2.tauri.app/plugin/dialog/ (instalación, registro, permisos `dialog:default`)
- https://v2.tauri.app/reference/javascript/dialog/ (open() devuelve string path absoluto)
- https://docs.rs/tauri-plugin-dialog/2.7.1/tauri_plugin_dialog/ (versión 2.7.1, init())
- `src-tauri/Cargo.toml:5` (rust-version = "1.77" actual del proyecto)
- `src-tauri/src/error.rs` (AppError actual con solo `Internal`)
- `src-tauri/src/lib.rs:13` (`invoke_handler` actual con `greet`)
- `src-tauri/capabilities/default.json` (permisos actuales: `core:default`)
- `src/components/toolbar.ts` (botón `btn-open` ya renderizado, sin handler)
- `src/main.ts` (entry point del frontend; sin lógica de carga)
- `docs/architecture.md` §"Dependencias permitidas" (image justificado en image_load)
- `docs/conventions.md` §"Manejo de errores" (variantes AppError previstas)
- `docs/verification.md` §"Patrones para tests con imágenes" (snippet con API antigua `ImageOutputFormat`)
- `feature_list.json#3` (criterios de aceptación)
- `progress/research_bootstrap_tauri.md` (versión Tauri 2.11, MSRV 1.77, TS+Vite+Vitest)
- `progress/impl_bootstrap_tauri.md` (estado real del repo tras bootstrap)
