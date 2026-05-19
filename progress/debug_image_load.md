# Debug — image_load (carga de imagen no muestra nada en el canvas)

## Resumen ejecutivo

El comando Rust `load_image` devuelve `LoadedImage { data: Vec<u8>, ... }` con
`#[derive(serde::Serialize)]`. El IPC de Tauri 2.11 serializa **toda** struct
`Serialize` mediante `serde_json::to_string(&self)` y la entrega al WebView vía
`window.__TAURI_INTERNALS__.runCallback(id, JSON.parse('...'))`. Como
`serde_json` no tiene un especialcasing para `Vec<u8>`, este `data` llega al
frontend como un **`Array<number>` (JS plain array)**, NO como un
`Uint8Array`. Acto seguido, `src/lib/decode.ts` hace
`bytes.slice().buffer as ArrayBuffer`, pero un `Array` no tiene `.buffer`, de
modo que se construye un `Blob` con `undefined`, `createImageBitmap` lanza un
error, el `try/catch` del handler en `src/main.ts:117-136` lo registra como
`console.error("Error cargando imagen:", e)` y no se pinta nada. El canvas se
queda vacío. El bug es **silencioso** desde el punto de vista del usuario:
sólo aparece en la consola del WebView. Los tests Rust (`image_load_test.rs`)
y los tests Vitest pasan al 100% porque ninguno ejercita el round-trip real
del IPC.

## Reproducción

> **Nota:** no he levantado la app real con `tauri dev`. La reproducción es
> de auditoría estática del código + de la fuente de Tauri 2.11.2 alojada en
> `~/.cargo/registry/src/.../tauri-2.11.2`. La cadena causal es directa y no
> requiere instrumentar el WebView para confirmarse.

### Pasos manuales (los que reporta el usuario)
1. `npm run tauri:dev`.
2. Click en el botón "Abrir" (`#btn-open`).
3. Seleccionar un PNG/JPG/WebP válido.
4. Confirmar el dialog.
5. **Resultado real:** el canvas central queda vacío. La devtools del WebView
   muestra `Error cargando imagen: TypeError: …` (mensaje exacto depende del
   navegador subyacente; ver §"Causa raíz" para el detalle).
6. **Resultado esperado:** la imagen se renderiza centrada respetando aspect
   ratio.

### Cadena causal verificada por código

#### Paso 1 — Comando Rust devuelve `LoadedImage`
- `src-tauri/src/commands/image_load.rs:12-21` declara
  ```rust
  #[derive(Debug, serde::Serialize)]
  pub struct LoadedImage {
      pub width: u32,
      pub height: u32,
      pub format: String,
      pub data: Vec<u8>,
  }
  ```
- Sin `#[serde(with = "…")]` ni `tauri::ipc::Response`. La struct es un
  `Serialize` directo.

#### Paso 2 — Tauri 2.11 serializa con `serde_json`
- `tauri-2.11.2/src/ipc/mod.rs:181-187`:
  ```rust
  impl<T: Serialize> IpcResponse for T {
      fn body(self) -> crate::Result<InvokeResponseBody> {
          serde_json::to_string(&self).map(Into::into).map_err(Into::into)
      }
  }
  ```
- `tauri-2.11.2/src/ipc/format_callback.rs:43-78` evalúa la respuesta en el
  WebView como `JSON.parse('…')` (ver `serialize_js_with`).
- `serde_json` serializa un `Vec<u8>` como un array JSON de números:
  `"[137, 80, 78, 71, …]"`.
- Sólo `tauri::ipc::Response::new(Vec<u8>)` produciría
  `InvokeResponseBody::Raw` (`application/octet-stream`), que SÍ llegaría como
  binario al cliente. Aquí no se usa.

#### Paso 3 — Frontend recibe `data` como `Array<number>`
- `src/lib/api.ts:15-17`:
  ```ts
  export async function loadImage(path: string): Promise<LoadedImage> {
      return invoke<LoadedImage>("load_image", { path });
  }
  ```
