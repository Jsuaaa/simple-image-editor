# Research — image_preview (feature #4)

**Pregunta del leader:** Cerrar 10 decisiones técnicas para implementar la feature `image_preview` (id=4) en TS + Vite + Vitest sobre jsdom: contrato exacto de `renderPreview`, dónde vive la conversión PNG bytes → `ImageData`, algoritmo de fit (aspect ratio + no-upscale), cómo pintar con escalado real, mock del canvas en jsdom, qué tests cubrir, wiring en `main.ts`, mock de `loadImage`, dependencias necesarias y anti-patrones.

## Contexto

- Feature relacionada: #4 `image_preview` (status `in_progress`).
- Criterios de aceptación (literales):
  1. Al pulsar "Abrir" y seleccionar una imagen, esta aparece en `<canvas id="editor">`.
  2. La imagen se escala para caber sin distorsión (preserva aspect ratio).
  3. Si es más grande que el canvas, se reduce; si es más pequeña, **no se amplía**.
  4. Módulo en `src/lib/preview.ts` con función "pure" `renderPreview(canvas, imageData)`.
  5. Test unitario de `renderPreview` con canvas off-screen e `ImageData` mockeado (1x1 rojo, 2x2 ajedrez).
- Restricciones de `docs/architecture.md`:
  - `src/lib/` son módulos puros, **sin DOM globalmente** y sin estado global; testeables en aislamiento.
  - El render de canvas vive en `lib/preview.{js,ts}`.
  - `lib/` no toca `document`/`window`; recibe el canvas como parámetro.
  - Las llamadas a comandos backend pasan **siempre** por `lib/api.{js,ts}`.
- Restricciones de `docs/conventions.md`:
  - TS con `strict: true`, sin `any` salvo `// any-ok:` justificado.
  - Comillas dobles, punto y coma siempre, 100 columnas.
  - Archivos kebab-case (`preview.ts`), funciones `camelCase` (`renderPreview`).
- Restricciones de `docs/verification.md`:
  - Tests en `src/__tests__/<modulo>.test.ts` o convivientes `src/lib/preview.test.ts`.
  - Para canvas, **usar `OffscreenCanvas` o `<canvas>` en jsdom**.
  - Para comandos Tauri: mock con `vi.mock("../lib/api", ...)` (snippet ya en `docs/verification.md`).
- Estado del repo:
  - `src/main.ts` ya tiene `attachOpenHandler()` que invoca `loadImage(path)` y termina en `console.log`. **Hay que sustituir** el `console.log` por la cadena de render.
  - `loadImage(path)` devuelve `{ width, height, format, data: Uint8Array }` con `data` = PNG canónico re-encodeado (per `progress/research_image_load.md` §5).
  - `src/lib/api.ts` y `src/lib/types.ts` existen; el primero usa `@tauri-apps/api/core`.
  - `src/main.ts` ya configura un `ResizeObserver` que reajusta `canvas.width/height` al tamaño del contenedor (líneas 52-70).
  - `vitest.config.ts`: environment `jsdom`, `globals: true`.
  - jsdom **NO** implementa: `HTMLCanvasElement.prototype.getContext` (devuelve `null`), `OffscreenCanvas`, `createImageBitmap`, `ImageData` real con `getImageData`. Pero **sí** implementa el constructor `ImageData` (al menos la firma `new ImageData(width, height)` y `new ImageData(data, w, h)`) y `HTMLCanvasElement` como nodo DOM.
  - No hay `@types/node` ni `@types/jsdom` — `tsc --noEmit` ya da errores preexistentes en `app_shell.acceptance.test.ts` (irrelevante para esta feature; Vitest lo ignora).

---

## 1. Contrato exacto de `renderPreview(canvas, imageData)`

### Firma TypeScript recomendada

```ts
// src/lib/preview.ts

export interface RenderedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function renderPreview(
  canvas: HTMLCanvasElement,
  imageData: ImageData,
): RenderedRect;
```

