# Research — remove_background (feature #7)

**Pregunta del leader:** Cerrar 12 decisiones técnicas para implementar la
feature `remove_background` (id=7): elección crate vs algoritmo manual,
parámetros del algoritmo (color de fondo, tolerancia, flood fill),
signatura del comando, errores, tablero de ajedrez (canvas vs CSS), spinner
UX, tests Rust, tests frontend, dependencias nuevas, anti-patrones, y
concurrencia (`#[tauri::command]` async + `spawn_blocking`).

## Contexto

- Feature relacionada: #7 `remove_background` (status `in_progress`).
- Criterios de aceptación (literal):
  - `src-tauri/src/commands/remove_bg.rs` con `#[tauri::command]
    remove_background(data)`.
  - La elección entre algoritmo manual (color de bordes + flood fill) o un
    crate (ej. `rembg-rs`) está justificada en
    `progress/research_remove_background.md`. **El nombre del informe es
    obligatorio.**
  - El resultado es una imagen PNG con canal alpha donde antes había fondo.
  - Tests Rust con imágenes sintéticas: fondo blanco uniforme + objeto
    rojo → píxeles blancos pasan a `alpha=0`.
  - El frontend muestra un spinner mientras dura la operación (puede tardar
    varios segundos).
  - El resultado se renderiza con un patrón de tablero de ajedrez de fondo
    para evidenciar la transparencia.
- Estado actual del repo (relevante para esta feature):
  - `image = "=0.25.6"` con `png,jpeg,webp,rayon` (ya en `Cargo.toml`).
  - `core::pixels::{decode_with_format, encode_to_png}` reusables; ambos
    devuelven `AppError` con mapeos correctos. **Estos son las piezas
    canónicas** para decodificar PNG/JPG/WebP y re-encodear a PNG canónico.
  - `AppError` ya tiene: `FileNotFound`, `UnsupportedFormat`,
    `ImageTooLarge`, `InvalidDimensions(u32, u32)`,
    `OutOfBounds{x,y,width,height,img_width,img_height}`, `Io`, `Internal`.
    **No** se necesita variante nueva para esta feature.
  - `src-tauri/src/lib.rs` registra `greet`, `load_image`, `resize_image`,
    `crop_image`. Hay que añadir `remove_background`.
  - Frontend: `src/main.ts` mantiene `lastLoaded: LoadedImage | null`,
    `lastImageData: ImageData | null`, `lastRenderedRect: RenderedRect |
    null`. Patrón establecido: tras una mutación, se reasigna `lastLoaded`,
    se re-decodifica vía `decodePngToImageData`, y se re-renderiza con
    `renderPreview`. El `format` cambia a `"png"` tras cada operación.
  - `src/styles.css` tiene los estilos de `.app-toolbar`, `.app-canvas-area`
    (fondo `#2b2b2b`), `#editor`, `#editor.canvas-crop-mode`,
    `.resize-dialog`/`.resize-form`/`.resize-btn`. **No hay estilo de
    spinner ni de tablero de ajedrez.**
  - `vitest.setup.ts` polyfilla `ImageData` y `HTMLDialogElement`.
  - `src/components/` ya alberga `crop-mode.ts`, `resize-dialog.ts`,
    `toolbar.ts`. El patrón establecido es: un módulo por componente con
    funciones que devuelven un disposer o una `Promise` de resultado.
- Restricciones de `docs/architecture.md`: `commands/` valida input + llama
  a `core/`. `core/` sin Tauri. Sin estado global. Performance: > 5 s
  aceptable para `remove_background` con spinner informativo.
- Restricciones de `docs/conventions.md`: Rust 2021, MSRV 1.77.2, mensajes
  `AppError` en español, TS strict, `kebab-case` archivos / `camelCase`
  funciones, IDs DOM `kebab-case`.
- Restricciones de `docs/verification.md`: tests Rust con
  `DynamicImage::write_to(..., ImageFormat::Png)`. Tests frontend con
  Vitest + jsdom.

---

## 1. Manual vs crate (núcleo del informe)

### 1.1 Opción A — Algoritmo manual (color de bordes + flood fill)

**Descripción:** decodificar a RGBA8, muestrear color dominante en los 4
bordes, flood fill desde los bordes marcando todo píxel cuya distancia al
color de fondo esté dentro de la tolerancia, setear `alpha=0` y re-encodear
a PNG.

- **Pros:**
  - **Cero dependencias nuevas.** Toda la operación se hace con primitivas
    de `image 0.25.6` (`to_rgba8`, `ImageBuffer::from_raw`) y stdlib
    (`VecDeque` para BFS).
  - **Cero binario añadido.** No hay modelo de ML, no hay shared library
    nativa. El bundle Tauri sigue siendo ligero (~10-20 MB total típico
    Tauri 2 macOS).
  - **Determinista y testeable trivialmente.** Generamos un PNG sintético
    con fondo blanco + cuadrado rojo central; comprobamos píxel a píxel
    que el perímetro pasa a `alpha=0` y el cuadrado central preserva
    `alpha=255`. Idéntico patrón de fixtures que ya usamos en
    `core::pixels::tests`.
  - **Encaja con el objetivo educacional del proyecto.** El criterio de
    `feature_list.json` lo lista como primera alternativa. La descripción
    de la feature es literal: *"algoritmo simple basado en color
    dominante de bordes o lib externa"*.
  - **Coste de adopción nulo** (sin `cargo add`).
  - **Performance suficiente.** Para imágenes hasta 50 MB (~16 Mpx
    realistas), el flood fill BFS sobre un buffer RGBA8 es O(W·H) con
    constante baja: una ejecución secuencial en Rust nativo está
    típicamente en el rango 100-500 ms para 16 Mpx. Bien dentro del
    presupuesto > 5 s del proyecto.
  - **Sin descargas runtime, sin permisos de red, sin licencias dudosas.**
- **Contras:**
  - **No funciona con fondos complejos** (texturas, gradientes,
    fotografías reales con cielos). Asume fondo "razonablemente
    uniforme" (whiteboard, fondo de producto sobre cartulina, screenshot
    con color sólido).
  - **No funciona si el objeto comparte color con el fondo en sus
    bordes**: por construcción, el flood fill consume esos píxeles.
  - **Halo / anti-aliasing** en los bordes del objeto: los píxeles con
    tono intermedio (mezcla objeto-fondo) pueden quedar opacos con un
    tinte del fondo (efecto fringe). Mitigación parcial: ajustar la
    tolerancia para incluir bordes anti-aliasing, asumiendo a cambio
    algún sangrado al objeto.
  - **Limitaciones conocidas y explícitas en docs**: hay que documentar
    en `progress/impl_remove_background.md` (smoke test) que el
    algoritmo es "best-effort para fondos uniformes" y que el caso
    objetivo es el del criterio (fondo blanco + objeto rojo).