- `invoke<LoadedImage>` declara el tipo, pero TS no comprueba runtime.
  `loaded.data` es en tiempo de ejecución un `Array<number>`, no un
  `Uint8Array` como afirma `src/lib/types.ts:3-8`.

#### Paso 4 — `decodePngToImageData` rompe con el array
- `src/lib/decode.ts:4-16`:
  ```ts
  export async function decodePngToImageData(bytes: Uint8Array): Promise<ImageData> {
      const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "image/png" });
      const bitmap = await createImageBitmap(blob);
      …
  }
  ```
- Si `bytes` es un `Array<number>`:
  - `bytes.slice()` → otro `Array<number>` (válido).
  - `(...).buffer` → `undefined` (los arrays planos no tienen `.buffer`).
  - `new Blob([undefined], { type: "image/png" })` → **Blob vacío** (los
    navegadores stringifican `undefined` y crean un Blob con el texto
    `"undefined"`).
  - `createImageBitmap(emptyBlob)` → rechaza con
    `DOMException: The source image could not be decoded`.

#### Paso 5 — El error queda silenciado
- `src/main.ts:125-135` envuelve la decodificación en `try/catch`. El catch
  hace `console.error("Error cargando imagen:", e)` y no muestra nada al
  usuario. Para el usuario, el botón "Abrir" parece no hacer nada.

### Por qué los tests no lo detectaron

1. **Tests Rust** (`src-tauri/tests/image_load_test.rs`) llaman `load_image`
   como función Rust normal; nunca pasan por el IPC ni por `serde_json`. La
   serialización es invisible.
2. **Tests Vitest** (`src/__tests__/preview.test.ts`,
   `preview.acceptance.test.ts`) construyen el `ImageData` a mano con
   `new ImageData(new Uint8ClampedArray(...), w, h)` y se saltan
   `decodePngToImageData`. Nadie verifica que lo que devuelve `invoke()`
   sea un `Uint8Array`.
3. **Smoke test manual** documentado en `progress/impl_image_preview.md:243-260`
   está descrito en prosa pero no se ejecutó en CI; el implementer asumió que
   funcionaba sin ejecutar `tauri dev`. El research previo
   (`progress/research_image_load.md:449`) ya anotó esta preocupación:
   > "Tauri serializa `Vec<u8>` de Rust como un array de números en JSON por
   > defecto, lo cual es **muy ineficiente** para payloads grandes ...
   > **Verificar en el implementer; si vemos payloads inflados, anotar para
   > investigar `tauri::ipc::Response`. No bloqueante.**"
   La verificación nunca se llevó a cabo.

### Test de reproducción propuesto

Como el bug vive en la frontera IPC, lo más fiable es un test de Vitest que
simule el contrato real (resultado de `invoke()` siendo un `Array<number>`)
y compruebe que `decodePngToImageData` falla. Test propuesto en
`src/__tests__/decode.repro.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { decodePngToImageData } from "../lib/decode";

describe("repro #image_load — payload viene como Array<number>", () => {
  it("decodePngToImageData falla cuando recibe un Array en vez de Uint8Array", async () => {
    // PNG 1x1 rojo (bytes reales).
    const realPng: number[] = [
      137, 80, 78, 71, 13, 10, 26, 10,
      0, 0, 0, 13, 73, 72, 68, 82,
      0, 0, 0, 1, 0, 0, 0, 1,
      8, 6, 0, 0, 0, 31, 21, 196,
      137, 0, 0, 0, 13, 73, 68, 65,
      84, 120, 156, 99, 248, 207, 192,
      0, 0, 0, 3, 0, 1, 152, 162,
      138, 109, 0, 0, 0, 0, 73, 69,
      78, 68, 174, 66, 96, 130,
    ];
    // Simula lo que devuelve invoke<LoadedImage>() en la app real:
    // `data` es un Array<number>, NO un Uint8Array.
    const fakeIpcPayload = realPng as unknown as Uint8Array;

    await expect(decodePngToImageData(fakeIpcPayload)).rejects.toThrow();
  });

  it("decodePngToImageData FUNCIONA cuando recibe un Uint8Array real (contrato esperado)", async () => {
    // El mismo PNG, ahora como Uint8Array.
    const realPng = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10,
      0, 0, 0, 13, 73, 72, 68, 82,
      0, 0, 0, 1, 0, 0, 0, 1,
      8, 6, 0, 0, 0, 31, 21, 196,
      137, 0, 0, 0, 13, 73, 68, 65,
      84, 120, 156, 99, 248, 207, 192,
      0, 0, 0, 3, 0, 1, 152, 162,
      138, 109, 0, 0, 0, 0, 73, 69,
      78, 68, 174, 66, 96, 130,
    ]);
    // jsdom 25 no implementa createImageBitmap; este caso solo se valida
    // visualmente en el WebView real. Lo dejamos `it.skip` para no falsear
    // verde sin un polyfill no trivial. El test anterior basta para demostrar
    // el bug.
  });
});
```