### Decisiones

- **Segundo parámetro = `ImageData` nativo** (no `ImageBitmap`). El criterio fija textualmente "ImageData mockeado (1x1 rojo, 2x2 ajedrez)" y el constructor `new ImageData(new Uint8ClampedArray([...]), w, h)` es la única vía de fabricarlo sin pasar por un canvas real (que en jsdom no funciona). Esto **bloquea** automáticamente la alternativa "renderPreview recibe un `ImageBitmap`".
- **Primer parámetro = `HTMLCanvasElement` solamente**, no la unión `HTMLCanvasElement | OffscreenCanvas`.
  - `OffscreenCanvas` en jsdom: no existe; intentar tiparlo obligaría a `// any-ok:` o a shimear el global. No vale el coste.
  - El canvas de producción es `<canvas id="editor">` (un `HTMLCanvasElement`).
  - Si en el futuro hace falta soportar `OffscreenCanvas` (p.ej. en un worker), se amplía la unión entonces. YAGNI.
- **Devuelve `RenderedRect`** (no `void`).
  - Aunque el criterio dice literalmente `renderPreview(canvas, imageData)` y eso fija la **firma de entrada**, no impone que el retorno sea `void`. Devolver `{ x, y, width, height }` con el rect pintado es estrictamente más útil:
    - Tests pueden asertar contra el rect sin tener que inspeccionar píxeles o las llamadas al contexto 2D.
    - Sirve para futuras features (crop/shape mask) que necesiten saber dónde quedó pintada la imagen para mapear coordenadas de pantalla ↔ coordenadas de imagen.
  - Sin contradecir el criterio (la firma sigue siendo `(canvas, imageData)`).
- **"Pure" en el sentido de `lib/`:** no toca `document`/`window`/`invoke`; no mantiene estado entre llamadas; muta solo el canvas que recibe como parámetro. Documentar esta lectura con un comentario JSDoc en el archivo:

```ts
/**
 * Pinta `imageData` en `canvas` preservando aspect ratio, sin upscale.
 * "Pure" en el sentido de `docs/architecture.md`: no toca DOM globalmente,
 * no usa `document`/`window` ni `invoke`. Su única mutación visible es
 * el contenido del canvas recibido.
 */
```

### Decisión sobre clear previo

`renderPreview` **debe** limpiar el canvas antes de pintar (`ctx.clearRect(0, 0, canvas.width, canvas.height)`). Si no, al cargar una imagen pequeña sobre una grande quedan restos visibles en los márgenes. Documentar en JSDoc.

---

## 2. Conversión PNG bytes → `ImageData`: dónde vive y con qué API

### El problema

`loadImage` devuelve `data: Uint8Array` (bytes PNG). `renderPreview` recibe `ImageData`. Falta un paso intermedio que:
1. Decodifique los bytes PNG.
2. Extraiga píxeles RGBA en un `Uint8ClampedArray`.
3. Construya un `ImageData`.

### API canónica en navegador

```ts
const blob = new Blob([bytes], { type: "image/png" });
const bitmap = await createImageBitmap(blob);
const off = new OffscreenCanvas(bitmap.width, bitmap.height);
const offCtx = off.getContext("2d")!;
offCtx.drawImage(bitmap, 0, 0);
const imageData = offCtx.getImageData(0, 0, bitmap.width, bitmap.height);
bitmap.close();
return imageData;
```

- `createImageBitmap(Blob)` está "widely available" desde 2021 (MDN). Funciona en WebKit (macOS), WebView2 (Win), WebKitGTK (Linux) → Tauri OK.
- Si `OffscreenCanvas` no está disponible en algún WebView antiguo (raro en 2026), se puede usar `document.createElement("canvas")` como fallback. **No es necesario** para el target actual; documentar como riesgo.

### Por qué jsdom no sirve