### 1.2 Opción B — Crate `rembg-rs` (ML con ONNX U²-Net)

**Estado del crate en 2026 (verificado en docs.rs / crates.io):**

- **Nombre exacto:** `rembg-rs` (también disponible en
  `https://github.com/WarRaft/rembg-rs`).
- **Última versión:** `0.1.4`, publicada `2025-12-28`.
- **Licencia:** MIT (✅ compatible con el proyecto).
- **Backend:** ONNX Runtime vía el crate `ort ^2.0.0-rc.10` (binding de
  Microsoft ONNX Runtime).
- **Modelos disponibles** (descarga manual o vía script):
  - `u2net.onnx` (~176 MB).
  - `u2net_human_seg.onnx` (~176 MB).
  - `silueta.onnx` (~43 MB).
- **MSRV:** Rust 1.70 (compatible con nuestro 1.77.2).
- **Dependencias transitivas pesadas:** `ort` + `ndarray` + `image
  0.25.9`. `ort` por defecto descarga binarios nativos de ONNX Runtime
  (~30-80 MB por plataforma) o se compila localmente (build largo y con
  CMake/libstdc++).
- **Tamaño total estimado del bundle Tauri:** > 200 MB (binario nativo ONNX
  Runtime ~50 MB + modelo `silueta.onnx` ~43 MB en el caso más liviano +
  dependencias Rust adicionales).
- **Cross-platform:** `ort` soporta macOS/Windows/Linux, pero la
  compatibilidad efectiva en builds firmados de Tauri requiere bundlear
  la `.dylib`/`.dll`/`.so` o que el usuario tenga ONNX Runtime instalado
  en el sistema. **Notarización macOS** y `code-sign` requieren cuidado
  con librerías nativas no firmadas; añade pasos de release.
- **UX en primera ejecución:** salvo que se embebe el modelo (~43-176 MB
  añadidos al binario), la primera invocación descarga el modelo, con
  todos los problemas asociados (red en una app de escritorio educacional,
  permisos de firewall, manejo de error de red).

**Otros crates del ecosistema considerados:**

| Crate                        | Backend                | Modelo            | Estado           |
|------------------------------|------------------------|-------------------|------------------|
| `rmbg`                       | `ort` + `ndarray`      | BRIA RMBG v1.4 (CC non-commercial; **incompatible con uso comercial**) | Activo |
| `outline-core`               | `ort 2.0.0-rc.12`      | U²-Net/BiRefNet/silueta | Activo; ~22-36 MB de deps, 180 KB del crate |
| `rust-background-removal`    | Port WIP de `@imgly`   | ONNX experimental | Experimental     |
| `background_remover`         | Descarga U²-Net desde Google Drive en primer arranque | U²-Net | Frágil (depende de Google Drive) |

Todos comparten el mismo perfil: ONNX runtime nativo, modelo de 43-176 MB,
dependencias pesadas y problemas de empaquetado.

- **Pros del crate:**
  - **Calidad significativamente superior** en fondos complejos, fotos con
    sombras, gradientes, retratos humanos.
  - "Just works" sin tunear tolerancia.
- **Contras del crate:**
  - **Bundle infla de ~15 MB a ~200+ MB.** Mata el objetivo "editor
    sencillo de escritorio Tauri".
  - **Dependencia nativa pesada** (ONNX Runtime). Builds más lentos
    (cargo build de cold ~5-10 min frente a ~30-60 s actuales).
  - **Modelo descargable runtime** o embebido (entre la espada y la
    pared: tamaño binario o UX de primera ejecución degradada).
  - **Firma macOS / Windows** complicada con dylibs/dlls nativos no
    firmados.
  - **Coste de adopción alto:** habría que envolver `ort::Session` en un
    singleton (¡romperíamos "no estado global" del backend!), gestionar
    el ciclo de vida del modelo, manejar errores de inicialización ONNX,
    y añadir descargas firmadas con checksum.
  - **Licencia de modelos:** `rmbg` usa BRIA v1.4 con licencia CC
    **non-commercial** (incompatible con un editor comercial). `u2net.onnx`
    es Apache 2.0 (OK) pero hay que bundlear o descargar.
  - **Overkill para el caso de uso documentado del criterio** (fondo
    blanco uniforme + objeto rojo). Una bazuca para matar una mosca.

### 1.3 Recomendación final

**Opción A — Algoritmo manual.** Justificación condensada:

1. **Cumple el criterio del acceptance literal** (fondo blanco + objeto
   rojo central) con tests deterministas y rápidos.
2. **Cero dependencias nuevas y cero impacto en el bundle**, alineado con
   el objetivo "Editor de imágenes sencillo de escritorio".
3. **Determinista y testeable** sin runtime de ML, sin descargas, sin
   binarios nativos.
4. **El research del leader (en la pregunta) ya anticipa esta conclusión**
   y la `feature_list.json` lo lista como primera alternativa.
5. Las limitaciones (fondos complejos, halos AA, objetos color-fondo) son
   conocidas y documentables; el usuario puede usar herramientas externas
   para casos complejos.
6. Si en una iteración futura el proyecto sube de "sencillo" a "completo",
   se puede añadir como segundo backend (selector "Auto vs ML" en la UI)
   sin romper la arquitectura, porque el algoritmo manual queda
   encapsulado en `core::pixels::remove_background_bytes`.

---

## 2. Algoritmo manual — diseño y parámetros

### 2.1 Pipeline paso a paso

1. **Decodificar** los bytes de entrada a `DynamicImage` con
   `decode_with_format` (ya existente).
2. **Convertir a RGBA8** con `image.to_rgba8()`. Es `ImageBuffer<Rgba<u8>,
   Vec<u8>>` con stride contiguo (`4 * W` bytes por fila).
3. **Muestrear color de fondo de los 4 bordes** (todos los píxeles del
   perímetro). Calcular **mediana por canal** (R, G, B) sobre la muestra.
4. **Definir tolerancia** y comparar cada píxel contra el color de fondo
   usando **distancia Chebyshev** (máximo de las diferencias por canal).
5. **Flood fill BFS desde los 4 bordes**: encolar los píxeles del
   perímetro cuya distancia al color de fondo está dentro de la
   tolerancia; expandir 4-conectividad hasta agotar la cola. Cada píxel
   visitado se marca como "fondo".
6. **Setear `alpha=0`** en los píxeles marcados; **preservar RGB** (ver
   §2.5).
7. **Reconstruir `DynamicImage::ImageRgba8`** y **re-encodear a PNG** con
   `encode_to_png` (ya existente).

