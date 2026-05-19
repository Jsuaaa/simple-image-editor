# Review — bug fix `image_load` (no se muestra la imagen)

**Veredicto:** APROBADO

## Hallazgos

### Pros (fidelidad al plan)

1. **Helper `asBytes(value: unknown): Uint8Array`** en `src/lib/api.ts:21-30`:
   coincide con la Opción A del debugger (`progress/debug_image_load.md:369-374`)
   y es idempotente con `Uint8Array`, `Array<number>`, vistas `ArrayBufferView`
   y `ArrayBuffer`. El implementer añadió la rama de `ArrayBuffer` "desnudo"
   sobre el diff original: es una extensión razonable, no rompe la
   semántica y mantiene la robustez.
2. **Normalización aplicada en los 5 wrappers que devuelven bytes**:
   - `loadImage` → `src/lib/api.ts:46-54`.
   - `resizeImage` → `src/lib/api.ts:56-69`.
   - `cropImage` → `src/lib/api.ts:71-85`.
   - `removeBackground` → `src/lib/api.ts:87-95`.
   - `applyShapeMask` → `src/lib/api.ts:97-109`.
3. **`exportImage` intacto** (`src/lib/api.ts:111-119`): no devuelve bytes,
   no requiere normalización. Correcto.
4. **Sin tocar backend Rust ni `feature_list.json`**: mtimes confirman
   que `src-tauri/src/commands/image_load.rs` (May 17 16:51) y
   `feature_list.json` (May 17 20:43) son anteriores al fix
   (May 17 21:10–21:11). Solo `src/lib/api.ts` y `src/__tests__/api.test.ts`
   se modificaron en esta intervención.
5. **Sin nuevas dependencias**: `package.json` (`May 17 20:51`) y
   `pnpm-lock.yaml` (`May 17 20:52`) son previos al fix; el manifest
   sigue conteniendo exactamente las mismas devDeps y deps que antes
   (`@tauri-apps/api`, `@tauri-apps/cli`, `jsdom`, `typescript`,
   `vite`, `vitest`, `@tauri-apps/plugin-dialog`).
6. **Tests del wrapper `src/__tests__/api.test.ts`** (10 tests):
   - 5 tests "normaliza `data: number[]` a Uint8Array" — uno por wrapper
     (`api.test.ts:30-46, 66-87, 106-125, 143-158, 176-197`). Verifican
     `expect(result.data).toBeInstanceOf(Uint8Array)` y los bytes con
     `Array.from(result.data).toEqual([…])`. Cubren la causa raíz real.
   - 5 tests "es idempotente cuando `data` ya es Uint8Array"
     (`api.test.ts:48-62, 89-102, 127-139, 160-172, 199-211`). Garantizan
     que el contrato no se rompe el día en que Tauri pase a entregar
     binario nativo.
   - Los asserts del invocador también verifican los argumentos
     enviados al backend (`invokeMock.toHaveBeenCalledWith(...)`),
     incluido el `keepAspect: true` de `resize_image` y los parámetros
     de `apply_shape_mask`.
7. **Mock de IPC bien aislado**: `vi.mock("@tauri-apps/api/core")` en
   `api.test.ts:11-13`, con `invokeMock.mockReset()` en `beforeEach`.
   No depende del orden de ejecución.

### Convenciones y arquitectura

- `docs/conventions.md`: comillas dobles, `;`, imports ordenados,
  `camelCase` para funciones/variables, JSDoc-style comment (en
  `api.ts:16-20`) explicando el "por qué" del helper (no obvio).
  Estricto-friendly: sin `any` ni `as unknown` salvo una conversión
  trivial `value as number[]` para `Array.isArray` (justificada).
- `docs/architecture.md`: las llamadas a `invoke()` siguen
  centralizadas en `src/lib/api.ts` (sigue siendo el único módulo
  que importa `@tauri-apps/api/core`). El contrato externo de
  `LoadedImage`, `ResizedImage`, etc. (`src/lib/types.ts:3-36`) no
  cambia, así que el resto del frontend (incluyendo
  `src/main.ts:127,207-209,245-247,287-289`) no requiere modificación.
- Sin `console.log`, sin `TODO`, sin `FIXME`, sin `any`.

### Desviaciones menores respecto al plan

1. El debugger proponía un único tipo `RawImagePayload`; el implementer
   introduce `RawLoadedImage` y `RawPngImage` separados
   (`src/lib/api.ts:32-44`). Justificado en
   `progress/impl_fix_image_load.md:23-29`: evita `as`/`unknown` en el
   campo `format`. Es una mejora en strict typing, no una desviación
   dañina.
2. `data: unknown` en los tipos crudos (en lugar de
   `number[] | Uint8Array`). Razonable: obliga a pasar por `asBytes()`
   y cubre cualquier forma. No bloqueante.