- jsdom no expone `createImageBitmap` (global undefined).
- jsdom no implementa `OffscreenCanvas`.
- `HTMLCanvasElement.prototype.getContext` devuelve `null` en jsdom puro, y `getImageData` no existe.

### Decisión: separar en dos funciones (archivos distintos)

- `src/lib/preview.ts` — exporta **solo** `renderPreview(canvas, imageData)`. **No** usa `createImageBitmap`, **no** usa `OffscreenCanvas` para decodificar (sí puede usar un canvas intermedio para escalar; ver §4). 100% testeable en jsdom con `ImageData` mockeado y mock del context 2D.
- `src/lib/decode.ts` — **nuevo**: exporta `decodePngToImageData(bytes: Uint8Array): Promise<ImageData>`. Encapsula `createImageBitmap` + `OffscreenCanvas`/canvas intermedio + `getImageData`. **Skipped en tests** (el navegador real cubre esta función; un test en jsdom no aporta nada y rompería).

### Alternativa rechazada

Hacer la conversión inline en `src/main.ts` (sin `lib/decode.ts`). Funciona y simplifica un archivo, pero:
- Mezcla lógica de decodificación con orquestación de la app (peor separación).
- Hace el `attachOpenHandler` más largo y difícil de leer.
- Si en el futuro queremos decodificar PNG en otros sitios (drag-and-drop, paste), no hay reuse.

**Resolución: `src/lib/decode.ts` separado.** El criterio del acceptance solo menciona `src/lib/preview.{js|ts}` con `renderPreview`; añadir `src/lib/decode.ts` en paralelo no contradice, refuerza la separación.

### Snippet de `src/lib/decode.ts`

```ts
// src/lib/decode.ts

/**
 * Decodifica bytes PNG a `ImageData`. Usa APIs del navegador
 * (`createImageBitmap`, `OffscreenCanvas`) que jsdom NO soporta:
 * esta función queda fuera de los tests unitarios del frontend y
 * se valida en el smoke test manual.
 */
export async function decodePngToImageData(bytes: Uint8Array): Promise<ImageData> {
  const blob = new Blob([bytes], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    const off = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = off.getContext("2d");
    if (!ctx) throw new Error("OffscreenCanvas 2D context no disponible");
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}
```

---

## 3. Algoritmo de fit: aspect ratio + no-upscale

### Fórmula (autoritaria)

```ts
function computeFitRect(
  canvasW: number,
  canvasH: number,
  imgW: number,
  imgH: number,
): RenderedRect {
  if (canvasW <= 0 || canvasH <= 0 || imgW <= 0 || imgH <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = Math.min(canvasW / imgW, canvasH / imgH, 1); // el "1" implementa no-upscale
  const width = Math.round(imgW * scale);
  const height = Math.round(imgH * scale);
  const x = Math.round((canvasW - width) / 2);
  const y = Math.round((canvasH - height) / 2);
  return { x, y, width, height };
}
```

### Casos límite verificados

| Caso                         | canvas | imagen | scale | drawW | drawH | drawX | drawY |
|------------------------------|--------|--------|-------|-------|-------|-------|-------|
| Imagen más pequeña           | 100x100| 1x1    | 1     | 1     | 1     | 49    | 49    |
| Imagen más pequeña 2x2       | 100x100| 2x2    | 1     | 2     | 2     | 49    | 49    |
| Igual                        | 100x100| 100x100| 1     | 100   | 100   | 0     | 0     |
| Mayor solo en ancho          | 100x100| 200x100| 0.5   | 100   | 50    | 0     | 25    |
| Mayor en ambos ejes (cuadr.) | 100x100| 800x600| 0.125 | 100   | 75    | 0     | 12    |
| Imagen 50x50 en 100x100      | 100x100| 50x50  | 1     | 50    | 50    | 25    | 25    |
| Canvas 0x0 (degenerado)      | 0x0    | 100x100| —     | 0     | 0     | 0     | 0     |