### 2.2 Cálculo del color de fondo — DECISIÓN

Opciones evaluadas:

- **A — Color del píxel (0,0):** trivial pero frágil (basta que la esquina
  tenga ruido para romper).
- **B — Media simple por canal del perímetro:** robusta a ruido local,
  pero sesgada por outliers (e.g. un píxel del objeto que toque el borde
  desplaza la media).
- **C — Mediana por canal del perímetro:** robusta a outliers; el cálculo
  es O(P·log P) donde P = 2·(W+H) (perímetro), insignificante frente al
  flood fill principal.
- **D — Moda por canal (bucket de cuantización):** mejor para fondos con
  textura sutil; complica la implementación.

**Recomendación: C — mediana por canal.** Razones:

- Si parte del objeto toca el borde (caso "objeto pegado al borde" del
  test 5), los píxeles del objeto en el perímetro son outliers; la mediana
  los descarta naturalmente (suelen ser minoría).
- Implementación simple: 3 arrays (R, G, B) ordenados, tomar el elemento
  central. Para perímetros típicos (~4000-8000 píxeles) ordenar es
  microsegundos.
- Robusta a JPEG ruido (compresión introduce dispersión leve incluso en
  fondos sólidos).

### 2.3 Tolerancia — DECISIÓN

**Métrica:** distancia Chebyshev en RGB (máximo de las diferencias por
canal). Es la métrica más conservadora y la más fácil de entender para el
usuario.

**Default recomendado: `TOLERANCE = 32`** sobre 0-255 por canal.

Justificación:

- `32` cubre con margen el ruido de JPG calidad 80-90 (típicamente < 8
  por canal en zonas uniformes) y antialiasing leve.
- `64` empieza a engullir tonos claros del objeto en fondos blancos.
- `16` deja un "halo" visible alrededor del objeto en imágenes JPG.
- `32` es el valor por defecto adoptado por varias herramientas (Magic Wand
  de GIMP, `floodfill` de Pillow con `thresh=32`).

Equivalencia mental: con `TOLERANCE = 32`, dos colores se consideran
fondo si ningún canal R/G/B difiere en más de `32/255 ≈ 12.5%`.

**Constante en código:**

```rust
// Distancia Chebyshev en RGB. Calibrado para fondos uniformes con ruido JPG
// (compresión calidad 80-90); valores más altos engullen bordes del objeto.
const BG_TOLERANCE: u8 = 32;
```

### 2.4 Flood fill BFS — DECISIÓN

- **Conectividad: 4-vecinos** (arriba, abajo, izquierda, derecha). 8-vecinos
  introduce sangrado diagonal innecesario en bordes anti-aliased.
- **Estructura: BFS con `VecDeque<(u32, u32)>`** + buffer de visitados
  `Vec<bool>` de tamaño W·H (1 byte por píxel, ~16 MB para 16 Mpx, ok).
- **Seeds:** todos los píxeles del perímetro cuya distancia al color de
  fondo esté dentro de la tolerancia. Esto preserva objetos completamente
  rodeados que coincidan accidentalmente con el color de fondo (no se
  alcanzan desde los bordes).
- **DFS recursivo descartado:** stack overflow en imágenes grandes (16 Mpx
  → potencial recursión de 16M de profundidad).

**Pseudocódigo del flood fill BFS:**

```
queue = VecDeque::new()
visited = vec![false; w * h]

// Sembrar bordes
for (x, y) en perímetro:
    if dist(pixel(x,y), bg_color) <= TOLERANCE:
        queue.push_back((x, y))
        visited[y * w + x] = true

// Expandir
while let Some((x, y)) = queue.pop_front():
    set_alpha_zero(x, y)
    for (nx, ny) en vecinos_4(x, y):
        if !visited[ny * w + nx] && dist(pixel(nx, ny), bg_color) <= TOLERANCE:
            visited[ny * w + nx] = true
            queue.push_back((nx, ny))
```

### 2.5 RGB tras alpha=0 — DECISIÓN

Discusión: tras marcar un píxel como fondo, ¿qué hacer con RGB?

- **Preservar RGB original:** garantiza que cualquier compositor que
  ignore el canal alfa (o haga premultiplicado mal hecho) verá el píxel
  como antes. Patrón estándar en formatos PNG no premultiplicados.
- **Setear RGB=0** (negro transparente): minimiza tamaño PNG (palettización
  más eficiente) pero introduce un cambio innecesario en los datos. Si la
  imagen se compone con alpha=0.5 por error, se ve negro en vez del color
  original.

**Recomendación: preservar RGB.** PNG no premultiplica el alpha por
defecto en `image-png`, así que el `alpha=0` ya hace que el píxel sea
invisible en cualquier compositor correcto. Preservar RGB es defensivo y
no tiene downsides medibles.

### 2.6 Complejidad y performance

- **Mediana del fondo:** O(P · log P), P = 2·(W+H). Microsegundos.
- **Flood fill BFS:** O(W·H) en visitas, con factor constante de ~3
  comparaciones de canal y 4 vecinos por píxel.
- **Memoria pico:** ~W·H · 5 bytes (RGBA8 ~4 bytes + bitmap visitados ~1
  byte). Para 16 Mpx ≈ 80 MB. Aceptable; el límite implícito de 50 MiB de
  bytes PNG ya se traduce a imágenes ~20-30 Mpx en la práctica.
- **Estimación temporal:** 100-500 ms para 16 Mpx en Rust nativo
  secuencial. Bien por debajo del presupuesto > 5 s del proyecto.

### 2.7 Paralelización con rayon (nota, no obligatorio)

- **El flood fill BFS es secuencial por naturaleza:** la dependencia de
  datos (qué visitar siguiente depende de qué se acaba de visitar)
  dificulta paralelizar. Hay variantes paralelas (scanline + frontera
  paralela) pero son complejas y rara vez compensan para imágenes < 50
  Mpx.
- **El cómputo de la mediana del perímetro y el set de alpha=0 en RGBA**
  son trivialmente paralelos. Si en una optimización futura vemos jank,
  empezar por ahí.
- **Recomendación: empezar secuencial.** Si los benchmarks muestran > 2 s
  para 16 Mpx, considerar paralelizar el barrido inicial de "seeds" y la
  escritura del alpha con rayon. **No bloqueante para esta feature.**

---

## 3. Signatura del comando

### 3.1 Opciones del signature

- **Opción A — `remove_background(data: Vec<u8>) -> Result<TransparentImage,
  AppError>`** con tolerancia hardcodeada vía `BG_TOLERANCE`. **Cumple el
  criterio literal** (no menciona parámetros adicionales). Más simple.