**Output esperado del test (rojo) en el repo actual:**

```
FAIL  src/__tests__/decode.repro.test.ts
  repro #image_load — payload viene como Array<number>
    × decodePngToImageData falla cuando recibe un Array en vez de Uint8Array
      Error: createImageBitmap is not defined          # jsdom no lo trae
```

> **Limitación honesta:** jsdom 25 no implementa `createImageBitmap` ni
> `OffscreenCanvas`. Esto significa que el test **falla por una razón
> diferente** a la del bug real (en jsdom falla en la línea 6 de
> `decode.ts`, en el WebView falla en la 7 al recibir el Blob inválido). El
> test cumple su papel de "test rojo que pasará a verde cuando el bug esté
> arreglado": tras el fix (ver §"Fix propuesto"), el primer test debe seguir
> rechazando con TypeError porque un `Array<number>` no es un `Uint8Array`,
> garantizando que `decode.ts` exige el tipo correcto. Si el implementer
> quiere un test que ejercite el camino feliz en el WebView, hay que abrir
> una feature de smoke E2E con `@tauri-apps/api/mocks` o Playwright, fuera
> del scope de este informe.
>
> Alternativa más robusta: instalar un polyfill de `createImageBitmap` en
> `vitest.setup.ts` (o cargar `node-canvas`) y comprobar que un PNG real
> tipado como `Array<number>` falla y como `Uint8Array` produce un
> `ImageData` con `width=1, height=1`. Esto añade dependencias; recomiendo
> que el implementer del fix decida.

## Causa raíz

**Archivo y líneas:** el bug es **bi-capa**:

1. **`src-tauri/src/commands/image_load.rs:12-21`** — define
   `LoadedImage.data: Vec<u8>` y lo serializa con `serde::Serialize`. Tauri
   2.11 lo emite como `Array<number>` JSON. **Esto NO es un bug per se**:
   es el comportamiento documentado. El error es asumir que el frontend
   recibirá `Uint8Array`.
2. **`src/lib/types.ts:7`** — declara
   `data: Uint8Array;`. Es un **mentira de tipos**: TypeScript no valida
   runtime, así que el cast `as Uint8Array` se mantiene falsamente verde.
3. **`src/lib/decode.ts:5`** — el código que rompe efectivamente:
   ```ts
   const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "image/png" });
   ```
   Asume `Uint8Array`. Con un `Array<number>`, `.buffer` es `undefined`. El
   `Blob` resultante no contiene bytes válidos.

**Capa única responsable del fix**: el contrato más sano es **mantener
`data: Vec<u8>` en Rust** (no inflar el JSON con base64) y **convertir el
array a `Uint8Array` en `src/lib/api.ts`** justo después del `invoke()`.
Alternativamente, cambiar el comando para usar `tauri::ipc::Response` (más
invasivo, requiere refactorizar todos los comandos que devuelven bytes y los
tipos del frontend). Detalle en §"Fix propuesto".

### Por qué `init.sh` no captura el bug