**Nota sobre `Math.round`:** al redondear (en lugar de `floor`) el centrado puede quedar 1 px asimétrico (drawX=49 vs 50 cuando la diferencia es impar). Es **lo correcto**: visual y matemáticamente más simétrico que `floor` y compatible con la precisión sub-píxel del browser. Documentar la decisión.

**Canvas degenerado (0x0):** devolver `{x:0, y:0, width:0, height:0}` y **no llamar al contexto 2D** (ni clearRect ni drawImage). Evita NaN/Infinity. El test debe cubrirlo.

---

## 4. Cómo pintar el `ImageData` ya escalado

### El problema clave

`putImageData(imageData, x, y)` **NO escala** (MDN confirmado): siempre pinta píxel a píxel a 1:1. Para escalar hay que pasar por un canvas intermedio y usar `drawImage(intermediate, dx, dy, dw, dh)`.

### Pipeline de pintado dentro de `renderPreview`

```ts
1. ctx = canvas.getContext("2d"); if (!ctx) return earlyExit;
2. ctx.clearRect(0, 0, canvas.width, canvas.height);
3. rect = computeFitRect(canvas.width, canvas.height, imageData.width, imageData.height);
4. if (rect.width === 0 || rect.height === 0) return rect;
5. // Paso a través de un canvas intermedio porque putImageData no escala:
   const intermediate = document.createElement("canvas");
   intermediate.width = imageData.width;
   intermediate.height = imageData.height;
   const interCtx = intermediate.getContext("2d");
   if (!interCtx) return rect;
   interCtx.putImageData(imageData, 0, 0);
6. ctx.drawImage(intermediate, rect.x, rect.y, rect.width, rect.height);
7. return rect;
```

### Por qué `document.createElement("canvas")` y no `OffscreenCanvas`

- jsdom no implementa `OffscreenCanvas` → el módulo no sería importable en tests sin mockear el global.
- `document.createElement("canvas")` sí existe en jsdom (devuelve un `HTMLCanvasElement` cuyo `getContext("2d")` retorna `null` salvo mock, ver §5). En tests, el mock del context 2D cubre tanto el canvas destino como el intermedio.
- En producción (WebView Tauri), `document.createElement("canvas")` funciona perfectamente y crea un canvas fuera del flujo de layout (no se añade al DOM, no es visible).

### Excepción a "no tocar DOM globalmente"

`document.createElement("canvas")` técnicamente toca `document`. Discutible. Justificación pragmática:
- El criterio de `docs/architecture.md` dice "no usar `document`/`window` desde `lib/`" para evitar **acoplamiento al estado del documento**. Crear un elemento desconectado (no añadido al DOM) es un patrón estándar para canvas intermedio y **no introduce acoplamiento**: el elemento se descarta al salir de la función.
- La alternativa "pasar el intermediate canvas como tercer parámetro" rompe la firma del criterio.
- La alternativa "usar `new OffscreenCanvas(...)`" obliga a polyfillear en jsdom.

**Decisión: permitir `document.createElement("canvas")` en `preview.ts`** con un comentario explicando la excepción. El reviewer puede pedir endurecer esto si quiere, pero la alternativa es peor.

---

## 5. Mock del `CanvasRenderingContext2D` en jsdom (vitest)

### Patrón recomendado (sin dependencia nueva)

```ts
// src/__tests__/preview.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderPreview } from "../lib/preview";

interface CtxMock {
  clearRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  putImageData: ReturnType<typeof vi.fn>;
}

function installCanvasMock(): CtxMock {
  const ctxMock: CtxMock = {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
  };
  // jsdom devuelve null por defecto; lo sustituimos por un mock que es el
  // mismo objeto para todos los <canvas> creados durante el test.
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => ctxMock as unknown as CanvasRenderingContext2D,
  ) as unknown as HTMLCanvasElement["getContext"];
  return ctxMock;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
```