- **Opción B — `remove_background(data: Vec<u8>, tolerance: Option<u8>) ->
  Result<TransparentImage, AppError>`** con default si `None`. Más
  flexible pero introduce superficie de API sin acceptance que lo pida.

**Recomendación: A.** Una iteración futura puede añadir `tolerance`
opcional cuando el criterio lo justifique (por ejemplo, una feature
"ajuste fino de máscara").

### 3.2 Struct de respuesta

Patrón homogéneo con `LoadedImage`, `ResizedImage`, `CroppedImage`:

```rust
//! src-tauri/src/commands/remove_bg.rs

#[derive(Debug, serde::Serialize)]
pub struct TransparentImage {
    pub width: u32,
    pub height: u32,
    /// Siempre "png" porque el formato de salida tiene canal alpha.
    /// Mantiene el contrato uniforme con `load_image`, `resize_image`,
    /// `crop_image`.
    pub format: String,
    pub data: Vec<u8>,
}
```

### 3.3 Sync vs async — DECISIÓN CRÍTICA

`remove_background` es **CPU-bound** y puede tardar varios segundos en
imágenes grandes. En Tauri 2.x:

- **`#[tauri::command] fn (...)` (sync):** el comando ejecuta en el thread
  del runtime async; mientras corre, **bloquea el event loop de Tauri**.
  En la práctica esto congela la UI (incluido el spinner que quisiéramos
  animar) hasta que termine la operación. Anti-patrón para esta feature.
- **`#[tauri::command] async fn (...)`:** Tauri ejecuta la `Future` en su
  pool async (`tauri::async_runtime`). Si la `Future` solo hace CPU-bound
  sin `await`, **sigue bloqueando** el thread del pool async (limitado).
- **`#[tauri::command] async fn` + `tauri::async_runtime::spawn_blocking`
  (o `tokio::task::spawn_blocking`):** delega el trabajo CPU-bound a un
  pool dedicado a operaciones blocking. El runtime async queda libre,
  otros comandos pueden seguir invocándose, el spinner del frontend se
  anima sin jank. **Patrón canónico documentado en
  `docs.rs/tauri/.../spawn_blocking` y en Tauri Discussion #10329.**

**Recomendación: async + `tauri::async_runtime::spawn_blocking`.**

```rust
#[tauri::command]
pub async fn remove_background(data: Vec<u8>) -> Result<TransparentImage, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = core::pixels::remove_background_bytes(&data)?;
        Ok::<_, AppError>(TransparentImage {
            width: out.width,
            height: out.height,
            format: "png".to_string(),
            data: out.data,
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("spawn_blocking falló: {e}")))?
}
```

> Nota: `tauri::async_runtime::spawn_blocking` es un wrapper sobre
> `tokio::task::spawn_blocking` que respeta el async runtime configurado
> por Tauri. Usar el de Tauri para no tener que añadir `tokio` como
> dependencia directa (`tauri` ya lo trae).

> Detalle de captura: `data: Vec<u8>` se mueve dentro del closure (no se
> clona). El cierre es `move` para tomar ownership.

> El doble `?` final encadena (a) el error de `JoinError` (panic de la
> tarea) y (b) el `AppError` del cuerpo.

---

## 4. Errores — Sin variante nueva

Casos a mapear:

| Caso                                  | AppError                                          |
|---------------------------------------|---------------------------------------------------|
| Bytes no decodificables               | `UnsupportedFormat` (vía `decode_with_format`)    |
| Imagen 0x0 tras decode                | `UnsupportedFormat("imagen vacía")` (ya en `decode_with_format`) |
| Encode PNG falla                      | `Internal` (vía `encode_to_png`)                  |
| Panic en `spawn_blocking`             | `Internal("spawn_blocking falló: ...")`           |

**No se necesita ninguna variante nueva en `AppError`**, alineado con el
prompt del leader.

> Nota: el límite implícito de 50 MiB de `image_load` se aplica al *cargar*
> desde disco; tras el load, los bytes ya están en memoria y `remove_background`
> opera sobre ellos sin re-validar tamaño. Si en el futuro queremos un guard
> aquí, podemos rechazar con `ImageTooLarge` cuando `data.len() > MAX_IMAGE_BYTES`,
> pero no es bloqueante.

---

## 5. Patrón tablero de ajedrez para evidenciar transparencia

### 5.1 Aproximaciones evaluadas

- **A — Pintar el ajedrez en el canvas ANTES de pintar la imagen:**
  `clearRect` → `drawImage(checkerboardPattern)` → `drawImage(image)`.
  Ventaja: el patrón forma parte del bitmap del canvas. Desventaja crítica:
  **contamina el buffer del canvas**, lo que rompería exportaciones que
  partan de `canvas.toBlob()` (anti-patrón explícito para feature 9).
- **B — Aplicar el patrón vía CSS `background-image` en
  `.app-canvas-area`, dejar el canvas con transparencia real:** el canvas
  queda transparente donde haya `alpha=0` y se ve el patrón CSS del
  contenedor. Limpio, no afecta a la exportación.

**Recomendación: B — CSS en `.app-canvas-area`.**

### 5.2 Aplicar siempre o condicionalmente — DECISIÓN

- **Aplicar siempre:** el ajedrez está siempre en el contenedor; si la
  imagen es opaca, queda tapado; si hay transparencia, se ve a través.
  Autoadaptativo, simple, idempotente.
- **Aplicar solo tras `remove_background`:** lógica de estado innecesaria.

**Recomendación: aplicar siempre** sobre `.app-canvas-area`. Mientras
no haya imagen, también se ve el patrón (ligera mejora cosmética sobre el
fondo gris actual `#2b2b2b`).

> Sub-decisión: el fondo gris oscuro actual (`#2b2b2b`) se mantiene como
> color base del patrón para mantener consistencia visual; el ajedrez usa
> dos tonos cercanos (e.g. `#2b2b2b` y `#3a3a3a`) para que el cambio no
> sea agresivo. Si el smoke test sugiere que el patrón es invisible sobre
> imágenes oscuras, subir el contraste a algo tipo `#3a3a3a` / `#555`.

### 5.3 Implementación CSS — DECISIÓN

Tres técnicas posibles:

- **A — 4 `linear-gradient` superpuestas (clásica de CSS-Tricks):**

  ```css
  .app-canvas-area {
    background-color: #2b2b2b;
    background-image:
      linear-gradient(45deg, #3a3a3a 25%, transparent 25%),
      linear-gradient(-45deg, #3a3a3a 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #3a3a3a 75%),
      linear-gradient(-45deg, transparent 75%, #3a3a3a 75%);
    background-size: 20px 20px;
    background-position: 0 0, 0 10px, 10px -10px, -10px 0;
  }
  ```

  Pros: zero data URI, fácil de tunear, vector puro.
  Contras: 4 gradientes superpuestos, performance leve en repintado pero
  irrelevante para nuestro tamaño.

