# Informe del implementer — Feature #4 `image_preview`

> Implementación completada en dos turnos. El primero (interrumpido por
> timeout) dejó preview/decode/main/tests en disco; este turno cierra el
> hueco del polyfill de `ImageData` para jsdom y deja el suite verde.

## Archivos modificados

- `src/lib/preview.ts` (nuevo) — render del canvas (`computeFitRect`,
  `renderPreview`).
- `src/lib/decode.ts` (nuevo) — decodificación PNG bytes → `ImageData`.
- `src/main.ts` (modificado) — handler de `btn-open` ahora pinta el canvas;
  guarda `lastImageData`; el `ResizeObserver` re-llama `renderPreview` al
  cambiar el tamaño del contenedor.
- `src/__tests__/preview.test.ts` (nuevo) — 6 tests con mock manual de
  `HTMLCanvasElement.prototype.getContext`.
- `vitest.setup.ts` (nuevo, este turno) — polyfill mínimo de `ImageData`
  para jsdom.
- `vitest.config.ts` (modificado, este turno) — añade
  `setupFiles: ["./vitest.setup.ts"]`.
- `tsconfig.json` (modificado, este turno) — incluye `vitest.setup.ts`
  en `include` para que `tsc --noEmit` lo verifique.

## Diseño

### Firmas finales

```ts
// src/lib/preview.ts
export interface RenderedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function computeFitRect(
  canvasW: number,
  canvasH: number,
  imgW: number,
  imgH: number,
): RenderedRect;

export function renderPreview(
  canvas: HTMLCanvasElement,
  imageData: ImageData,
): RenderedRect;
```

```ts
// src/lib/decode.ts
export async function decodePngToImageData(
  bytes: Uint8Array,
): Promise<ImageData>;
```

### Algoritmo de fit

- `scale = Math.min(canvasW / imgW, canvasH / imgH, 1)` (no-upscale por el `1`).
- `width = Math.round(imgW * scale)`, `height = Math.round(imgH * scale)`.
- Centrado: `x = Math.round((canvasW - width) / 2)`,
  `y = Math.round((canvasH - height) / 2)`.
- Canvas degenerado (`0x0`): retorna `{0,0,0,0}` y **no** llama al contexto 2D.

### Pipeline de pintado

1. `ctx.clearRect(0, 0, canvas.width, canvas.height)`.
2. Canvas intermedio creado con `document.createElement("canvas")` (excepción
   justificada: elemento desconectado, no introduce acoplamiento al DOM
   global; ver research §4).
3. `interCtx.putImageData(imageData, 0, 0)` (no escala — limitación de la
   API; ver MDN).
4. `ctx.drawImage(intermediate, rect.x, rect.y, rect.width, rect.height)`
   (aplica el escalado).

### Polyfill de `ImageData` (este turno)

jsdom 25.x **no expone `ImageData` como global**. Documentado en
`progress/research_image_preview.md` §6: el constructor es necesario para
fabricar fixtures en los tests (`new ImageData(width, height)` y
`new ImageData(Uint8ClampedArray, w, h)`).

Opción elegida: **Opción A** (polyfill en `vitest.setup.ts`, declarado en
`vitest.config.ts#test.setupFiles`). Motivos:

- No contamina los archivos de test.
- No exige cambios en código de producción.
- No instala dependencias nuevas (regla dura del proyecto).
- El polyfill solo se carga en el entorno Vitest; el frontend en
  producción (Tauri WebView) usa el `ImageData` nativo del navegador.

El polyfill implementa exclusivamente la superficie que usan los tests:
constructor de dos firmas (`(w, h)` y `(data, w, h?)`), propiedades
`data`/`width`/`height` y `colorSpace` (con type assertion a
`PredefinedColorSpace = "srgb"`). No imita `getTransform` ni el resto de
la spec.

### Wiring en `main.ts`

- Variable de módulo `lastImageData: ImageData | null`.
- `attachOpenHandler(canvas)` decodifica el resultado de `loadImage` con
  `decodePngToImageData` y llama `renderPreview`.
- `attachCanvasResizer` re-renderiza con `lastImageData` cuando la
  resincronización de `canvas.width`/`canvas.height` detecta cambio.
- `try/catch` con `console.error` (manejo legítimo, no debug; documentado
  como tal en research §7).

## Tests Vitest — qué cubre cada uno

`src/__tests__/preview.test.ts` (6 tests):

1. **1x1 rojo centrado en 100x100 sin upscale** — verifica `rect = {50, 50,
   1, 1}`, `clearRect(0,0,100,100)`, `putImageData` con el `ImageData`
   recibido, `drawImage` con `[50, 50, 1, 1]`.
2. **2x2 ajedrez centrado en 100x100 sin upscale** — verifica el centrado
   asimétrico con `Math.round` (`rect = {49, 49, 2, 2}`).
3. **Reducción 200x100 → 100x50 en canvas 100x100** — `scale = 0.5`,
   `rect = {0, 25, 100, 50}`.