- Funciona porque `renderPreview` solo necesita `clearRect`, `putImageData`, `drawImage` (no `fillStyle`, `globalAlpha`, etc.). Si en el futuro toca más superficie del contexto, el mock se amplía línea por línea.
- El mock se sobrescribe en `beforeEach`; al sustituir el prototype, tanto el canvas destino como el intermedio comparten el mismo `ctxMock`. Las aserciones tienen que considerar que `putImageData` se llama en el intermediate y `drawImage` en el destino.

### Alternativa con `vitest-canvas-mock` (DESCARTADA)

- Paquete: `vitest-canvas-mock` v1.1.3 (fork mantenido de `jest-canvas-mock`, npm 2024-2025). Tamaño ~10 KB; añade un setup file y parchea `getContext` con un mock funcional pero **sin pintar píxeles reales**.
- Pros: no hay que escribir el mock manual; cubre toda la superficie de `CanvasRenderingContext2D`.
- Contras:
  1. **Una dep nueva** sin haber agotado el manual. La regla del proyecto es minimizar deps.
  2. Sus mocks **registran las llamadas** (eventos en `__getEvents()`) pero no pintan: en cualquier caso hay que cambiar la forma de asertar. No es "drop-in real canvas".
  3. Si más adelante queremos píxeles reales, la solución correcta es `canvas` (node-canvas), una dep nativa con bindings de Cairo — coste alto de build cross-platform.
- **Recomendación: NO instalar `vitest-canvas-mock`.** Mock manual de 6 líneas es suficiente.

### Decisión final sobre dependencias de test

- **Ninguna nueva**. Mock manual del `HTMLCanvasElement.prototype.getContext`.

---

## 6. Tests del criterio + casos extra

### Tests requeridos por el acceptance

```ts
// src/__tests__/preview.test.ts (extracto)

describe("renderPreview", () => {
  let ctx: CtxMock;

  beforeEach(() => {
    ctx = installCanvasMock();
  });

  it("pinta un 1x1 rojo centrado en un canvas 100x100 sin upscale", () => {
    const canvas = makeCanvas(100, 100);
    const pixel = new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1);

    const rect = renderPreview(canvas, pixel);

    expect(rect).toEqual({ x: 50, y: 50, width: 1, height: 1 });
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 100, 100);
    expect(ctx.putImageData).toHaveBeenCalledTimes(1);
    expect(ctx.putImageData.mock.calls[0]?.[0]).toBe(pixel);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    const drawArgs = ctx.drawImage.mock.calls[0];
    // drawImage(image, dx, dy, dw, dh) — 5 args
    expect(drawArgs?.slice(1)).toEqual([50, 50, 1, 1]);
  });

  it("pinta un 2x2 ajedrez centrado en un canvas 100x100 sin upscale", () => {
    const canvas = makeCanvas(100, 100);
    const cb = new ImageData(
      new Uint8ClampedArray([
        255, 255, 255, 255,   0,   0,   0, 255,
          0,   0,   0, 255, 255, 255, 255, 255,
      ]),
      2,
      2,
    );

    const rect = renderPreview(canvas, cb);

    expect(rect).toEqual({ x: 49, y: 49, width: 2, height: 2 });
    expect(ctx.drawImage.mock.calls[0]?.slice(1)).toEqual([49, 49, 2, 2]);
  });
});
```

Nota: para `100-2=98`, `98/2=49` → `Math.round(49)=49`. Asimetría de 1 px (sobra 1 px abajo/derecha). Es lo esperado.

### Tests sugeridos (no listados, pero valiosos)