- **B — `repeating-conic-gradient`:** más compacto, requiere 1 línea.

  ```css
  .app-canvas-area {
    background:
      repeating-conic-gradient(#2b2b2b 0% 25%, #3a3a3a 0% 50%)
      50% / 20px 20px;
  }
  ```

  Pros: 1 línea, semánticamente más cercano al patrón.
  Contras: soporte de `repeating-conic-gradient` ya es Baseline Widely
  Available (Safari 13.1+, Chrome 99+, Firefox 83+) y nuestros targets
  WKWebView/WebKitGTK/WebView2 lo cubren.

- **C — SVG inline en `background-image: url("data:image/svg+xml;...")`:**
  más verboso, pero perfectamente válido. Innecesariamente complicado
  cuando A/B ya funcionan.

**Recomendación: B — `repeating-conic-gradient`.** Una sola línea,
expresivo, y sus mínimos de soporte cumplen los targets de Tauri 2.

> Fallback defensivo: si necesitamos compatibilidad con WebKitGTK muy
> antiguo (no aplica hoy), cambiar a A. Documentar en el CSS.

---

## 6. UX del spinner

### 6.1 Estructura del componente

Patrón homogéneo con los componentes existentes (`resize-dialog.ts`,
`crop-mode.ts`):

- **Nuevo archivo `src/components/spinner.ts`** con:
  ```ts
  export interface SpinnerOptions {
    label?: string; // default: "Procesando…"
  }

  /** Inserta un overlay con spinner en el target y devuelve un disposer. */
  export function showSpinner(
    target: HTMLElement,
    options?: SpinnerOptions,
  ): () => void;
  ```

  El disposer remueve el overlay del DOM e ignora invocaciones múltiples
  (idempotente).

### 6.2 Estilos en `src/styles.css`

```css
.app-spinner-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  z-index: 10;
  pointer-events: all; /* bloquea clicks accidentales en el canvas */
}

.app-spinner {
  width: 48px;
  height: 48px;
  border: 4px solid rgba(255, 255, 255, 0.25);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: app-spinner-spin 0.9s linear infinite;
}

.app-spinner-label {
  margin-left: 12px;
  color: #ffffff;
  font: inherit;
}

@keyframes app-spinner-spin {
  to { transform: rotate(360deg); }
}
```

Detalle clave: `.app-canvas-area` debe ser `position: relative` para que
el overlay `position: absolute; inset: 0` se ajuste al área del canvas. La
regla actual no lo es; **hay que añadirla**.

### 6.3 Bloqueo de la toolbar mientras opera

Para evitar concurrencia accidental (e.g. el usuario hace doble-click en
"Quitar fondo" y dispara dos operaciones, o pulsa "Recortar" durante un
remove_background):

- **Opción A — Deshabilitar todos los botones de la toolbar mientras
  opera:** sencillo, claro.
- **Opción B — Solo deshabilitar `btn-remove-bg`:** permite al usuario
  cancelar (¡pero no tenemos UI de cancel!).

**Recomendación: A.** Iterar sobre `.toolbar-btn` y aplicar
`button.disabled = true`; restaurar tras `finally`. El spinner overlay,
además, captura clicks (`pointer-events: all`).

### 6.4 Handler de `btn-remove-bg` en `main.ts`

```ts
function attachRemoveBgHandler(canvas: HTMLCanvasElement, canvasArea: HTMLElement): void {
  const button = document.getElementById("btn-remove-bg");
  if (!button) return;

  button.addEventListener("click", async () => {
    if (!lastLoaded) return;

    const dispose = showSpinner(canvasArea, { label: "Quitando fondo…" });
    const toolbarButtons = document.querySelectorAll<HTMLButtonElement>(".toolbar-btn");
    toolbarButtons.forEach((b) => (b.disabled = true));

    try {
      const out = await removeBackground(lastLoaded.data);
      lastLoaded = {
        width: out.width,
        height: out.height,
        format: "png",
        data: out.data,
      };
      lastImageData = await decodePngToImageData(out.data);
      lastRenderedRect = renderPreview(canvas, lastImageData);
    } catch (e) {
      console.error("Error quitando fondo:", e);
    } finally {
      dispose();
      toolbarButtons.forEach((b) => (b.disabled = false));
    }
  });
}
```

---

## 7. Tests Rust

### 7.1 Patrón fixture

Reusar el patrón de `core::pixels::tests`. Crear un helper
`png_bytes_with_object(w, h, bg_rgba, object_rect, object_rgba)`:

```rust
fn png_bytes_with_object(
    w: u32, h: u32,
    bg: [u8; 4],
    obj_x: u32, obj_y: u32, obj_w: u32, obj_h: u32,
    obj: [u8; 4],
) -> Vec<u8> {
    let img = ImageBuffer::from_fn(w, h, |x, y| {
        if x >= obj_x && x < obj_x + obj_w && y >= obj_y && y < obj_y + obj_h {
            Rgba(obj)
        } else {
            Rgba(bg)
        }
    });
    let mut bytes = Vec::new();
    DynamicImage::ImageRgba8(img)
        .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
        .expect("encode PNG fixture");
    bytes
}
```

### 7.2 Casos a cubrir (`src-tauri/tests/remove_bg_test.rs`)

1. **`test_remove_bg_fondo_blanco_objeto_rojo`** — 50x50, fondo blanco
   `[255,255,255,255]`, objeto rojo `[255,0,0,255]` 10x10 centrado en
   (20,20). Verificar: `pixel(0,0).a == 0`, `pixel(49,49).a == 0`,
   `pixel(25,25).a == 255 && pixel(25,25) ≈ [255,0,0,255]`. **Caso del
   criterio literal del acceptance.**
2. **`test_remove_bg_fondo_negro_objeto_blanco`** — simétrico al anterior.
3. **`test_remove_bg_fondo_rojo_objeto_azul`** — fondo `[200,30,30,255]`,
   objeto `[30,30,200,255]`. Verifica que no asumimos blanco/negro como
   fondo.
4. **`test_remove_bg_imagen_uniforme`** — 30x30 todo blanco. Resultado:
   todos los píxeles con `alpha=0` (todo es fondo, el flood fill alcanza
   todo desde el perímetro).
5. **`test_remove_bg_objeto_pegado_al_borde`** — 50x50, fondo blanco,
   objeto rojo 20x20 anclado en (0,0) (toca esquina superior izquierda).
   El flood fill no debe penetrar en el objeto: `pixel(10,10).a == 255`,
   `pixel(49,49).a == 0`.