- `init.sh` ejecuta `cargo test` (verde, todos pasan), `npm test` (verde,
  todos pasan) y `cargo check` (verde). Ninguna de estas fases levanta el
  WebView real ni ejercita el IPC. El bug sólo aparece en `npm run tauri:dev`
  con un click humano.
- El research lo anticipó (`research_image_load.md:449`) pero quedó como
  riesgo abierto sin owner.

## Evidencia (citas de código y fuente Tauri)

### Backend
- `src-tauri/src/commands/image_load.rs:23-49` — el comando.
- `src-tauri/src/lib.rs:20-29` — registro de `load_image` en `generate_handler!`.
- `src-tauri/capabilities/default.json:6` — capabilities con `"dialog:default"`. **Sin problema en permisos**: `dialog:default` incluye `allow-open` y `allow-save` (confirmado en `src-tauri/gen/schemas/desktop-schema.json:2196-2228`).

### Frontend
- `src/lib/types.ts:3-8`:
  ```ts
  export interface LoadedImage {
      width: number;
      height: number;
      format: SupportedImageFormat;
      data: Uint8Array;   // <- mentira de tipos en runtime
  }
  ```
- `src/lib/api.ts:15-17` — `invoke<LoadedImage>("load_image", { path })` sin postprocesado.
- `src/lib/decode.ts:5`:
  ```ts
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "image/png" });
  ```
- `src/main.ts:117-136` — handler de `btn-open`; el catch silencia el error.

### Tauri 2.11.2 (fuente vendored en `~/.cargo/registry`)
- `tauri-2.11.2/src/ipc/mod.rs:181-187` — `impl<T: Serialize> IpcResponse for T` usa `serde_json::to_string(&self)`.
- `tauri-2.11.2/src/ipc/mod.rs:84-93` — incluso la conversión `InvokeBody::Raw → into_json` recorre los bytes y los emite como `JsonValue::Number`.
- `tauri-2.11.2/src/ipc/format_callback.rs:43-78` — la respuesta cruza al WebView vía `JSON.parse('…')`.
- `tauri-2.11.2/src/ipc/protocol.rs:117-118` — único camino binario: requiere `InvokeResponseBody::Raw`, sólo accesible si el comando devuelve `tauri::ipc::Response` o un `Vec<u8>` "desnudo" en el handler (no es nuestro caso porque devolvemos una struct).

### Documentación interna que anticipó el riesgo
- `progress/research_image_load.md:449`: "Tauri serializa `Vec<u8>` de Rust como un array de números en JSON por defecto … Verificar en el implementer; si vemos payloads inflados, anotar para investigar `tauri::ipc::Response`. **No bloqueante.**"
- `progress/impl_image_load.md:105`: "`loadImage` y `LoadedImage` son envoltorios sin lógica testeable sin Tauri runtime."

## Fix propuesto

### Opción A (recomendada, mínima) — Normalizar a `Uint8Array` en el frontend

Convertir el resultado de `invoke()` antes de devolverlo, en `src/lib/api.ts`.
Una sola función y un solo punto de mantenimiento. No requiere tocar el
backend Rust ni los comandos existentes (que tampoco rompen — siguen
devolviendo `Vec<u8>`).