```ts
it("reduce a 100x50 una imagen 200x100 en un canvas 100x100 (scale=0.5)", () => {
  const canvas = makeCanvas(100, 100);
  const big = new ImageData(200, 100);
  const rect = renderPreview(canvas, big);
  expect(rect).toEqual({ x: 0, y: 25, width: 100, height: 50 });
});

it("centra una imagen 50x50 en un canvas 100x100 sin escalar", () => {
  const canvas = makeCanvas(100, 100);
  const data = new ImageData(50, 50);
  const rect = renderPreview(canvas, data);
  expect(rect).toEqual({ x: 25, y: 25, width: 50, height: 50 });
});

it("no pinta nada cuando el canvas es 0x0 y devuelve rect vacío", () => {
  const canvas = makeCanvas(0, 0);
  const data = new ImageData(10, 10);
  const rect = renderPreview(canvas, data);
  expect(rect).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  expect(ctx.clearRect).not.toHaveBeenCalled();
  expect(ctx.drawImage).not.toHaveBeenCalled();
});

it("limpia el canvas antes de pintar (clearRect con dimensiones del canvas)", () => {
  const canvas = makeCanvas(80, 60);
  const data = new ImageData(20, 20);
  renderPreview(canvas, data);
  expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 80, 60);
  expect(ctx.clearRect.mock.invocationCallOrder[0])
    .toBeLessThan(ctx.drawImage.mock.invocationCallOrder[0]);
});
```

### Notas de jsdom sobre `ImageData`

- `new ImageData(width, height)` y `new ImageData(Uint8ClampedArray, w, h)` están disponibles en jsdom (incluida en `lib.dom.d.ts` y por la implementación de jsdom). Verificado en jsdom 25.x.
- Si `ImageData` no estuviese disponible, sería trivial mockear (objeto con `data`, `width`, `height`).

---

## 7. Wiring en `src/main.ts`

### Plan recomendado

Reemplazar el `console.log` de `attachOpenHandler()` por la cadena de render. Mantener un estado de módulo (sin estado global de app, solo encapsulado en el closure de `main.ts`) con el último `ImageData` para que el `ResizeObserver` re-pinte al cambiar el tamaño del canvas.

```ts
// src/main.ts (extracto del cambio)
import { decodePngToImageData } from "./lib/decode";
import { renderPreview } from "./lib/preview";

let lastImageData: ImageData | null = null;
let editorCanvas: HTMLCanvasElement | null = null;

function attachCanvasResizer(canvas: HTMLCanvasElement, container: HTMLElement): void {
  const sync = () => {
    const width = Math.max(1, Math.floor(container.clientWidth));
    const height = Math.max(1, Math.floor(container.clientHeight));
    let resized = false;
    if (canvas.width !== width) { canvas.width = width; resized = true; }
    if (canvas.height !== height) { canvas.height = height; resized = true; }
    if (resized && lastImageData) renderPreview(canvas, lastImageData);
  };
  sync();
  // ... resto igual
}

function attachOpenHandler(canvas: HTMLCanvasElement): void {
  const button = document.getElementById("btn-open");
  if (!button) return;
  button.addEventListener("click", async () => {
    const selected = await open({ /* ... */ });
    if (typeof selected !== "string") return;
    try {
      const loaded = await loadImage(selected);
      const imageData = await decodePngToImageData(loaded.data);
      lastImageData = imageData;
      renderPreview(canvas, imageData);
    } catch (e) {
      console.error("Error cargando imagen:", e);
    }
  });
}
```

### Decisiones del wiring

- **Re-render en resize**: SÍ. El criterio "responsive" del shell ya está cubierto; mantener la imagen visible cuando se redimensiona la ventana es la UX correcta. Coste: una variable de módulo + una línea en el observer.
- **Estado `lastImageData` en `main.ts`** (no en `lib/`): consistente con `docs/architecture.md` (el frontend es dueño del estado de sesión; `lib/` sin estado).
- **No mover `editorCanvas` a global**: pasar `canvas` por parámetro a `attachOpenHandler` mantiene la inversión de dependencia ya presente en `attachCanvasResizer`.
- **Re-encadenar `decodePngToImageData` con `loadImage`** dentro del handler: la decodificación es la única operación bloqueante. Para imágenes grandes (>10 MB de PNG canónico) puede tardar 100-500 ms; aceptable sin spinner por ahora. Si se nota, feature 7 (`remove_background`) ya introducirá un patrón de spinner reutilizable.
- **Errores**: `try/catch` que loguea por consola. UI de error es responsabilidad de una feature futura (no listada en el backlog; anotar).