6. **`test_remove_bg_bytes_no_decodificables`** — `vec![0u8; 8]` →
   `Err(AppError::UnsupportedFormat(_))`.
7. **`test_remove_bg_output_es_png`** — cargar fixture JPG (sin alpha;
   fondo blanco + objeto rojo) → aplicar `remove_background` → verificar
   los primeros 8 bytes del resultado contra la firma PNG `[0x89, 0x50,
   0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]`. Asegura que sin importar el
   formato de entrada, el output es PNG.
8. **`test_remove_bg_tolerancia_calibrada`** — generar fondo `[200, 200,
   200, 255]` y un píxel "casi-fondo" `[200+TOL-1, 200, 200, 255]` (debe
   marcarse como fondo) y otro `[200+TOL+5, 200, 200, 255]` (debe
   preservarse). Verifica el umbral elegido (32).
9. **`test_remove_bg_preserva_rgb_de_pixeles_transparentes`** —
   verificar que los píxeles con alpha=0 mantienen el RGB original (decisión
   §2.5). Cargar imagen con fondo `[100, 150, 200, 255]` → tras
   `remove_background`, los píxeles del borde tienen
   `Rgba([100,150,200,0])`.
10. **`test_remove_bg_objeto_completamente_rodeado_color_fondo_no_se_borra`**
    — objeto rojo 5x5 en el centro de una imagen 30x30 con fondo blanco. El
    flood fill no debe alcanzar un hipotético "agujero" de color blanco
    dentro del objeto. Caso opcional, asegurador.

Además, **tests unitarios** en `core::pixels::tests` para
`remove_background_bytes` con un caso happy path mínimo, siguiendo el
patrón de `resize_bytes_*` y `crop_bytes_*`.

### 7.3 Estructura interna del módulo `core/pixels.rs`

Añadir al final del archivo:

```rust
#[derive(Debug)]
pub struct TransparentBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn remove_background_bytes(bytes: &[u8]) -> Result<TransparentBytes, AppError> {
    let decoded = decode_with_format(bytes)?;
    let mut rgba = decoded.image.to_rgba8();
    let w = rgba.width();
    let h = rgba.height();

    let bg_color = sample_background_median(&rgba);
    flood_fill_from_borders(&mut rgba, bg_color, BG_TOLERANCE);

    let data = encode_to_png(&DynamicImage::ImageRgba8(rgba))?;
    Ok(TransparentBytes { width: w, height: h, data })
}

// fn sample_background_median(img: &RgbaImage) -> [u8; 3] { ... }
// fn flood_fill_from_borders(img: &mut RgbaImage, bg: [u8; 3], tolerance: u8) { ... }
```

`flood_fill_from_borders` modifica el buffer en sitio (in-place):
recolecta seeds del perímetro, hace BFS marcando un buffer `visited`,
y al final setea `alpha=0` (preservando RGB) en todos los visitados.

> **Implementación de la BFS:** mover el `set_alpha=0` al pop del queue
> (no al push) garantiza idempotencia y simplifica el razonamiento.

---

## 8. Tests frontend

### 8.1 `src/__tests__/spinner.test.ts` (nuevo)

1. **`showSpinner_inserta_overlay_en_target`** — crear `<div>`, llamar
   `showSpinner(div)`, verificar `div.querySelector(".app-spinner-overlay")
   !== null` y `div.querySelector(".app-spinner") !== null`.
2. **`showSpinner_aplica_label_personalizado`** — `showSpinner(div, {
   label: "Quitando fondo…" })` → `div.textContent.includes("Quitando
   fondo…")`.
3. **`showSpinner_default_label`** — sin opciones → label "Procesando…".
4. **`dispose_remueve_overlay`** — llamar `dispose()` → `div.querySelector(
   ".app-spinner-overlay") === null`.
5. **`dispose_es_idempotente`** — invocar `dispose()` dos veces no lanza.

### 8.2 `src/__tests__/remove-bg-wiring.test.ts` (opcional, nuevo)

Mock de `removeBackground` que resuelve tras 10ms; verificar que el
spinner aparece y desaparece, y que los `.toolbar-btn` se deshabilitan
mientras opera y se restauran después.

```ts
vi.mock("../lib/api", () => ({
  removeBackground: vi.fn().mockImplementation(() =>
    new Promise((r) => setTimeout(() => r({
      width: 10, height: 10, format: "png", data: new Uint8Array(...)
    }), 10))
  ),
}));
```

Coste de mocking de `decodePngToImageData` y `renderPreview` es alto
(requieren OffscreenCanvas / canvas real). **Decisión: omitir este test
si requiere refactor profundo.** Los tests del spinner (8.1) cubren el
componente. La integración se valida en el smoke test manual.

### 8.3 No hay tests del módulo `core/` del backend desde frontend

El algoritmo Rust no es testeable desde el frontend (correcto). Los tests
del frontend solo verifican wiring/spinner.

---

## 9. Smoke test manual

Documentar en `progress/impl_remove_background.md`:

```markdown
## Smoke test manual — feature remove_background

1. `npm run tauri:dev`.
2. Click "Abrir", seleccionar una imagen PNG/JPG con fondo razonablemente
   uniforme (e.g. logo sobre fondo blanco, screenshot con cabecera de
   color sólido). Tamaño ≤ 50 MB.
3. **Resultado esperado:** la imagen aparece centrada en el canvas. Si la
   imagen es opaca, el fondo del canvas-area no muestra el patrón de
   ajedrez (queda tapado).
4. Click "Quitar fondo".
5. **Resultado esperado:** aparece un overlay con spinner girando y el
   texto "Quitando fondo…". Todos los botones de la toolbar quedan
   deshabilitados (apariencia atenuada, no clickeables).
6. Esperar a que termine (puede tardar varios segundos en imágenes
   grandes).
7. **Resultado esperado:** el spinner desaparece, los botones se
   re-habilitan, y la imagen se ha actualizado. Donde había fondo, ahora
   se ve el patrón de ajedrez del contenedor (cuadros gris claro/gris
   oscuro). El objeto principal sigue visible con sus colores originales.
8. (Edge case) Probar con una imagen completamente uniforme (todo blanco).
9. **Resultado esperado:** tras `remove_background`, todo el canvas queda
   transparente y solo se ve el patrón de ajedrez.
10. (Edge case) Sin imagen cargada, click "Quitar fondo".
11. **Resultado esperado:** no pasa nada (silent no-op).
```

---

## 10. Dependencias nuevas

**Ninguna.** Recapitulación:

| Necesidad                              | Cómo se cubre                                  |
|----------------------------------------|------------------------------------------------|
| Decode + encode imagen                 | `image=0.25.6` ya en `Cargo.toml`.             |
| Flood fill BFS                         | `std::collections::VecDeque` stdlib.           |
| Concurrencia async + CPU-bound         | `tauri::async_runtime::spawn_blocking` (parte de `tauri`). |
| Spinner CSS                            | CSS + keyframes nativos.                       |
| Tablero ajedrez                        | `repeating-conic-gradient` nativo CSS.         |
| Tests Rust                             | `tempfile` no aplica (no toca disco); fixtures in-memory con `ImageBuffer::from_fn`. |
| Tests frontend                         | Vitest + jsdom ya configurados.                |

> Anti-recomendación: **NO añadir** `rembg-rs`, `rmbg`, `outline-core`, `ort`
> ni `onnxruntime`. Coste de bundle (200+ MB), complejidad de empaquetado
> (binarios nativos firmados), y over-engineering para el criterio del
> acceptance.

---

## 11. Anti-patrones identificados

- ❌ **Usar un crate ML (`rembg-rs`/`rmbg`/`outline-core`)** para esta
  feature. Coste binario (~200 MB), modelo descargable runtime, ONNX
  runtime nativo. Justificado en §1.2.
- ❌ **Pintar el patrón de ajedrez dibujándolo en el canvas** (`drawImage`
  con un pattern). Contamina el buffer y rompe la exportación de
  feature 9.
- ❌ **Ejecutar el flood fill en el frontend con `getImageData`/`putImageData`.**
  JS es ~10-50x más lento que Rust para este barrido; además el spinner
  no se animaría porque el thread principal estaría bloqueado.
- ❌ **`#[tauri::command] fn remove_background(...)` síncrono.** Bloquea el
  event loop de Tauri; el spinner ni siquiera se anima en algunos
  WebViews.
- ❌ **`#[tauri::command] async fn remove_background(...)` sin
  `spawn_blocking`.** Bloquea el pool async limitado.
- ❌ **Hardcodear tolerancia sin documentarla.** Constante con comentario
  explicando la unidad y la calibración (§2.3).
- ❌ **Mediana mal hecha:** ordenar el array completo cuando se podría
  usar `quickselect`. Para perímetros ~4-8 KB ordenar es trivial; no
  optimizar prematuramente.
- ❌ **DFS recursivo:** stack overflow en imágenes grandes. Usar BFS con
  `VecDeque`.
- ❌ **Setear RGB=0 al marcar como fondo.** Pierde información; preservar
  RGB (§2.5).
- ❌ **Color de fondo = `pixel(0,0)`.** Frágil al ruido del borde.
- ❌ **Flood fill desde el centro hacia los bordes.** No preserva objetos
  rodeados que coincidan accidentalmente con el color de fondo.
- ❌ **Re-renderizar el ajedrez cada `requestAnimationFrame`.** No
  necesario; CSS estático sobre el contenedor.
- ❌ **Olvidar `position: relative` en `.app-canvas-area`.** El overlay
  spinner con `position: absolute; inset: 0` no se ajustaría al área del
  canvas.
- ❌ **Aceptar bytes de cualquier tamaño sin validar.** El límite implícito
  de 50 MiB ya lo aplica `load_image`; pero si el comando se invoca con
  datos opacos (e.g. tras feature 8 o un undo), no hay revalidación.
  Mitigación opcional: revalidar `data.len() <= MAX_IMAGE_BYTES`. **No
  bloqueante hoy** pero anotar.

---

## 12. Riesgos abiertos para features futuras

1. **`export_image` (feature 9) debe respetar el canal alpha.** Si feature
   9 exporta a JPG, JPG no soporta alpha → habrá que (a) preguntar al
   usuario si quiere fondo opaco (con color de fondo elegido), (b)
   forzar PNG, o (c) componer sobre un color por defecto (blanco).
   Documentar en research/impl de feature 9.
2. **`undo_redo` (feature 10) debe poder revertir esta operación.** El
   stack guarda snapshots de imagen completos (Uint8Array de bytes PNG);
   tras `remove_background`, el snapshot anterior tiene los bytes
   originales sin alpha → revertir es trivial. **Sin trabajo adicional**
   en feature 10 a causa de esta feature.
3. **Calidad subóptima en fondos complejos.** Si en QA descubrimos que
   los usuarios lo intentan sobre fotos con cielo o gradientes y se
   frustran, considerar añadir un mensaje informativo "esta herramienta
   funciona mejor con fondos uniformes" o un segundo backend ML opcional
   en una iteración futura.
4. **Halo / fringe en bordes anti-aliased:** los píxeles intermedios
   pueden quedar opacos con tinte del fondo. Mitigación futura: aplicar
   un paso de despill / decontamination tras el flood fill (multiplicar
   RGB por una matriz que reste el color de fondo de los píxeles cercanos
   al threshold). Complejo; out-of-scope.
5. **Tolerancia fija (32):** si en una iteración futura los usuarios
   necesitan ajustar (e.g. fondos JPG muy ruidosos), se puede exponer
   como parámetro (Opción B del §3.1). El research recomienda postergar.
6. **Performance en > 16 Mpx:** si imágenes 30+ Mpx hacen que el flood
   fill tarde > 2 s, considerar paralelizar el barrido de seeds y el set
   final de alpha con rayon. Estructura ya prevista (§2.7).
7. **Patrón ajedrez en displays HiDPI:** `repeating-conic-gradient` con
   tile de 20 px puede verse pequeño en retina. Si es un problema visual
   en smoke, subir a 24-32 px. No bloqueante.
8. **Compatibilidad de `repeating-conic-gradient` con WebKitGTK muy
   antiguo:** Tauri 2 requiere WebKitGTK 2.36+, que soporta. No es
   riesgo realista.
9. **Concurrencia accidental:** si el usuario consigue disparar varios
   `remove_background` simultáneos antes de que la UI deshabilite los
   botones, varios `spawn_blocking` correrían en paralelo y consumirían
   memoria. Mitigación: el overlay con `pointer-events: all` + el
   `button.disabled = true` cubren el caso común. No bloqueante.
10. **Crear `core::pixels::remove_background_bytes` no rompe la estructura
    actual,** pero el archivo `pixels.rs` empieza a crecer. Si pasa de
    ~500 líneas, considerar dividir en `core/pixels/{decode,resize,crop,
    remove_bg}.rs` o similar. **Out-of-scope hoy.**

---

## Plan de adopción mínimo (para el implementer)

