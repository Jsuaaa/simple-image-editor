# Informe del implementer — Feature #10 `undo_redo`

## Archivos modificados / creados

### Creados
- `src/lib/history.ts` — clase pura `HistoryStack<T>` + constante `DEFAULT_HISTORY_LIMIT`.
- `src/__tests__/history.test.ts` — 16 tests Vitest cubriendo todos los criterios + edge cases.

### Modificados
- `src/components/toolbar.ts` — añadidos `btn-undo` (`"Deshacer"`) y `btn-redo` (`"Rehacer"`) al final del array `TOOLBAR_BUTTONS`. Ambos arrancan con `disabled = true` mediante `INITIALLY_DISABLED_IDS`.
- `src/main.ts` — instancia `const history = new HistoryStack<LoadedImage>(20);`, integra `history.push(...) + updateUndoRedoButtons()` tras cada operación exitosa (`load`, `resize`, `crop`, `remove_bg`, `shape_mask`), añade helpers `doUndo`/`doRedo`/`updateUndoRedoButtons`, wirings `attachUndoHandler`/`attachRedoHandler` y listener global `attachKeyboardShortcuts` (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z) con detección de inputs/`isContentEditable`/spinner activo.
- `src/__tests__/toolbar.test.ts` — `EXPECTED_BUTTONS` ampliado a 8 entradas; literal `"6 botones"` → `"8 botones"`.
- `src/__tests__/app_shell.acceptance.test.ts` — `EXPECTED_BUTTONS` ampliado a 8 entradas; literal `"six expected buttons"` → `"eight expected buttons"`.

### No tocados (intencionalmente)
- `src/lib/api.ts`, `src/lib/decode.ts`, `src/lib/preview.ts`, `src/lib/types.ts`.
- `src/styles.css` — el research permite separador opcional; se omite para minimizar alcance (los botones heredan `.toolbar-btn`).
- `src/index.html` y `src-tauri/`.

## Diseño

### API final de `HistoryStack<T>`

```ts
export const DEFAULT_HISTORY_LIMIT = 20;

export class HistoryStack<T> {
  constructor(limit: number = DEFAULT_HISTORY_LIMIT);
  push(value: T): void;
  undo(): T | null;
  redo(): T | null;
  current(): T | null;
  canUndo(): boolean;
  canRedo(): boolean;
  size(): number;
  clear(): void;
}
```

Estado interno privado: `stack: T[]` y `cursor: number` (arranca en `-1`).

- `push(v)`: si `cursor < stack.length - 1` recorta `stack = stack.slice(0, cursor+1)`; luego `stack.push(v)`; si `stack.length > limit` ⇒ `stack.shift()`; finalmente `cursor = stack.length - 1`.
- `undo()`: si `cursor <= 0` devuelve `null` sin mutar; si no, `cursor--` y devuelve `stack[cursor]`.
- `redo()`: si `cursor >= stack.length - 1` devuelve `null` sin mutar; si no, `cursor++` y devuelve `stack[cursor]`.
- `current()`: devuelve `stack[cursor]` o `null` si vacío.
- `canUndo()` ⇔ `cursor > 0`; `canRedo()` ⇔ `cursor < stack.length - 1`.
- `clear()`: `stack = []; cursor = -1`.
- Constructor lanza si `limit` no es entero > 0 (cubre `0`, `-1`, `2.5`, `NaN`).

La clase es 100% pura: cero imports de `document`/`window`/`tauri`.

### Integración tras cada operación exitosa (patrón único)

```ts
// attachOpenHandler
const loaded = await loadImage(selected);
const imageData = await decodePngToImageData(loaded.data);
lastImageData = imageData;
lastLoaded = loaded;
lastRenderedRect = renderPreview(canvas, imageData);
history.push(loaded);
updateUndoRedoButtons();
```

```ts
// attachResizeHandler / attachCropHandler.onConfirm
const out = await <op>(...);
lastLoaded = { width: out.width, height: out.height, format: "png", data: out.data };
lastImageData = await decodePngToImageData(out.data);
lastRenderedRect = renderPreview(canvas, lastImageData);
history.push(lastLoaded);
updateUndoRedoButtons();
```

Para `attachRemoveBgHandler` y `attachShapeHandler` (que tienen `finally` que rehabilita botones tras el spinner), el `history.push(lastLoaded)` queda en el `try`-block tras renderPreview, y `updateUndoRedoButtons()` se invoca en el `finally` (tras restaurar `disabled = false` sobre los `.toolbar-btn`, así no se sobreescribe el estado disabled correcto de undo/redo). Si la operación lanza, el push no se ejecuta — el snapshot sólo se añade cuando el `await` pasó sin throw.

### Keydown listener (incluye check de inputs y spinner)

```ts
function attachKeyboardShortcuts(canvas: HTMLCanvasElement): void {
  document.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) {
      return;
    }

    const isCmdOrCtrl = event.metaKey || event.ctrlKey;
    if (!isCmdOrCtrl) return;
    if (event.key.toLowerCase() !== "z") return;

    // Si hay un spinner activo, no procesar el atajo: la operación en curso
    // podría mutar `lastLoaded` fuera de orden y corromper el estado.
    if (document.querySelector(".app-spinner") !== null) return;

    event.preventDefault();
    if (event.shiftKey) {
      void doRedo(canvas);
    } else {
      void doUndo(canvas);
    }
  });
}
```

### Helpers de UI

