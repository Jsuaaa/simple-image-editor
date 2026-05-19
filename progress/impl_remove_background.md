# Informe del implementer — Feature #7 `remove_background`

## Archivos creados

- `src-tauri/src/commands/remove_bg.rs`
- `src-tauri/tests/remove_bg_test.rs`
- `src/components/spinner.ts`
- `src/__tests__/spinner.test.ts`

## Archivos modificados

- `src-tauri/src/core/pixels.rs` (constante `BG_TOLERANCE`, struct `TransparentBytes`,
  función pública `remove_background_bytes`, helpers privados
  `sample_background_median`, `median`, `flood_fill_from_borders`, `try_seed`,
  `pixel_matches_background`, struct privada `FloodCtx`, 2 tests unitarios)
- `src-tauri/src/commands/mod.rs` (registro de `pub mod remove_bg`)
- `src-tauri/src/lib.rs` (re-export `remove_background`/`TransparentImage` y
  registro en `generate_handler!`)
- `src/lib/api.ts` (función `removeBackground`)
- `src/lib/types.ts` (interface `TransparentImage`)
- `src/main.ts` (import `showSpinner`/`removeBackground`, llamada a
  `attachRemoveBgHandler` y la propia función)
- `src/styles.css` (`position: relative` y `repeating-conic-gradient` sobre
  `.app-canvas-area`; reglas `.app-spinner-overlay`, `.app-spinner`,
  `.app-spinner-label` y keyframe `app-spinner-spin`)
- `progress/current.md` (bitácora del implementer)

## Diseño

### Backend — algoritmo

`remove_background_bytes(bytes: &[u8]) -> Result<TransparentBytes, AppError>`
hace, paso a paso (siguiendo `progress/research_remove_background.md`):

1. **Decodificar** los bytes con `decode_with_format` (cualquier
   PNG/JPG/WebP soportado por el resto del pipeline) y convertir a RGBA8
   con `to_rgba8()`.
2. **Mediana RGB del perímetro:** `sample_background_median` recorre filas
   superior e inferior + columnas izquierda y derecha (sin duplicar las
   esquinas), ordena los canales R, G y B por separado y toma el valor
   central. Robusto a outliers (p. ej. píxeles del objeto tocando el borde).
3. **Tolerancia Chebyshev:** `BG_TOLERANCE = 32`. Un píxel se considera
   fondo si `max(|R-bgR|, |G-bgG|, |B-bgB|) ≤ 32`.
4. **Flood fill BFS 4-conectividad:** sembramos en la cola los píxeles
   del perímetro que matchean el fondo (marcándolos en `visited`).
   Mientras la cola no esté vacía, hacemos `pop_front`, ponemos
   `pixel[3] = 0` (preservando RGB) y enqueamos los 4 vecinos
   ortogonales que aún no estén visitados y matcheen el fondo. La
   estructura `FloodCtx` agrupa parámetros inmutables para mantener bajo
   el número de argumentos.
5. **Re-encode a PNG** con `encode_to_png`. Salida `TransparentBytes
   { width, height, data }`.

### Backend — comando

`#[tauri::command] async fn remove_background(data: Vec<u8>) ->
Result<TransparentImage, AppError>` delega el trabajo CPU-bound a
`tauri::async_runtime::spawn_blocking`. Esto libera el runtime async de
Tauri (el spinner del frontend se anima sin jank) sin obligar al frontend
a manejar nada distinto. `TransparentImage` tiene `format: String =
"png"`, manteniendo el contrato uniforme con `LoadedImage`, `ResizedImage`
y `CroppedImage`.

### Frontend

- `showSpinner(target, options?): () => void` (en `src/components/spinner.ts`)
  inserta un overlay `role="status"` con `aria-busy="true"` que contiene
  un `<div class="app-spinner">` (animado vía CSS keyframes) y un
  `<span class="app-spinner-label">` (texto configurable, default
  `Procesando…`). Devuelve un disposer idempotente.
- Handler `btn-remove-bg`: si hay imagen cargada, muestra el spinner sobre
  `.app-canvas-area`, deshabilita todos los `.toolbar-btn`, invoca
  `removeBackground(lastLoaded.data)`, actualiza `lastLoaded`,
  re-decodifica con `decodePngToImageData`, re-pinta con `renderPreview`,
  y en `finally` retira el spinner y rehabilita los botones.
- CSS: `.app-canvas-area` ahora tiene `position: relative` (para que el
  overlay con `position: absolute; inset: 0` se ajuste al área del canvas)
  y un fondo de tablero de ajedrez con `repeating-conic-gradient(#2b2b2b 0%
  25%, #3a3a3a 0% 50%) 50% / 20px 20px`. Como el canvas se renderiza con
  transparencia real, el patrón solo se ve donde el bitmap tiene
  `alpha < 1`.

## Signaturas finales

```rust
// src-tauri/src/core/pixels.rs
pub const BG_TOLERANCE: u8 = 32;

#[derive(Debug)]
pub struct TransparentBytes {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn remove_background_bytes(bytes: &[u8]) -> Result<TransparentBytes, AppError>;

// src-tauri/src/commands/remove_bg.rs
#[derive(Debug, serde::Serialize)]
pub struct TransparentImage {
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub data: Vec<u8>,
}

#[tauri::command]
pub async fn remove_background(data: Vec<u8>) -> Result<TransparentImage, AppError>;
```