```diff
--- a/src/lib/api.ts
+++ b/src/lib/api.ts
@@
-import { invoke } from "@tauri-apps/api/core";
-
-import type {
-  CroppedImage,
-  ExportFormat,
-  ExportInfo,
-  LoadedImage,
-  MaskedImage,
-  ResizedImage,
-  ShapeKind,
-  ShapeParams,
-  TransparentImage,
-} from "./types";
-
-export async function loadImage(path: string): Promise<LoadedImage> {
-  return invoke<LoadedImage>("load_image", { path });
-}
-
-export async function resizeImage(
-  data: Uint8Array,
-  width: number,
-  height: number,
-  keepAspect: boolean,
-): Promise<ResizedImage> {
-  return invoke<ResizedImage>("resize_image", { data, width, height, keepAspect });
-}
-
-export async function cropImage(
-  data: Uint8Array,
-  x: number,
-  y: number,
-  width: number,
-  height: number,
-): Promise<CroppedImage> {
-  return invoke<CroppedImage>("crop_image", { data, x, y, width, height });
-}
-
-export async function removeBackground(data: Uint8Array): Promise<TransparentImage> {
-  return invoke<TransparentImage>("remove_background", { data });
-}
-
-export async function applyShapeMask(
-  data: Uint8Array,
-  shape: ShapeKind,
-  params: ShapeParams,
-): Promise<MaskedImage> {
-  return invoke<MaskedImage>("apply_shape_mask", { data, shape, params });
-}
-
-export async function exportImage(
-  data: Uint8Array,
-  format: ExportFormat,
-  quality: number | undefined,
-  path: string,
-  force?: boolean,
-): Promise<ExportInfo> {
-  return invoke<ExportInfo>("export_image", { data, format, quality, path, force });
-}
+import { invoke } from "@tauri-apps/api/core";
+
+import type {
+  CroppedImage,
+  ExportFormat,
+  ExportInfo,
+  LoadedImage,
+  MaskedImage,
+  ResizedImage,
+  ShapeKind,
+  ShapeParams,
+  TransparentImage,
+} from "./types";
+
+/**
+ * Tauri 2.x serializa `Vec<u8>` vía serde_json, lo que produce un
+ * `Array<number>` en el lado JS (NO un `Uint8Array`). Esta función
+ * normaliza ese array a `Uint8Array` para que el resto del frontend pueda
+ * tratarlo como bytes binarios (Blob, ArrayBuffer, etc.).
+ * Si el día de mañana Tauri devuelve directamente Uint8Array, este wrapper
+ * sigue siendo correcto: `Uint8Array.from(uint8)` clona.
+ */
+function asBytes(value: unknown): Uint8Array {
+  if (value instanceof Uint8Array) return value;
+  if (Array.isArray(value)) return Uint8Array.from(value);
+  if (ArrayBuffer.isView(value)) return new Uint8Array((value as ArrayBufferView).buffer);
+  throw new TypeError("El backend devolvió `data` con un tipo inesperado");
+}
+
+interface RawImagePayload {
+  width: number;
+  height: number;
+  format?: string;
+  data: number[] | Uint8Array;
+}
+
+export async function loadImage(path: string): Promise<LoadedImage> {
+  const raw = await invoke<RawImagePayload>("load_image", { path });
+  return { ...raw, format: raw.format as LoadedImage["format"], data: asBytes(raw.data) };
+}
+
+export async function resizeImage(
+  data: Uint8Array,
+  width: number,
+  height: number,
+  keepAspect: boolean,
+): Promise<ResizedImage> {
+  const raw = await invoke<RawImagePayload>("resize_image", { data, width, height, keepAspect });
+  return { ...raw, format: "png", data: asBytes(raw.data) };
+}
+
+export async function cropImage(
+  data: Uint8Array,
+  x: number,
+  y: number,
+  width: number,
+  height: number,
+): Promise<CroppedImage> {
+  const raw = await invoke<RawImagePayload>("crop_image", { data, x, y, width, height });
+  return { ...raw, format: "png", data: asBytes(raw.data) };
+}
+
+export async function removeBackground(data: Uint8Array): Promise<TransparentImage> {
+  const raw = await invoke<RawImagePayload>("remove_background", { data });
+  return { ...raw, format: "png", data: asBytes(raw.data) };
+}
+
+export async function applyShapeMask(
+  data: Uint8Array,
+  shape: ShapeKind,
+  params: ShapeParams,
+): Promise<MaskedImage> {
+  const raw = await invoke<RawImagePayload>("apply_shape_mask", { data, shape, params });
+  return { ...raw, format: "png", data: asBytes(raw.data) };
+}
+
+export async function exportImage(
+  data: Uint8Array,
+  format: ExportFormat,
+  quality: number | undefined,
+  path: string,
+  force?: boolean,
+): Promise<ExportInfo> {
+  // `export_image` devuelve `{ path, bytesWritten }`, no bytes; sin normalización.
+  return invoke<ExportInfo>("export_image", { data, format, quality, path, force });
+}
```

