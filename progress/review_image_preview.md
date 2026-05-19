# Review — feature #4 `image_preview`

**Veredicto:** APROBADO

## Criterios de aceptación (literales de `feature_list.json#4`)

1. **PASA** — "Al pulsar 'Abrir' y seleccionar una imagen, esta aparece en `<canvas id="editor">`": el handler en `src/main.ts` líneas 88-104 hace `loadImage` → `decodePngToImageData` → `renderPreview(canvas, imageData)`. Smoke test manual documentado en `progress/impl_image_preview.md` §"Smoke test manual".
2. **PASA** — "La imagen se escala para caber sin distorsión (preserva aspect ratio)": `computeFitRect` en `src/lib/preview.ts:19` usa `scale = Math.min(canvasW/imgW, canvasH/imgH, 1)`, único factor aplicado en ambos ejes → preserva aspect ratio. Test 3 de `preview.test.ts` (200x100 en 100x100 → 100x50) lo cubre.
3. **PASA** — "Si la imagen es más grande que el canvas, se reduce; si es más pequeña, no se amplía": el `1` en el `Math.min(...,1)` implementa el no-upscale. Test 4 de `preview.test.ts` (50x50 en 100x100 → 50x50, sin upscale) lo cubre.
4. **PASA** — "El módulo de UI que pinta vive en `src/lib/preview.{js|ts}` con función pure `renderPreview(canvas, imageData)`": existe `src/lib/preview.ts:27-50` con la firma exacta `renderPreview(canvas: HTMLCanvasElement, imageData: ImageData): RenderedRect`. La firma de **entrada** coincide con el criterio; el retorno extra `RenderedRect` no contradice el literal y aporta valor para tests + features futuras (decisión documentada en research §1).
5. **PASA** — "Test unitario de `renderPreview` con un canvas off-screen y un `ImageData` mockeado (1x1 rojo, 2x2 ajedrez)": `src/__tests__/preview.test.ts` tests 1 y 2 cubren exactamente esos dos casos con `ImageData` real fabricado (1x1 rojo `[255,0,0,255]`, 2x2 ajedrez blanco/negro).

## Arquitectura (`docs/architecture.md`)

- **PASA** — `src/lib/preview.ts` no importa `document`/`window` salvo el `document.createElement("canvas")` intermedio (línea 42), excepción justificada en research §4: elemento desconectado, no introduce acoplamiento al DOM global. No mantiene estado entre llamadas. No invoca `invoke()`.
- **PASA** — `src/lib/decode.ts` está separado de `preview.ts` (no mezcla decode con render). No mantiene estado.
- **PASA** — Las llamadas a comandos backend siguen pasando por `src/lib/api.ts` (`loadImage` importado desde ahí en `main.ts:6`).
- **PASA** — `src/main.ts` es el único que toca DOM globalmente y coordina (orquestación + estado de sesión `lastImageData`).

## Convenciones (`docs/conventions.md`)

- **PASA** — TS strict: `tsconfig.json` mantiene `strict: true`, `noImplicitAny: true`, `noUnusedLocals`, `noUnusedParameters`. Archivos clave compilan limpio bajo `tsc --noEmit`.
- **PASA** — Comillas dobles, punto y coma siempre, 100 columnas en los 4 archivos clave (preview.ts, decode.ts, main.ts, vitest.setup.ts).
- **PASA** — Archivos kebab-case (`preview.ts`, `decode.ts`, `vitest.setup.ts`). Funciones camelCase (`renderPreview`, `computeFitRect`, `decodePngToImageData`). ID DOM kebab-case (`btn-open`, `editor`).
- **PASA** — Sin `any` ni `console.log` de debug. `console.error` en `main.ts:102` dentro del `catch` es manejo legítimo de error (justificado en research §7). Los `as unknown as ...` en `vitest.setup.ts` y `preview.test.ts` son casts mínimos para mocks/polyfill correctamente acotados, no `any`.

## Verificación (`docs/verification.md`)

- **PASA** — Nivel 3 (tests del frontend): 6 tests en `src/__tests__/preview.test.ts` cubren camino feliz + casos límite (canvas 0x0, orden `clearRect` antes de `drawImage`, scale 0.5, no-upscale).
- **PASA** — Nivel 4 (smoke test manual): documentado en `progress/impl_image_preview.md` §"Smoke test manual" con pasos exactos y resultados esperados.
- **PASA** — Mock del comando Tauri NO es necesario aquí porque los tests verifican `renderPreview` aislado, no el handler end-to-end (research §8 lo justifica).
- **PASA** — `./init.sh` termina con exit code 0; `cargo test` 13 tests verdes (7 unit + 2 lib + 6 integration); `npm test` 15 passed + 1 skipped.

## Wiring en `src/main.ts`

- **PASA** — `attachOpenHandler` (líneas 84-105) decodifica y pinta; sin `console.log` de debug; `console.error` solo en catch.
- **PASA** — `lastImageData` (línea 10) se actualiza tras carga (línea 99).
- **PASA** — `attachCanvasResizer` (líneas 56-82) re-renderiza con `lastImageData` cuando `canvas.width`/`height` cambian (línea 71). Tanto vía `ResizeObserver` (línea 76-78) como vía `window.addEventListener("resize", sync)` fallback (línea 80).

## Polyfill `ImageData` (`vitest.setup.ts`)

