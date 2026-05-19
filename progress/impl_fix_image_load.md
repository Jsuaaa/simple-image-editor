# Informe del implementer — Bug fix `image_load` (no se muestra la imagen)

## Resumen

Aplicada la Opción A del informe `progress/debug_image_load.md`: introducido
un helper `asBytes(value: unknown): Uint8Array` en `src/lib/api.ts` y
normalizado el campo `data` en los cinco wrappers que devuelven bytes
(`loadImage`, `resizeImage`, `cropImage`, `removeBackground`,
`applyShapeMask`). `exportImage` no se ha tocado (no devuelve bytes).
Añadidos 10 tests en `src/__tests__/api.test.ts` que verifican
normalización desde `Array<number>` y comportamiento idempotente cuando
`invoke()` ya devolviera un `Uint8Array`.

## Archivos modificados

- `src/lib/api.ts` — reescritura completa: añadido helper `asBytes()`,
  tipos `RawLoadedImage` y `RawPngImage` para tipar la respuesta cruda del
  IPC, y normalización `data: asBytes(raw.data)` en cada wrapper.
- `src/__tests__/api.test.ts` — nuevo archivo de tests unitarios.

## Diseño / desviaciones respecto al informe

1. **Helper `asBytes`**: implementado conforme al informe, con un caso
   adicional para `ArrayBuffer` directo (no aparecía en el diff del
   debugger, pero es trivial y mantiene la robustez del tipo).
2. **Tipo `RawImagePayload` único** del informe → reemplazado por dos tipos
   más estrictos (`RawLoadedImage` y `RawPngImage`) para diferenciar el
   `format` libre de `load_image` del fijo `"png"` de las demás. Esto
   permite tipar `format` sin `as` ni `unknown` y respeta `strict: true`.
3. **`data: unknown`** en los tipos crudos: opté por `unknown` (en lugar
   del `number[] | Uint8Array` propuesto) porque cubre cualquier forma con
   la que Tauri pudiera devolver bytes y obliga a pasar siempre por
   `asBytes()`, que ya valida runtime.
4. **No se ha añadido `decode.repro.test.ts`** como indica el bullet 6 de
   la consigna (jsdom no implementa `createImageBitmap`, el debugger lo
   marcó como opcional).
5. **No se modificó `decode.ts`, `types.ts` ni `main.ts`**. El contrato
   externo de `LoadedImage`, `ResizedImage`, etc. sigue idéntico (`data:
   Uint8Array`), ahora respaldado runtime por la normalización.
6. **No se ha modificado el backend Rust ni `feature_list.json`**.
7. **Sin nuevas dependencias**.

## Tests añadidos

`src/__tests__/api.test.ts` cubre, mockando `@tauri-apps/api/core` con
`vi.mock`:

- 5 tests "normaliza `data: number[]` a Uint8Array" — uno por cada
  wrapper (`loadImage`, `resizeImage`, `cropImage`, `removeBackground`,
  `applyShapeMask`). Verifican (a) los argumentos pasados a `invoke()` y
  (b) que `result.data` es `instanceof Uint8Array` y contiene los bytes
  esperados.
- 5 tests "es idempotente cuando `data` ya es Uint8Array" — el wrapper
  debe seguir devolviendo un `Uint8Array` con los mismos bytes si el
  backend ya entrega bytes binarios.

Total: 10 tests en este archivo, todos verdes.

## Output del último `./init.sh`

```
running 12 tests
............
test result: ok. 12 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.05s

running 14 tests
..............
test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.04s

[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────
 ✓ src/__tests__/api.test.ts (10 tests) 8ms
 ✓ src/__tests__/history.acceptance.test.ts (26 tests) 3ms
 ✓ src/__tests__/selection.acceptance.test.ts (11 tests) 4ms
 ✓ src/__tests__/spinner.acceptance.test.ts (9 tests) 10ms
 ✓ src/__tests__/resize-dialog.acceptance.test.ts (5 tests) 17ms
 ✓ src/__tests__/crop-mode.test.ts (7 tests) 16ms
 ✓ src/__tests__/shape-dialog.acceptance.test.ts (7 tests) 38ms
 ✓ src/__tests__/shape-dialog.test.ts (12 tests) 37ms
 ✓ src/__tests__/export-wiring.acceptance.test.ts (14 tests) 109ms
 ✓ src/__tests__/history.test.ts (16 tests) 3ms
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests) 7ms
 ✓ src/__tests__/selection.test.ts (12 tests) 4ms
 ✓ src/__tests__/resize-dialog.test.ts (7 tests) 20ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 11ms
 ✓ src/__tests__/spinner.test.ts (7 tests) 17ms
 ✓ src/__tests__/preview.test.ts (6 tests) 10ms
 ✓ src/__tests__/export.test.ts (9 tests) 2ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 30ms
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms

 Test Files  19 passed (19)
      Tests  175 passed | 1 skipped (176)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

`./init.sh` finaliza con código 0 y todas las suites en verde (10 tests
nuevos del fix + 165 + 1 skipped preexistentes).

## Estado final

- Bug fix aplicado fuera de `feature_list.json` (no se añade entrada nueva
  ni se cambia el estado de ninguna feature existente).
- Backend Rust **sin cambios**.
- Diff disponible en `git diff src/lib/api.ts src/__tests__/api.test.ts`.
- Validación visual (cargar imagen en `npm run tauri:dev`) queda pendiente
  de smoke manual del usuario; el contrato de `api.ts` ahora garantiza
  que `decode.ts` siempre recibe un `Uint8Array` real.