1. **Modificar `src-tauri/src/core/pixels.rs`**:
   - Añadir constante `BG_TOLERANCE: u8 = 32` (con comentario justificando
     el valor; §2.3).
   - Añadir struct `TransparentBytes { width, height, data }`.
   - Añadir helpers privados `sample_background_median(&RgbaImage) ->
     [u8; 3]` y `flood_fill_from_borders(&mut RgbaImage, [u8; 3], u8)`
     (BFS con `VecDeque`).
   - Añadir función pública `remove_background_bytes(bytes: &[u8]) ->
     Result<TransparentBytes, AppError>`.
   - Añadir tests unitarios mínimos del happy path.

2. **Crear `src-tauri/src/commands/remove_bg.rs`** con:
   - Struct `TransparentImage { width, height, format: String, data: Vec<u8> }`
     con `derive(serde::Serialize)`.
   - `#[tauri::command] pub async fn remove_background(data: Vec<u8>)
     -> Result<TransparentImage, AppError>` que delega en
     `tauri::async_runtime::spawn_blocking` + `remove_background_bytes`.

3. **Modificar `src-tauri/src/commands/mod.rs`**: añadir `pub mod
   remove_bg;`.

4. **Modificar `src-tauri/src/lib.rs`**:
   - Añadir `pub use commands::remove_bg::{remove_background,
     TransparentImage};`.
   - Añadir `remove_background` al `generate_handler!`.

5. **Crear `src-tauri/tests/remove_bg_test.rs`** con los 10 tests del §7.

6. **Modificar `src/lib/types.ts`**: añadir interface `TransparentImage`.

   ```ts
   export interface TransparentImage {
     width: number;
     height: number;
     format: "png";
     data: Uint8Array;
   }
   ```

7. **Modificar `src/lib/api.ts`**: añadir `removeBackground(data:
   Uint8Array): Promise<TransparentImage>`.

8. **Crear `src/components/spinner.ts`** con `showSpinner(target,
   options?) -> () => void` (componente DOM que añade un overlay y
   devuelve disposer).

9. **Modificar `src/main.ts`**:
   - Importar `showSpinner` y `removeBackground`.
   - Llamar `attachRemoveBgHandler(canvas, canvasArea)` en el bootstrap.
   - Implementar `attachRemoveBgHandler` siguiendo el snippet de §6.4.

10. **Modificar `src/styles.css`**:
    - Asegurar `position: relative` en `.app-canvas-area`.
    - Cambiar `background: #2b2b2b` por
      `background: repeating-conic-gradient(#2b2b2b 0% 25%, #3a3a3a 0% 50%)
      50% / 20px 20px;` (§5.3).
    - Añadir reglas para `.app-spinner-overlay`, `.app-spinner`,
      `.app-spinner-label` y `@keyframes app-spinner-spin` (§6.2).

11. **Crear `src/__tests__/spinner.test.ts`** con los 5 tests del §8.1.

12. **Documentar smoke manual** en `progress/impl_remove_background.md`
    siguiendo §9.

13. Ejecutar `./init.sh` y verificar verde.

---

## Fuentes consultadas

### Crates de background removal ML (descartados)

- https://crates.io/crates/rembg-rs (v0.1.4, 2025-12-28, MIT)
- https://docs.rs/crate/rembg-rs/latest (modelos U²-Net 176 MB, silueta 43 MB)
- https://github.com/WarRaft/rembg-rs (`ort ^2.0.0-rc.10` + ndarray)
- https://lib.rs/crates/rmbg (BRIA RMBG v1.4, **CC non-commercial**, ~12 MB deps)
- https://lib.rs/crates/outline-core (`ort 2.0.0-rc.12`, 22-36 MB deps)
- https://crates.io/crates/ort (binding ONNX Runtime con build strategy `download`/`compile`/`system`)

### Tauri 2.x async / spawn_blocking

- https://docs.rs/tauri/latest/tauri/async_runtime/fn.spawn_blocking.html
  (`spawn_blocking<F, R>(F: FnOnce() -> R + Send + 'static) -> JoinHandle<R>`)
- https://github.com/tauri-apps/tauri/discussions/10329 ("Running CPU-bound
  blocking work in a command", patrón canónico con `spawn_blocking`)
- https://docs.rs/tokio/latest/tokio/task/fn.spawn_blocking.html (semántica
  upstream)
- https://v2.tauri.app/develop/calling-rust/ (async vs sync commands)

### Flood fill y tolerancia RGB

- https://scikit-image.org/docs/0.25.x/auto_examples/segmentation/plot_floodfill.html
  (semántica de `tolerance` en flood fill)
- https://rosettacode.org/wiki/Bitmap/Flood_fill (implementación BFS de
  referencia)
- https://lvngd.com/blog/flood-fill-algorithm-python/ (BFS con `deque` en
  Python; estructura equivalente a `VecDeque` en Rust)

### CSS tablero de ajedrez

- https://css-tricks.com/css-checkerboard-background-but-with-rounded-corners-and-hover-styles/
  (técnica clásica con 4 `linear-gradient`)
- https://forum.vivaldi.net/topic/29799/checkerboard-behind-transparent-image-in-url
  (patrones para indicar transparencia)
- https://developer.mozilla.org/en-US/docs/Web/CSS/repeating-conic-gradient
  (Baseline Widely Available)

### Referencias internas del repo

- `feature_list.json#7` (criterios de aceptación literal).
- `docs/architecture.md` §"Performance" (> 5 s aceptable con spinner
  informativo); §"Capas del backend Rust".
- `docs/conventions.md` §"Manejo de errores"; §"Comandos Tauri snake_case".
- `docs/verification.md` §"Patrones para tests con imágenes".
- `src-tauri/Cargo.toml:21-31` (deps actuales).
- `src-tauri/src/error.rs:5-36` (`AppError` con `UnsupportedFormat`,
  `Internal`, `InvalidDimensions` — sin variante nueva necesaria).
- `src-tauri/src/core/pixels.rs:29-68` (helpers `decode_with_format`,
  `encode_to_png` reusables).
- `src-tauri/src/lib.rs:14-25` (registro de comandos en `generate_handler!`).
- `src/main.ts:13-29` (estado `lastLoaded`/`lastImageData`/`lastRenderedRect`
  y patrón de attach handlers).
- `src/components/crop-mode.ts`, `src/components/resize-dialog.ts` (patrón
  para `spinner.ts`).
- `src/lib/api.ts`, `src/lib/types.ts` (patrón wrappers `invoke<T>`).
- `src/styles.css:48-67` (estado actual de `.app-canvas-area` y `#editor`).
- `progress/research_image_load.md`, `progress/research_resize_image.md`,
  `progress/research_crop_image.md` (estilo y profundidad esperada).
- `progress/impl_crop_image.md` (patrón smoke test).