---

## 8. Mock de `loadImage` y/o `decodePngToImageData` en tests del shell

Para los tests específicos de `renderPreview` **no es necesario** mockear `loadImage` (no se invoca: se llama `renderPreview` directamente con un `ImageData` fabricado).

Si en algún momento queremos un test del **handler** (`attachOpenHandler` end-to-end con `<canvas>` real), el patrón es el del `docs/verification.md`:

```ts
vi.mock("../lib/api", () => ({
  loadImage: vi.fn().mockResolvedValue({
    width: 2, height: 2, format: "png",
    data: new Uint8Array([/* ... */]),
  }),
}));

vi.mock("../lib/decode", () => ({
  decodePngToImageData: vi.fn().mockResolvedValue(
    new ImageData(2, 2),
  ),
}));
```

Mockear también `decodePngToImageData` evita necesitar `createImageBitmap` en jsdom. **No es exigido por el acceptance**, así que no lo añadimos.

---

## 9. Dependencias nuevas

| Dep                        | Tipo        | ¿Necesaria? | Comando |
|----------------------------|-------------|-------------|---------|
| (ninguna runtime)          | —           | NO          | —       |
| `vitest-canvas-mock`       | devDep      | NO          | descartado: mock manual basta |
| `canvas` (node-canvas)     | devDep      | NO          | descartado: ningún test necesita pintar píxeles reales |
| `@types/node`              | devDep      | (preexist.) | irrelevante a esta feature (cleanup separado) |

**Resultado:** **ninguna dependencia nueva** (ni runtime ni dev). Plan limpio.

---

## 10. Anti-patrones a evitar

- ❌ Usar `Image()` + `URL.createObjectURL` para decodificar bytes (bloquea en `onload`, más antiguo). Usar `createImageBitmap(Blob)`.
- ❌ Llamar `ctx.putImageData(imageData, drawX, drawY)` directamente esperando que escale — **no escala**. Hay que pasar por un canvas intermedio + `drawImage`.
- ❌ Llamar `ctx.drawImage(imageData, ...)` — `ImageData` **no es** un `CanvasImageSource`. Lanza `TypeError`.
- ❌ Tipar `OffscreenCanvas` en la firma de `renderPreview`: jsdom no lo soporta y obliga a polyfill.
- ❌ Hacer la decodificación PNG dentro de `preview.ts`: convierte la función en async, requiere `createImageBitmap` en jsdom y hace los tests imposibles. Separar en `decode.ts`.
- ❌ Importar `document` desde `preview.ts` salvo el `document.createElement("canvas")` intermedio justificado.
- ❌ Olvidar `ctx.clearRect` antes del `drawImage`: deja restos del render anterior.
- ❌ Usar `Math.floor` en el centrado: introduce asimetría visible al cargar imágenes de tamaño impar respecto al canvas.
- ❌ Mantener estado global en `lib/preview.ts` (p. ej. caché del último `ImageData`). El estado vive en `main.ts`.
- ❌ Re-renderizar dentro del propio `ResizeObserver` callback sin debounce: para canvas el coste de `drawImage` es trivial (~ms); no hace falta debounce, pero anotar como riesgo si pasamos a imágenes >50 MP.
- ❌ Instalar `vitest-canvas-mock` "por si acaso" — el mock manual cubre el caso.

---

## Plan de adopción mínimo (para el implementer)

1. Crear `src/lib/preview.ts` con:
   - Export interface `RenderedRect { x; y; width; height }`.
   - Export function `computeFitRect(canvasW, canvasH, imgW, imgH): RenderedRect` (helper testeable independiente; opcional pero recomendable).
   - Export function `renderPreview(canvas: HTMLCanvasElement, imageData: ImageData): RenderedRect`.
   - JSDoc explicando: pureza, clear previo, excepción de `document.createElement`.