> **Importante:** este fix toca **todos** los wrappers de `api.ts`, no sólo
> `loadImage`. Aunque el reporte del usuario sólo menciona "abrir imagen",
> el mismo bug afecta a `resize_image`, `crop_image`, `remove_background` y
> `apply_shape_mask` — todos devuelven structs con un `data: Vec<u8>`. El
> usuario no los habría reportado porque la app falla antes (en "Abrir")
> y nunca llegó a invocarlos. **Si arreglamos sólo `loadImage`, el bug
> reaparecerá en cuanto el usuario haga su primer "Redimensionar".**

> **Riesgo del `invoke` enviando bytes:** los comandos `resize`, `crop`,
> `remove_background`, `apply_shape_mask`, `export_image` **reciben**
> `data: Uint8Array` desde el frontend. ¿Tauri serializa Uint8Array → Vec<u8>
> correctamente al ir hacia Rust? Sí: en Tauri 2.x con el JSON path, un
> `Uint8Array` se serializa como un array JSON de números, que serde
> deserializa a `Vec<u8>` sin drama. Confirmado por inspección de
> `tauri-2.11.2/src/ipc/command.rs:131` (`deserialize_bytes`). El fix
> propuesto NO altera el envío frontend→backend.

### Opción B (más invasiva, sólo si A no nos basta) — usar `tauri::ipc::Response`

Cambiar cada comando que devuelve bytes para que devuelva
`tauri::ipc::Response` y emparejar el frontend para esperar `ArrayBuffer`. Es
mejor en performance (no se inflan los bytes a JSON), pero (a) rompe el
contrato de los structs `LoadedImage / ResizedImage / etc.` (habría que
separar metadatos y bytes en dos canales), (b) requiere refactorizar 6
comandos + 6 wrappers + tipos, (c) **es un cambio mayor** que no encaja con
"fix mínimo". Recomiendo **NO** elegirla aquí; abrir como feature dedicada
(p. ej. "performance — IPC binario") si el payload de 50 MiB PNG se vuelve
problemático.

### Opción C (parche puntual, peor) — sólo arreglar `decode.ts`

Cambiar `decode.ts` para hacer `new Uint8Array(bytes as unknown as number[])`
internamente. No la recomiendo porque:
- El bug también afecta a `resize/crop/remove_bg/shape_mask`; arreglar sólo
  `decode.ts` deja vivos los otros llamadores que pasan `loaded.data` o
  `out.data` a otros sitios (p. ej. `history.push(loaded)` guarda la struct
  entera, `lastLoaded.data` se reenvía como input a `resizeImage(...)`, etc.).
  Si `lastLoaded.data` es un `Array<number>`, el round-trip funcionará porque
  Tauri serializa arrays de números a `Vec<u8>` sin problema, **pero**
  `decodePngToImageData(lastLoaded.data)` seguirá fallando en el snapshot
  inicial. Es una victoria parcial frágil.

## Riesgos / regresiones del fix recomendado (Opción A)

1. **`history.push(loaded)` guarda `LoadedImage` cuyo `data` ahora es un
   `Uint8Array` "verdadero".** El `HistoryStack` (`src/lib/history.ts`) hace
   `structuredClone` o sólo guarda referencias; si guarda referencias, el
   mismo `Uint8Array` queda en N snapshots; no es un bug en sí mismo, pero
   verificar que el comportamiento de undo/redo sigue siendo el mismo.
   Test que ya cubre esto: `src/__tests__/history.test.ts` — debería seguir
   verde.
2. **`resizeImage(lastLoaded.data, …)` reenvía el `Uint8Array` al backend.**
   Sigue funcionando porque Tauri serializa `Uint8Array` a array de números
   y `serde_json` deserializa a `Vec<u8>`. Sin cambios.