```ts
function updateUndoRedoButtons(): void {
  const undoBtn = document.getElementById("btn-undo") as HTMLButtonElement | null;
  const redoBtn = document.getElementById("btn-redo") as HTMLButtonElement | null;
  if (undoBtn) undoBtn.disabled = !history.canUndo();
  if (redoBtn) redoBtn.disabled = !history.canRedo();
}

async function doUndo(canvas: HTMLCanvasElement): Promise<void> {
  const prev = history.undo();
  if (!prev) return;
  try {
    lastLoaded = prev;
    lastImageData = await decodePngToImageData(prev.data);
    lastRenderedRect = renderPreview(canvas, lastImageData);
  } catch (e) {
    console.error("Error al deshacer:", e);
  } finally {
    updateUndoRedoButtons();
  }
}
```

`doRedo` es simétrico. Ambos llamados desde click handlers de los botones (`attachUndoHandler`/`attachRedoHandler`) y desde el listener global.

## Tests añadidos en `src/__tests__/history.test.ts` (16 totales)

1. arranca vacío sin current ni capacidad de undo/redo.
2. expone `DEFAULT_HISTORY_LIMIT` igual a 20.
3. push único deja current y sin undo/redo disponible.
4. push múltiple deja current en el último valor.
5. undo simple devuelve el valor anterior y actualiza current.
6. undo más allá del inicio devuelve `null` y NO muta el cursor.
7. undo en stack vacío devuelve `null`.
8. redo simple recupera el valor adelante.
9. redo más allá del final devuelve `null` y NO muta el cursor.
10. nueva op tras undo invalida el historial posterior.
11. límite N=20 descarta el más antiguo tras 25 pushes lineales.
12. límite personalizado pequeño descarta los más antiguos.
13. `clear()` resetea el stack y el cursor.
14. constructor rechaza límites inválidos (0, -1, 2.5, NaN).
15. undo y redo intercalados preservan estado consistente.
16. constructor por defecto usa `DEFAULT_HISTORY_LIMIT`.

## Tests existentes actualizados

- `src/__tests__/toolbar.test.ts`: `EXPECTED_BUTTONS` 6 → 8 (añadidos `btn-undo`, `btn-redo`); literal `"6 botones"` → `"8 botones"`.
- `src/__tests__/app_shell.acceptance.test.ts`: `EXPECTED_BUTTONS` 6 → 8; literal `"six expected buttons"` → `"eight expected buttons"`.

## Resultados de las verificaciones

1. `cargo check --manifest-path src-tauri/Cargo.toml` ⇒ `Finished` sin errores.
2. `cargo test --manifest-path src-tauri/Cargo.toml` ⇒ todos los suites Rust pasan (image_load 9, crop 10, export 14, resize 10, remove_bg 12, shape_mask 14, internos 0).
3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` ⇒ `Finished` sin warnings.
4. `npm test --silent` ⇒ **139 passed | 1 skipped (140)** en 17 ficheros. Incluye los 16 nuevos de `history.test.ts`.
5. `npx tsc --noEmit` ⇒ sin errores NUEVOS introducidos por la feature. Los 6 errores que reporta son **preexistentes** en archivos no tocados por esta feature: `app_shell.acceptance.test.ts` (imports `node:fs`, `node:path`, `jsdom`, `process` sin `@types/node`/`@types/jsdom`; estos imports ya existían antes de mi cambio que sólo tocó `EXPECTED_BUTTONS` y el literal del `it()`), `resize-dialog.acceptance.test.ts:189` (`Promise.race` typing — no tocado por la feature) y `shape-dialog.acceptance.test.ts:259` (idem).
6. `./init.sh` ⇒ `[OK] Entorno listo. Puedes empezar a trabajar.`.

### Output final de `./init.sh` (fragmento relevante)

```
── 5. Tests del backend Rust ───────────────────────────
[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────

 ✓ src/__tests__/history.test.ts (16 tests) 5ms
 ✓ ... (16 ficheros más)

 Test Files  17 passed (17)
      Tests  139 passed | 1 skipped (140)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Smoke test manual

1. `npm run tauri dev` y cargar una imagen vía botón "Abrir" (PNG o JPG).
2. Aplicar dos operaciones: por ejemplo "Redimensionar" → confirmar nuevas dimensiones, luego "Recortar" → arrastrar y Enter.
3. Pulsar `Cmd+Z` (macOS) o `Ctrl+Z` (Windows/Linux). La imagen vuelve al estado tras la redimensión.
4. Pulsar `Cmd/Ctrl+Z` otra vez. La imagen vuelve a la original cargada.
5. Pulsar `Cmd/Ctrl+Shift+Z` dos veces. La imagen recupera el recorte (pasa por redimensión y luego por recorte).
6. Tras un undo, aplicar otra operación distinta (p. ej. "Forma" → círculo). El historial posterior queda invalidado: `Cmd/Ctrl+Shift+Z` ya no produce efecto y el botón `btn-redo` aparece `disabled`.
7. Click sobre el botón `Deshacer` retrocede un paso; click sobre `Rehacer` avanza. Ambos botones se sincronizan: deshabilitados cuando `canUndo()`/`canRedo()` es `false`.
8. Cargar 21 imágenes seguidas (open) — la más antigua se descarta y el historial mantiene 20 entradas (verificable: `Cmd/Ctrl+Z` repetido devuelve sólo a 20 estados atrás).
9. Mientras corre un `remove_background` (spinner visible), pulsar `Cmd/Ctrl+Z` no surte efecto (bloqueo defensivo por presencia de `.app-spinner`).
10. Con foco en un `<input>` del diálogo de Redimensionar, `Cmd/Ctrl+Z` no intercepta el atajo global y deja el undo nativo del input intacto.

## Estado final en `feature_list.json`

Feature #10 `undo_redo` → `status: "in_progress"` (esperando review). NO marcada `done`.