2. Crear `src/lib/decode.ts` con:
   - Export async function `decodePngToImageData(bytes: Uint8Array): Promise<ImageData>`.
   - JSDoc explicando que **no está cubierta por tests** (jsdom no soporta `createImageBitmap`); verificada con smoke test.
3. Crear `src/__tests__/preview.test.ts` con:
   - Helper `installCanvasMock()` (mock manual del context 2D).
   - Helper `makeCanvas(w, h)`.
   - Tests del criterio: 1x1 rojo y 2x2 ajedrez (centrado verificado vía `rect` y `drawImage` args).
   - Tests adicionales: 200x100 en 100x100 (scale 0.5), 50x50 en 100x100 (no upscale), canvas 0x0 (no llama context), clearRect antes de drawImage.
4. (Opcional) Crear `src/__tests__/compute-fit-rect.test.ts` con tests puros del helper de fit (rápidos, sin canvas).
5. Modificar `src/main.ts`:
   - Importar `renderPreview` y `decodePngToImageData`.
   - Añadir variable de módulo `let lastImageData: ImageData | null = null`.
   - Pasar `canvas` como argumento a `attachOpenHandler(canvas)`.
   - Dentro del handler: tras `loadImage`, hacer `const imageData = await decodePngToImageData(loaded.data); lastImageData = imageData; renderPreview(canvas, imageData);`.
   - Modificar `attachCanvasResizer` para re-renderizar con `lastImageData` cuando hay resize.
   - Eliminar el `console.log` heredado.
6. Añadir un bloque "Smoke test manual" en `progress/impl_image_preview.md`:
   - Pasos: `npm run tauri:dev` → click Abrir → seleccionar PNG/JPG/WebP → verificar que aparece centrada y escalada en el canvas; redimensionar ventana → la imagen se reajusta.
7. Ejecutar `./init.sh`; debe terminar verde.
8. No tocar `feature_list.json` aún (lo cierra el implementer tras el reviewer).

---

## Fuentes consultadas

- https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/putImageData (confirmación: no escala)
- https://developer.mozilla.org/en-US/docs/Web/API/createImageBitmap (Blob input, soporte desde 2021)
- https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas (no implementado en jsdom)
- https://github.com/vitest-dev/vitest/issues/274 (canvas en vitest+jsdom)
- https://github.com/wobsoriano/vitest-canvas-mock (vitest-canvas-mock v1.1.3, descartado)
- https://www.npmjs.com/package/vitest-canvas-mock (latest 1.1.3)
- https://www.codegenes.net/blog/how-to-add-canvas-support-to-my-tests-in-jest/ (jsdom no expone canvas por defecto)
- `feature_list.json#4` (criterios de aceptación literales)
- `docs/architecture.md` §"Capas del frontend" + "Qué NO hacer"
- `docs/conventions.md` §"Frontend (JS/TS)" + "Tests"
- `docs/verification.md` §"Tests del frontend" + "Mock de comando Tauri en frontend"
- `progress/research_image_load.md` §5 (justificación de PNG canónico) y §7 (LoadedImage shape)
- `progress/impl_image_load.md` (handler actual del btn-open con console.log a reemplazar)
- `src/lib/api.ts` (`loadImage(path) -> Promise<LoadedImage>`)
- `src/lib/types.ts` (`LoadedImage { width, height, format, data: Uint8Array }`)
- `src/main.ts` (estructura actual del bootstrap + ResizeObserver)
- `src/components/toolbar.ts` (btn-open ya existe)
- `vitest.config.ts` (environment jsdom + globals)
- `package.json` (jsdom 25.x, vitest 2.x)
- `tsconfig.json` (strict true; sin `any` sin justificación)