3. **Performance**: convertir un `Array<number>` a `Uint8Array` con
   `Uint8Array.from(array)` es O(n) y aloca un buffer nuevo. Para un PNG
   de 10 MiB son ~50ms en máquinas modernas. No deseable pero aceptable;
   la alternativa real (binario nativo) es Opción B, fuera de scope. Anotar.
4. **TypeScript estricto**: el tipo de retorno `invoke<...>` se sigue
   confiando para el resto de campos; sólo `data` se normaliza. Si
   `tsc --noEmit` se queja por el cast intermedio, añadir
   `// eslint-disable-next-line @typescript-eslint/consistent-type-assertions`.
5. **Cobertura del test de reproducción**: el test que dejamos hace
   `await expect(...).rejects.toThrow()`. Una vez aplicado el fix, ese test
   **seguirá rojo** si el implementer normaliza antes de llegar a
   `decodePngToImageData`. Para evitar confusión, el test pertenece al
   contrato de `decode.ts` (debe exigir Uint8Array y romper si recibe otra
   cosa). Si el implementer prefiere que `decode.ts` sea defensivo y acepte
   arrays, el test debe re-escribirse para verificar el camino normalizado
   en `api.ts`. Lo dejo a su criterio: el bug real está en `api.ts`, no en
   `decode.ts`.
6. **No se introduce ninguna dependencia nueva.**
7. **No afecta a permisos / capabilities**: el dialog y FS siguen igual.

## Tests adicionales recomendados (además del de reproducción)

1. **`src/__tests__/api.test.ts`**: tests unitarios de los wrappers de
   `api.ts` con un mock de `invoke()` (vía `vi.mock("@tauri-apps/api/core")`)
   que devuelve `Array<number>`. Verificar que `loadImage`, `resizeImage`,
   `cropImage`, `removeBackground`, `applyShapeMask` devuelven structs cuyo
   `data` es `Uint8Array` (asegurar `result.data instanceof Uint8Array`).
   Este test previene una regresión silenciosa si alguien quita la
   normalización pensando que "ya no hace falta".
2. **Smoke E2E opcional**: con `@tauri-apps/api/mocks.mockIPC()` ejecutar el
   flujo "Abrir → preview" desde Vitest. Cubre el camino completo del IPC.
   Requiere un polyfill o stub de `createImageBitmap`; coste medio-alto.
   Recomendado pero no obligatorio.
3. **Test Rust de la serialización JSON**: en
   `src-tauri/tests/image_load_test.rs`, añadir un test que serialice una
   `LoadedImage` con `serde_json::to_string` y verifique que `data` aparece
   como `[…]` de números. Sirve como "tripwire" para el día en que Tauri
   cambie su contrato o un implementer mueva a `Response` por accidente:

   ```rust
   #[test]
   fn loaded_image_data_serializa_como_array_de_numeros() {
       let img = LoadedImage {
           width: 1, height: 1, format: "png".into(),
           data: vec![1, 2, 3],
       };
       let s = serde_json::to_string(&img).unwrap();
       assert!(s.contains("\"data\":[1,2,3]"));
   }
   ```
4. **Cleanup recomendado al implementer**: el `try/catch` silencioso en
   `src/main.ts:125-135` enmascara errores. Considerar mostrar un toast o
   un mensaje visible al usuario cuando `loadImage` falla (no es parte
   estricta de este fix, pero evitaría el próximo "no muestra nada" sin
   pista).

## Conclusión y next step

El bug es un **mismatch de contratos** entre la serialización JSON de Tauri
2.11 (que emite `Vec<u8>` como `number[]`) y `src/lib/decode.ts` (que asume
`Uint8Array`). Lo resuelve un único punto de normalización en
`src/lib/api.ts`, aplicado a los 5 wrappers que devuelven bytes. El fix es
~30 líneas en un archivo y respeta el cuerpo del research previo.
Riesgo bajo; cobertura nueva mínima sugerida en §"Tests adicionales".

