# Tester independiente — Feature #4 `image_preview`

## Contexto

Trabajo en paralelo al reviewer. Solo he leído:

- `feature_list.json` (criterios de la feature 4).
- `docs/architecture.md`, `docs/conventions.md`, `docs/verification.md`.
- `progress/research_image_preview.md` para las firmas públicas exactas
  (`renderPreview(canvas, imageData) -> RenderedRect`) y para conocer el
  polyfill de `ImageData` ya configurado en `vitest.setup.ts`.
- `src/lib/types.ts` y `src/lib/api.ts` (interfaces compartidas).
- `src/lib/decode.ts` solo para confirmar la firma pública de
  `decodePngToImageData` (no se invoca en estos tests).
- `src/__tests__/app_shell.acceptance.test.ts` y `src/__tests__/toolbar.test.ts`
  como referencia de estilo de tests.

**NO he leído** `src/lib/preview.ts` ni `src/__tests__/preview.test.ts`
(código y test del implementer) ni `progress/impl_image_preview.md`.

## Tests añadidos

Archivo nuevo: `src/__tests__/preview.acceptance.test.ts`.

Mock manual del contexto 2D mediante un parche al prototipo de
`HTMLCanvasElement.prototype.getContext` que devuelve un recorder con
`vi.fn()` para `clearRect`, `drawImage` y `putImageData`. Helper local
`makeCanvas(w, h)`. El parche se restaura en `afterEach`.

| # | Test                                                                                                       | Criterio cubierto                                                                              |
|---|------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------|
| 1 | `preserva aspect ratio reduciendo 400x100 dentro de un canvas 200x200`                                     | "se escala sin distorsión (preserva aspect ratio)" + reducción cuando la imagen es mayor       |
| 2 | `no amplía una imagen 10x10 dentro de un canvas 1000x1000`                                                 | "si es más pequeña, no se amplía" (no-upscale)                                                 |
| 3 | `pinta un ImageData 1x1 rojo centrado en un canvas 50x50 conservando la referencia original`               | "Test unitario con ImageData mockeado (1x1 rojo)" + paso por referencia (no deep-clone)        |
| 4 | `pinta un ImageData 2x2 ajedrez centrado en un canvas 100x100`                                             | "Test unitario con ImageData mockeado (2x2 ajedrez)"                                           |
| 5 | `no pinta ni invoca operaciones de dibujo cuando el canvas tiene width=0`                                  | Robustez frente a canvas degenerado (research §3 lo prescribe; no listado en acceptance literal) |
| 6 | `no pinta ni invoca operaciones de dibujo cuando el canvas tiene height=0`                                 | Robustez frente a canvas degenerado                                                            |
| 7 | `invoca clearRect ANTES de drawImage (orden de operaciones)`                                               | Re-render limpio (preserva criterio de pintado correcto al cambiar de imagen)                  |
| 8 | `preserva la referencia del ImageData en dos renders consecutivos sin corromper píxeles`                   | Re-render idempotente con el mismo `ImageData` (research §1 / §4)                              |

## Resultado de `npm test`

```
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms
 ✓ src/__tests__/preview.test.ts (6 tests) 4ms
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests) 5ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 11ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 20ms

 Test Files  5 passed (5)
      Tests  23 passed | 1 skipped (24)
```

- **8/8 tests míos pasan.**
- **0 fallos** en el resto de suites; el total agregado es 23 pass + 1 skipped.
- Ningún test mío forzó cambios en el código de producción.

## Confirmación de los criterios 1-5 del acceptance

| Criterio (literal en `feature_list.json#4`)                                                                                          | Verificable aquí | Tests que lo cubren |
|-------------------------------------------------------------------------------------------------------------------------------------|------------------|---------------------|
| 1. "Al pulsar 'Abrir' y seleccionar una imagen, esta aparece en `<canvas id="editor">`"                                              | Parcial (handler) | Cubierto por wiring en `main.ts`, fuera del alcance puro de `renderPreview`. Verificable en smoke test manual del implementer. |
| 2. "La imagen se escala para caber sin distorsión (preserva aspect ratio)"                                                           | SÍ               | Test #1 (400x100 → 200x50 en canvas 200x200). |
| 3. "Si es más grande, se reduce; si es más pequeña, no se amplía"                                                                    | SÍ               | Test #1 (reducción) + Test #2 (no-upscale 10x10 en 1000x1000). |
| 4. "Módulo en `src/lib/preview.ts` con función pure `renderPreview(canvas, imageData)`"                                              | SÍ               | El import directo desde `../lib/preview` y las firmas tipadas funcionan: confirma la ubicación y la firma. Ningún test toca DOM global. |
| 5. "Test unitario de renderPreview con canvas off-screen y un ImageData mockeado (1x1 rojo, 2x2 ajedrez)"                            | SÍ               | Tests #3 y #4 son exactamente ese par; usan un canvas creado vía `document.createElement("canvas")` (off-screen, no añadido al DOM). |

## Discrepancias detectadas vs. spec

Ninguna. Los 8 tests independientes pasan a la primera, lo que indica que
el código de `renderPreview` se comporta exactamente como predice el
research:

- `Math.round` produce centrado simétrico:
  - 200x200 con imagen 200x50 → `y = round((200-50)/2) = 75`. Match.
  - 50x50 con imagen 1x1 → `x = y = round((50-1)/2) = round(24.5) = 25`
    (JS `Math.round` redondea half-away-from-zero para positivos). Match.
  - 100x100 con imagen 2x2 → `x = y = round(98/2) = 49`. Match.
  - 1000x1000 con imagen 10x10 → `x = y = round(990/2) = 495`. Match.
- El canvas degenerado (`width=0` o `height=0`) corta el pipeline sin
  invocar `clearRect`/`drawImage`/`putImageData`. Match con research §3.
- `putImageData` recibe la **misma referencia** del `ImageData` original
  (sin clonado), permitiendo re-render barato. Verificado con `toBe` (=== ).
- `clearRect` precede a `drawImage` en `invocationCallOrder`. Match.

## Recomendación para el reviewer

- **Aprobar la feature.** Mis tests independientes y los del implementer
  coinciden plenamente: la lógica de fit, el orden de operaciones, el paso
  por referencia y el manejo de canvas degenerado están alineados con la
  spec y con el research.
- Posible mejora opcional (no bloqueante): el criterio #1 del acceptance
  (botón Abrir → canvas) sigue dependiendo del smoke test manual. Si el
  implementer ya lo documentó, queda cerrado.
- No se detectó ningún hallazgo de spec ambigua: el research dejó la
  semántica suficientemente cerrada (no-upscale, centrado, clearRect previo,
  canvas degenerado) y los tests independientes lo confirman.

## Notas técnicas

- El polyfill global de `ImageData` en `vitest.setup.ts` admite tanto
  `new ImageData(w, h)` como `new ImageData(Uint8ClampedArray, w, h)`. Mis
  tests usan ambas variantes y funcionan.
- El mock parchea `HTMLCanvasElement.prototype.getContext` para que tanto
  el canvas destino como el canvas intermedio (creado dentro de
  `renderPreview` para escalar `ImageData` con `drawImage`) compartan el
  mismo recorder. Esto explica por qué `putImageData` se observa en el
  recorder aunque su llamada real ocurra en el canvas intermedio interno.