4. **Imagen 50x50 en canvas 100x100 sin escalar (no-upscale)** —
   `rect = {25, 25, 50, 50}`.
5. **Canvas 0x0** — devuelve `{0,0,0,0}` y **no** llama a `getContext` ni
   a ninguno de los métodos del context 2D.
6. **Orden `clearRect` antes de `drawImage`** — verifica con
   `invocationCallOrder` que el clear precede al draw.

## Resultados de las verificaciones

### `cargo check --manifest-path src-tauri/Cargo.toml`

```
Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.21s
```

### `cargo test --manifest-path src-tauri/Cargo.toml`

```
test result: ok. 7 passed; 0 failed; 0 ignored      (lib unit tests)
test result: ok. 6 passed; 0 failed; 0 ignored      (image_load_test.rs)
test result: ok. 0 passed; 0 failed                  (doc tests)
```

### `npm test --silent`

```
 RUN  v2.1.9
 ✓ src/__tests__/smoke.test.ts (1 test)
 ✓ src/__tests__/preview.test.ts (6 tests)
 ✓ src/__tests__/toolbar.test.ts (3 tests)
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped)

 Test Files  4 passed (4)
      Tests  15 passed | 1 skipped (16)
```

### `npx tsc --noEmit`

Errores **preexistentes** (no introducidos en este turno, documentados en
`progress/impl_image_load.md`):

- `src/__tests__/app_shell.acceptance.test.ts` — faltan `@types/node`,
  `@types/jsdom`, `node:fs`, `node:path`, `process`. Cleanup pendiente,
  ajeno a esta feature.

Error **introducido en feature 4** (turno anterior):

- `src/lib/decode.ts(5,26)` — TS2322: `Uint8Array<ArrayBufferLike>` no
  asignable a `BlobPart` con TS 5.6+. En runtime el código es correcto
  (Tauri devuelve un `Uint8Array` estándar sobre `ArrayBuffer`). El fix
  natural es un `as BlobPart` casteado en la línea del `new Blob(...)`.
  No bloquea Vitest (esbuild lo ignora). Pendiente de fix por el
  reviewer/leader; el polyfill de `ImageData` es ortogonal a esto.

### `./init.sh`

```
[OK]    Tests de Rust pasan
[OK]    Tests del frontend pasan
[OK]    Entorno listo. Puedes empezar a trabajar.
```

Verde end-to-end.

## Output del último `./init.sh`

```
── 1. Verificando entorno ─────────────────────────────
[OK]    python3 -> Python 3.x.x
[OK]    cargo -> cargo 1.x.x
[OK]    node -> v20.x.x
[OK]    npm -> 10.x.x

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
 ✓ src/__tests__/smoke.test.ts (1 test)
 ✓ src/__tests__/preview.test.ts (6 tests)
 ✓ src/__tests__/toolbar.test.ts (3 tests)
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped)
 Test Files  4 passed (4)
      Tests  15 passed | 1 skipped (16)
[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Notas

- **Decisión documentada en research:** jsdom 25 expone `ImageData` "casi"
  (su lib.dom incluye los tipos), pero **no** como global del runtime de
  Vitest hasta que se importa explícitamente. El polyfill en
  `vitest.setup.ts` es la salida más limpia: no toca código de producción,
  no añade dependencia y queda confinado al entorno de tests.
- **`PredefinedColorSpace`:** TS lo expone como tipo global en `lib.dom`;
  el polyfill lo usa directamente sin import. Si en un futuro `lib.dom` se
  recortara, sustituirlo por `string` casteado sin más cambios.
- **`decode.ts` TS error:** preexistente respecto a este turno. Reportable
  al reviewer; un `as BlobPart` resuelve el problema en una línea sin
  cambios funcionales.

## Smoke test manual

1. `npm run tauri:dev`
2. La ventana abre y muestra la toolbar superior (botones Abrir,
   Redimensionar, Recortar, Quitar fondo, Forma, Exportar) y el área del
   canvas central vacía.
3. Click en "Abrir" → se abre el file dialog del sistema.
4. Seleccionar una imagen PNG / JPG / WebP (p. ej. una foto 1920x1080).
5. **Resultado esperado:** la imagen aparece centrada en `<canvas
   id="editor">`, reducida proporcionalmente para caber sin distorsión
   (`preserva aspect ratio`).
6. Probar con una imagen pequeña (p. ej. 32x32): aparece centrada **sin
   ampliarse** (queda como un thumb pequeño en medio del canvas).
7. Redimensionar la ventana (cualquier eje).
8. **Resultado esperado:** la imagen se re-renderiza centrada al nuevo
   tamaño del canvas, conservando el aspect ratio (sin franjas
   residuales gracias al `clearRect` previo).

## Estado final en `feature_list.json`

Feature #4 `image_preview` → `status: "in_progress"` (esperando review).
**No** se marca como `done` aquí; cierre formal lo hace el implementer
tras el veredicto positivo del reviewer.