```ts
// src/lib/types.ts
export interface TransparentImage {
  width: number;
  height: number;
  format: "png";
  data: Uint8Array;
}

// src/lib/api.ts
export async function removeBackground(data: Uint8Array): Promise<TransparentImage>;

// src/components/spinner.ts
export interface SpinnerOptions { label?: string; }
export function showSpinner(target: HTMLElement, options?: SpinnerOptions): () => void;
```

## Tests

### Rust — unidad (`src-tauri/src/core/pixels.rs`, módulo `tests`)

- `remove_background_bytes_happy_path` — 20x20, fondo blanco + cuadrado
  rojo 4x4 centrado. Verifica `alpha=0` en esquina y `alpha=255` + RGB
  rojo en el centro.
- `remove_background_bytes_rechaza_bytes_no_imagen` — bytes vacíos
  devuelven `UnsupportedFormat`.

### Rust — integración (`src-tauri/tests/remove_bg_test.rs`, 9 tests)

1. `test_remove_bg_fondo_blanco_objeto_rojo_centrado` — caso del acceptance literal.
2. `test_remove_bg_fondo_negro_objeto_blanco` — simétrico.
3. `test_remove_bg_fondo_rojo_objeto_azul` — fondos no blanco/negro.
4. `test_remove_bg_imagen_uniforme_todo_transparente` — imagen 100% fondo
   queda 100% transparente.
5. `test_remove_bg_objeto_pegado_al_borde_no_se_penetra` — el flood fill no
   atraviesa un objeto rojo que toca la esquina superior izquierda.
6. `test_remove_bg_rechaza_bytes_no_imagen` — `UnsupportedFormat`.
7. `test_remove_bg_output_es_png_aunque_entrada_sea_jpg` — verifica firma
   PNG `[0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A]` con entrada JPG.
8. `test_remove_bg_preserva_rgb_en_pixeles_transparentes` — píxeles
   transparentados conservan RGB original (decisión §2.5).
9. `test_remove_bg_objeto_rodeado_no_alcanzado_desde_los_bordes` —
   "agujero" interior con color de fondo no se borra porque el flood fill
   no llega 4-conectivo desde los bordes.

### Frontend — vitest (`src/__tests__/spinner.test.ts`, 7 tests)

1. `inserta un overlay con spinner en el target`.
2. `expone accesibilidad mínima con role=status y aria-busy=true`.
3. `usa el label por defecto cuando no se pasa options`.
4. `aplica el label personalizado`.
5. `el disposer devuelto remueve el overlay del DOM`.
6. `dispose es idempotente: invocarlo dos veces no lanza`.
7. `permite múltiples spinners simultáneos en distintos targets`.

## Resultados de las 6 verificaciones

1. `cargo check --manifest-path src-tauri/Cargo.toml` — OK.
2. `cargo test --manifest-path src-tauri/Cargo.toml` — OK. 9 nuevos tests
   en `remove_bg_test.rs` + 2 nuevos en `pixels::tests`. Total backend:
   13 + 6 + 12 + 12 + 2 + 7 + 6 + 9 + 10 + 10 = 87 tests, todos verdes.
3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D
   warnings` — OK (sin warnings ni errores).
4. `npm test --silent` — OK. 72 passed | 1 skipped (preexistente).
5. `npx tsc --noEmit` — sin nuevos errores; permanece deuda preexistente
   en `app_shell.acceptance.test.ts` y `resize-dialog.acceptance.test.ts`.
6. `./init.sh` — `[OK] Entorno listo. Puedes empezar a trabajar.`

## Output del último `./init.sh`

```
── 5. Tests del backend Rust ───────────────────────────
... (87 tests verdes en total) ...
[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────
Test Files  11 passed (11)
     Tests  72 passed | 1 skipped (73)
[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual — feature remove_background

1. `npm run tauri dev`.
2. Click "Abrir", cargar una imagen con fondo razonablemente uniforme
   (idealmente blanco u otro color sólido). La imagen aparece centrada en
   el canvas; si es opaca, tapa el patrón de tablero del contenedor.
3. Click "Quitar fondo". Aparece un overlay semitransparente con un
   spinner girando y la etiqueta "Quitando fondo…"; todos los botones de
   la toolbar quedan deshabilitados (atributo `disabled`).
4. Tras unos segundos, el spinner desaparece, los botones se rehabilitan
   y la imagen se ha actualizado: donde había fondo, ahora se ve el
   patrón de tablero gris claro / gris oscuro del contenedor.
5. La toolbar vuelve a estar habilitada y permite encadenar operaciones
   (recortar, redimensionar) sobre el resultado.
6. (Edge case) Sin imagen cargada, click "Quitar fondo" → no pasa nada
   (silent no-op).
7. (Edge case) Imagen uniforme (todo blanco) → tras `remove_background`,
   todo el canvas queda transparente y solo se ve el patrón de tablero.

## Estado final en `feature_list.json`

Feature #7 `remove_background` → `status: "in_progress"` (esperando review).