3. **No se añadió `src/__tests__/decode.repro.test.ts`** (el de
   reproducción). El debugger ya advirtió que el test fallaría por una
   razón distinta al bug real bajo jsdom
   (`progress/debug_image_load.md:180-205`) y lo marcó como opcional.
   El implementer optó por no añadirlo. Aceptable: la cobertura de
   `api.test.ts` (10 tests sobre el punto de normalización real) cubre
   la causa raíz directamente.
4. **Validación visual `npm run tauri:dev` queda pendiente** de smoke
   manual del usuario (`progress/impl_fix_image_load.md:111-113`). El
   contrato runtime queda garantizado por los tests; el render real
   con `createImageBitmap` se valida en el WebView, no en jsdom.
   Sugerencia (no bloqueante): añadir un smoke E2E con
   `@tauri-apps/api/mocks` en una feature futura.

### Regresiones potenciales

- `src/main.ts:127,207-209,245-247,287-289` guarda `loaded.data` y
  `out.data` en `history` y los reenvía como input al backend
  (`resizeImage`, `cropImage`, etc.). Tras el fix esos valores son
  `Uint8Array` reales (no `Array<number>`). El round-trip
  frontend→backend sigue funcionando porque Tauri serializa
  `Uint8Array` como array JSON de números (confirmado por el debugger
  en `debug_image_load.md:443-450`). Los tests `history.test.ts`,
  `history.acceptance.test.ts`, `preview.test.ts`,
  `export-wiring.acceptance.test.ts`, etc., todos siguen en verde.

## Criterios de aceptación

- [x] El helper convierte `Array<number> → Uint8Array` y es idempotente
      con `Uint8Array` reales → `src/lib/api.ts:21-30`, tests
      `api.test.ts:30-62` (loadImage), `66-102` (resizeImage),
      `106-139` (cropImage), `143-172` (removeBackground), `176-211`
      (applyShapeMask).
- [x] Se normaliza `data` en los 5 wrappers (`loadImage`,
      `resizeImage`, `cropImage`, `removeBackground`,
      `applyShapeMask`) y `exportImage` queda intacto → `api.ts:46-119`.
- [x] No se tocó el backend Rust → mtime
      `src-tauri/src/commands/image_load.rs: May 17 16:51` (anterior).
- [x] No se tocó `feature_list.json` → mtime May 17 20:43 (anterior).
- [x] No se añadieron dependencias → `package.json` (May 17 20:51) y
      `pnpm-lock.yaml` (May 17 20:52) anteriores al fix; contenido
      sin cambios respecto al estado previo.
- [x] Tests cubren los 5 wrappers en ambos casos (array de números y
      `Uint8Array` real) con asserts `instanceof Uint8Array` y bytes.
- [x] Tests previos no regresan: 175 tests pasan + 1 skipped
      preexistente.

## CHECKPOINTS.md (relevantes a este fix)

- C1 — Arnés completo: [x] `./init.sh` exit code 0 en 4.26 s.
- C2 — Estado coherente: [x] No hay cambios en `feature_list.json`.
- C3 — Código respeta arquitectura: [x] `invoke()` sigue centralizado
      en `src/lib/api.ts`; sin `console.log`/`TODO`/`FIXME`/`any`.
- C4 — Verificación real: [x] 71 tests Rust + 175 tests frontend
      (1 skipped) verdes; el módulo modificado tiene tests dedicados
      (`api.test.ts`).
- C5 — Sesión limpia: N/A (es un fix puntual, no cierre de feature).

## Resultado de `./init.sh`

Tiempo total: **4.26 s** (10.56 s user + 5.40 s system, 374 % CPU).
Suites: **Rust 71 tests OK** (6 + 10 + 9 + 10 + 10 + 12 + 14 + 0
suites), **Frontend 175 tests passed | 1 skipped** en 19 archivos
(incluye `api.test.ts (10 tests) 10ms`).

Últimas líneas:

```
 Test Files  19 passed (19)
      Tests  175 passed | 1 skipped (176)
   Start at  21:13:27
   Duration  2.11s (transform 420ms, setup 130ms, collect 673ms, tests 413ms, environment 11.02s, prepare 1.23s)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Acciones requeridas

Ninguna. El fix es correcto, fiel al plan del debugger, sin
regresiones detectables y con tests verdes.

Sugerencias no bloqueantes (para futuro, no para este fix):
- Mostrar al usuario un error visible cuando `loadImage` falla, en
  lugar de solo `console.error` en `src/main.ts:125-135` (lo notó el
  debugger en `debug_image_load.md:539-543`).
- Añadir un smoke E2E con `@tauri-apps/api/mocks.mockIPC()` para
  cubrir el camino "Abrir → preview" extremo-a-extremo, como deja
  abierto el debugger en `debug_image_load.md:517-521`.