- **PASA** — Vive en la raíz del repo, no en `src/`. No contamina código de producción.
- **PASA** — Se carga vía `setupFiles: ["./vitest.setup.ts"]` en `vitest.config.ts:8` (NOTA: el implementer escribió "vite.config.ts" en `impl_image_preview.md` pero el efecto real está en `vitest.config.ts`, donde corresponde — Vitest lee este config preferentemente al de Vite. Imprecisión textual, no funcional).
- **PASA** — `tsconfig.json:24` incluye `vitest.setup.ts` en `include`; compila sin errores nuevos.
- **PASA** — Polyfill mínimo: solo constructor `(w, h)` y `(data, w, h?)`, props `data`/`width`/`height`/`colorSpace`. No imita la superficie completa de la spec (correcto según research §6).
- **PASA** — Guard `if (typeof globalThis.ImageData === "undefined")` evita pisar el `ImageData` real si existiera.

## Algoritmo de fit (`src/lib/preview.ts`)

- **PASA** — `scale = Math.min(canvasW/imgW, canvasH/imgH, 1)` (línea 19) — correcto.
- **PASA** — `Math.round` en `width`, `height`, `x`, `y` (líneas 20-23) — coincide con research §3.
- **PASA** — Caso degenerado 0x0 (líneas 16-18 + 34): devuelve `{0,0,0,0}` y `renderPreview` retorna **antes** de llamar `getContext` (verificado en test 5 de `preview.test.ts`: `getContextSpy` no se invoca).

## Sin dependencias nuevas

- **PASA** — `package.json` deps: solo `@tauri-apps/plugin-dialog`. DevDeps: `@tauri-apps/api`, `@tauri-apps/cli`, `jsdom`, `typescript`, `vite`, `vitest`. Ninguna añadida en esta feature. Cumple la regla dura del proyecto + research §9.

## Verificaciones ejecutables

- **PASA** — `cargo check --manifest-path src-tauri/Cargo.toml` → verde.
- **PASA** — `cargo test --manifest-path src-tauri/Cargo.toml` → 13 tests passed (7 lib + 6 integration + 0 doc).
- **PASA** — `npm test --silent` → 15 passed | 1 skipped (smoke 1, preview 6, toolbar 3, app_shell 5+1skip).
- **PASA con deuda preexistente** — `npx tsc --noEmit` → 4 errores **todos** en `src/__tests__/app_shell.acceptance.test.ts` (faltan `@types/node` + `@types/jsdom` + module `node:fs`/`node:path`). Heredado de feature 2 (`app_shell`), NO introducido por esta feature, NO bloquea. Los archivos de esta feature (`src/lib/preview.ts`, `src/lib/decode.ts`, `src/main.ts`, `vitest.setup.ts`, `src/__tests__/preview.test.ts`) compilan limpio.
- **PASA** — `./init.sh` → exit 0, "Entorno listo".

## CHECKPOINTS.md

- C1: **[x]** — 4 archivos base presentes, 3 docs presentes, 6 agentes presentes, `./init.sh` exit 0.
- C2: **[x]** — Solo feature 4 en `in_progress` (las 1-3 son `done`, 5-10 `pending`). Features `done` tienen tests asociados (probados verdes). `progress/current.md` consistente. Orden de IDs coherente (no se cierran features con prereq pendientes).
- C3: **[x]** — `src-tauri/src/` solo contiene módulos previstos. `src/` respeta separación lib/components/main. Deps justificadas en research. Sin `console.log`/`println!`/`TODO`/`FIXME` huérfanos. Sin binarios de imagen commiteados.
- C4: **[x]** (aplicable a esta feature) — `src/__tests__/preview.test.ts` con 6 tests para el módulo nuevo `src/lib/preview.ts`. Smoke test manual documentado en `progress/impl_image_preview.md`. `decode.ts` legítimamente sin tests unitarios (jsdom no soporta `createImageBitmap`/`OffscreenCanvas`; decisión en research §2 + §6).
- C5: **[x]** — No hay archivos sospechosos sin trackear. La feature está en `in_progress` esperando este review; cierre formal `done` lo hace el implementer tras este veredicto positivo (regla del proyecto).

## Sugerencias (no bloqueantes)

1. Corregir la frase en `progress/impl_image_preview.md` §"Polyfill" que dice "vitest.config.ts#test.setupFiles" en un sitio y "vite.config.ts" en otro: la única ubicación real es `vitest.config.ts:8`. No bloquea aprobación.
2. El `decodePngToImageData` original del research tenía `new Blob([bytes], ...)`; el implementer cambió a `new Blob([bytes.slice().buffer as ArrayBuffer], ...)` para silenciar TS2322. Es válido (slice() devuelve un Uint8Array independiente que apunta a un ArrayBuffer "puro"), pero copia los bytes — para imágenes >10 MB añade una alocación innecesaria. Alternativa más barata: `new Blob([bytes as BlobPart], ...)`. Sugerencia futura, no bloquea.

## Deuda preexistente identificada

- `src/__tests__/app_shell.acceptance.test.ts` falla `tsc --noEmit` por falta de `@types/node` y `@types/jsdom`. Heredado de feature 2 (`app_shell`). Vitest lo ignora (esbuild). No bloquea esta feature.

## Cierre

Implementer puede:

1. Marcar `feature_list.json#4.status` → `"done"`.
2. Actualizar `progress/current.md` y `progress/history.md` según corresponda.
