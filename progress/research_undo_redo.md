# Research — undo_redo (feature #10)

**Pregunta del leader:** Cerrar 13 decisiones técnicas para implementar la feature `undo_redo` (id=10): qué se snapshotea (LoadedImage vs ImageData), API exacta de `src/lib/history.ts`, integración en `main.ts`, ubicación de los botones en la toolbar (rompe tests existentes), atajos cross-platform (`Cmd/Ctrl+Z`), manejo de inputs activos, edge cases, tests a planear, dependencias, anti-patrones y estructura de archivos.

## Contexto

- Feature relacionada: #10 `undo_redo` (status `in_progress`). Última feature del backlog.
- Criterios de aceptación literales:
  1. El estado de la app (frontend) guarda un array de snapshots de imagen + índice actual.
  2. `Ctrl/Cmd+Z` deshace, `Ctrl/Cmd+Shift+Z` rehace; ambos también disponibles como botones.
  3. Tras N=20 operaciones se descarta la más antigua (límite de memoria).
  4. Cada operación nueva tras un undo invalida el historial posterior (comportamiento estándar).
  5. Test unitario de `src/lib/history.{js|ts}` cubriendo: push, undo, redo, undo más allá del inicio, redo más allá del final, invalidación tras nueva op.
- Estado actual del frontend (verificado en `src/main.ts`):
  - Variables de módulo: `lastImageData: ImageData | null`, `lastLoaded: LoadedImage | null`, `lastRenderedRect: RenderedRect | null`.
  - 5 operaciones que mutan la imagen: `attachOpenHandler`, `attachResizeHandler`, `attachCropHandler`, `attachRemoveBgHandler`, `attachShapeHandler`. Cada una sigue el patrón:
    ```ts
    lastLoaded = { width, height, format: "png", data };
    lastImageData = await decodePngToImageData(out.data);
    lastRenderedRect = renderPreview(canvas, lastImageData);
    ```
  - `attachExportHandler` NO muta; ignora para snapshots.
- Componente `src/components/toolbar.ts` con `renderToolbar(target)` que monta los 6 botones actuales (`btn-open`, `btn-resize`, `btn-crop`, `btn-remove-bg`, `btn-shape`, `btn-export`).
- Tests existentes que **van a romperse** al añadir botones:
  - `src/__tests__/toolbar.test.ts` — verifica explícitamente "los 6 botones" (`toHaveLength(EXPECTED_BUTTONS.length)`), itera por índice. Hay que actualizar el array `EXPECTED_BUTTONS` y el texto del título "inyecta los 6 botones".
  - `src/__tests__/app_shell.acceptance.test.ts` — `EXPECTED_BUTTONS` con 6 entradas; `it("renderToolbar renders exactly the six expected buttons...")` aserta `buttons.length` y nombre del test menciona "six". Hay que actualizar lista, conteo, y nombre del test.
- Restricciones de `docs/architecture.md`:
  - `src/lib/` son módulos puros, sin DOM globalmente, sin estado global; testeables en aislamiento.
  - `lib/history.{js,ts}` está **listada explícitamente** en el árbol del frontend de architecture.md.
  - `components/` y `main.ts` son los únicos que tocan DOM y llaman a `invoke()`.
- Restricciones de `docs/conventions.md`:
  - TS `strict: true`, sin `any`, comillas dobles, punto y coma, 100 columnas.
  - Archivos `kebab-case` (`history.ts`), Clases `PascalCase` (ejemplo del propio doc: `HistoryStack`).
  - Constantes `UPPER_SNAKE` (el doc da explícitamente `MAX_HISTORY_SIZE` como ejemplo).
  - IDs DOM `kebab-case` → `btn-undo`, `btn-redo`.
- Restricciones de `docs/verification.md`: tests puros preferidos, tests en `src/__tests__/<modulo>.test.ts`.

---

## 1. ¿Qué se snapshotea? — `LoadedImage` (PNG bytes)

### Opciones evaluadas

- **Opción A — Snapshot de `LoadedImage` (bytes PNG canónicos)**.
  - **Pros:**
    - Memoria comprimida: 20 snapshots de una imagen 5 MB PNG ≈ 100 MB. Aceptable.
    - Pipeline reverso simple: `decodePngToImageData(loaded.data)` ya existe; al undo, re-decodificamos y re-renderizamos.
    - El backend espera PNG bytes en todas las operaciones (`resizeImage`, `cropImage`, etc.); el snapshot puede pasarse directo al siguiente comando.
    - Encaja con el `lastLoaded` actual del frontend — un push = guardar lo que ya tenemos.
  - **Contras:**
    - Cada `undo`/`redo` paga decodificación PNG (~50-500 ms para imágenes típicas; <1 s para 5 MB en hardware mid-range).
  - **Coste de adopción:** mínimo; reutiliza tipos existentes (`LoadedImage`).

- **Opción B — Snapshot de `ImageData` (RGBA8 crudo decodificado)**.
  - **Pros:** undo casi instantáneo (`putImageData` directo en intermediate + `drawImage`).
  - **Contras:**
    - **Memoria explota:** una imagen 4000×4000 = 64 MB RGBA por snapshot; 20 = 1.28 GB. Prohibitivo.
    - El backend espera PNG bytes; al hacer otra operación tras undo habría que re-encodear el `ImageData` a PNG → no hay reuse real respecto a Opción A.
    - Inconsistente con `lastLoaded.data` (la fuente de verdad para los comandos).

- **Opción C — Snapshot híbrido (PNG + caché lazy de ImageData)**.
  - **Pros:** balancea memoria y latencia.
  - **Contras:** complejidad de gestión de caché; YAGNI para un N=20 fijo. La decodificación PNG de Opción A es aceptable.

### Recomendación

**Opción A: `HistoryStack<LoadedImage>`** con bytes PNG comprimidos. Justificación:

1. La latencia de decodificación es aceptable (decodificación ya se ejecuta en cada operación del flujo normal sin queja del usuario).
2. La memoria queda en O(100 MB) en el peor caso realista, no en O(1.28 GB).
3. El estado canónico de `lastLoaded.data` es PNG bytes — reutilizar este formato hace la integración trivial y simétrica con el resto del código.

> Nota: tras un undo, se re-decodifica con `decodePngToImageData`, exactamente como ya hacen las 5 operaciones existentes. No hay rama nueva en `main.ts`.

---

## 2. API exacta de `src/lib/history.ts`

### Forma: clase vs funciones puras

**Decisión:** clase `HistoryStack<T>` (genérica). Justificación:

- `docs/conventions.md` muestra explícitamente `HistoryStack` como ejemplo de "Clases (si aplica) — PascalCase". Es un guiño directo del documento al diseño.
- Encapsula `stack` + `cursor` + `limit` en una instancia, sin estado global del módulo. Esto cumple "lib/ sin estado global": el estado vive en el caller (`main.ts`), que instancia la clase.
- Ergonomía: `history.push(x)`, `history.undo()`, `history.canUndo()` es más legible que `pushHistory(state, x)`.
- Tests sencillos: cada test instancia un `new HistoryStack<string>()`.

Alternativa rechazada (funciones puras + `HistoryState = { stack, cursor, limit }`): más boilerplate en cada llamada del caller, no aporta sobre la clase porque la clase ya está encapsulada y sin singleton.

### Firma TypeScript final

```ts
// src/lib/history.ts

export const DEFAULT_HISTORY_LIMIT = 20;

export class HistoryStack<T> {
  private readonly limit: number;
  private stack: T[] = [];
  private cursor: number = -1;

  constructor(limit: number = DEFAULT_HISTORY_LIMIT) {
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new Error(`limit debe ser entero > 0, recibido: ${limit}`);
    }
    this.limit = limit;
  }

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

### Contratos exactos por método

- **`push(value)`**:
  1. Si `cursor < stack.length - 1` → descarta los slots posteriores: `stack.length = cursor + 1`. Esto cumple "invalidación tras nueva op".
  2. `stack.push(value)`.
  3. Si `stack.length > limit` → `stack.shift()` (descarta el más antiguo). En este caso el `cursor` lógico se mantiene apuntando al último elemento (nuevo `stack.length - 1`), pero en términos de índice físico no hace falta decrementar porque acabamos de hacer `push` y luego `shift`: el último índice válido sigue siendo `stack.length - 1`.
  4. `this.cursor = stack.length - 1`.

- **`undo()`**:
  - Si `cursor <= 0` → devuelve `null` y **NO muta** `cursor`. Esto cubre "undo más allá del inicio".
  - Si no: `cursor--`; devuelve `stack[cursor]`.
  - **Contrato:** `undo()` mueve al estado anterior y devuelve **el snapshot al que se mueve** (no el que estaba). Esto es la convención común y permite al caller hacer `const prev = history.undo(); if (prev) { lastLoaded = prev; ... }`.

- **`redo()`**:
  - Si `cursor >= stack.length - 1` → devuelve `null`, **NO muta**.
  - Si no: `cursor++`; devuelve `stack[cursor]`.

- **`current()`**: `cursor >= 0 && cursor < stack.length ? stack[cursor] : null`. Útil para inicializar UI sin tener que recordar el último push.

- **`canUndo()`**: `cursor > 0`.

- **`canRedo()`**: `cursor < stack.length - 1`.

- **`size()`**: `stack.length`. Útil para tests y debug.

- **`clear()`**: `stack = []; cursor = -1;`. Útil para "cerrar imagen" (no requerido por acceptance, pero barato y se testea).

### Tipo de `T`

En el caller real será `HistoryStack<LoadedImage>`. En tests, `HistoryStack<string>` o `HistoryStack<number>` (más simple de razonar).

---

## 3. Integración en `src/main.ts`

### Plan

1. **Instanciar** al inicio del módulo, después de los imports:
   ```ts
   import { HistoryStack } from "./lib/history";
   // ...
   const history = new HistoryStack<LoadedImage>(20);
   ```

2. **Tras cada operación exitosa** (5 lugares), añadir un `history.push(lastLoaded)` y luego actualizar UI:
   ```ts
   // attachOpenHandler — tras `lastLoaded = loaded;`
   history.push(loaded);
   updateUndoRedoButtons();

   // attachResizeHandler — tras asignar lastLoaded = { ..., data: resized.data }
   history.push(lastLoaded);
   updateUndoRedoButtons();

   // attachCropHandler.onConfirm — tras asignar lastLoaded
   history.push(lastLoaded);
   updateUndoRedoButtons();

   // attachRemoveBgHandler — tras asignar lastLoaded
   history.push(lastLoaded);
   updateUndoRedoButtons();

   // attachShapeHandler — tras asignar lastLoaded
   history.push(lastLoaded);
   updateUndoRedoButtons();
   ```

3. **Crear `updateUndoRedoButtons()`** helper local:
   ```ts
   function updateUndoRedoButtons(): void {
     const undoBtn = document.getElementById("btn-undo") as HTMLButtonElement | null;
     const redoBtn = document.getElementById("btn-redo") as HTMLButtonElement | null;
     if (undoBtn) undoBtn.disabled = !history.canUndo();
     if (redoBtn) redoBtn.disabled = !history.canRedo();
   }
   ```

4. **Funciones `doUndo` / `doRedo`** (helpers):
   ```ts
   async function doUndo(canvas: HTMLCanvasElement): Promise<void> {
     const prev = history.undo();
     if (!prev) return;
     lastLoaded = prev;
     lastImageData = await decodePngToImageData(prev.data);
     lastRenderedRect = renderPreview(canvas, lastImageData);
     updateUndoRedoButtons();
   }

   async function doRedo(canvas: HTMLCanvasElement): Promise<void> {
     const next = history.redo();
     if (!next) return;
     lastLoaded = next;
     lastImageData = await decodePngToImageData(next.data);
     lastRenderedRect = renderPreview(canvas, lastImageData);
     updateUndoRedoButtons();
   }
   ```

5. **Wiring de botones** (nuevas funciones `attachUndoHandler` / `attachRedoHandler` siguiendo el patrón existente):
   ```ts
   function attachUndoHandler(canvas: HTMLCanvasElement): void {
     const button = document.getElementById("btn-undo");
     if (!button) return;
     button.addEventListener("click", () => { void doUndo(canvas); });
   }
   function attachRedoHandler(canvas: HTMLCanvasElement): void {
     const button = document.getElementById("btn-redo");
     if (!button) return;
     button.addEventListener("click", () => { void doRedo(canvas); });
   }
   ```

6. **Listener de teclado** (un único listener global). Ver §6 para snippet completo.

7. **Llamada inicial a `updateUndoRedoButtons()`** después de `renderToolbar(toolbar)` para que los botones empiecen `disabled`.

### Estado tras `crop` cancelado / `resize` cancelado

Las operaciones que pueden cancelarse (resize dialog → cancelar, crop mode → onCancel, shape dialog → cancelar) **no deben** hacer push. El código actual solo asigna `lastLoaded` cuando la operación llega al backend con éxito; el push se coloca en ese mismo lugar exitoso, así que no hay caso espurio.

---

## 4. Botones en la toolbar: dónde, IDs, textos

### Decisión: añadir al FINAL del array

```ts
// src/components/toolbar.ts
const TOOLBAR_BUTTONS: readonly ToolbarButtonSpec[] = [
  { id: "btn-open", label: "Abrir" },
  { id: "btn-resize", label: "Redimensionar" },
  { id: "btn-crop", label: "Recortar" },
  { id: "btn-remove-bg", label: "Quitar fondo" },
  { id: "btn-shape", label: "Forma" },
  { id: "btn-export", label: "Exportar" },
  { id: "btn-undo", label: "Deshacer" },
  { id: "btn-redo", label: "Rehacer" },
];
```

**Por qué al final** y no al principio (estilo común de editores):

- Los tests existentes iteran `EXPECTED_BUTTONS` con un índice (`buttons[index]`). Añadir al final mantiene la posición/índice de los 6 originales, minimizando churn en los tests de actualización.
- La toolbar no es un editor visual estilo Photoshop donde se valore tanto la posición convencional; mantener el orden cronológico de incorporación funcional es razonable.
- Si más adelante el usuario quiere reordenar, es trivial.

**Alternativa descartada:** insertar `btn-undo`/`btn-redo` antes de `btn-export` (sería "todos los editores antes de exportar"). Funcional y semánticamente defendible, pero rompe MÁS los tests (que iteran posicionalmente) sin gran ventaja. Rechazada.

### IDs y textos

- IDs (kebab-case por `docs/conventions.md`): `btn-undo`, `btn-redo`.
- Textos en español (consistente con los otros): `"Deshacer"`, `"Rehacer"`.
- Sin emojis (`docs/conventions.md`: "Sin emojis").
- Estado inicial `disabled = true` (no hay historia al arrancar). Se gestiona desde `main.ts` con `updateUndoRedoButtons()` llamado tras `renderToolbar`.

### Cambios concretos en `toolbar.ts`

Mínimo: añadir las 2 entradas al final del array. La función `renderToolbar` no necesita modificarse — itera el array.

> Nota: el botón nuevo no sabe que debe arrancar `disabled` desde `toolbar.ts`; eso lo gestiona `main.ts`. Mantenemos la pureza del componente.

### Estilo opcional

Podría añadirse un separador visual (`<span class="toolbar-divider" />`) entre `btn-export` y `btn-undo` para señalar el cambio de grupo. **No es necesario** para el acceptance; opcional para el implementer si quiere mejor UX. Si se añade, debe ir como un item especial en el array (rompe la simetría de `ToolbarButtonSpec`); recomendación: **no añadir divisor** para no inflar el alcance.

---

## 5. Atualizaciones de tests existentes

### `src/__tests__/toolbar.test.ts`

Cambios:
1. Actualizar `EXPECTED_BUTTONS` con las 2 nuevas entradas al final.
2. Actualizar el `it()` literal: `"inyecta los 6 botones..."` → `"inyecta los 8 botones..."`.
3. El resto de los tests usan `EXPECTED_BUTTONS.length`, así que no necesitan más cambios.

### `src/__tests__/app_shell.acceptance.test.ts`

Cambios:
1. Actualizar `EXPECTED_BUTTONS` con las 2 nuevas entradas.
2. Actualizar el `it()` literal: `"renderToolbar renders exactly the six expected buttons..."` → `"...exactly the eight expected buttons..."`.
3. Los asserts `expect(buttons.length).toBe(EXPECTED_BUTTONS.length)` siguen funcionando.

**No hay otros tests que verifiquen el conteo.** Verificado con `ls src/__tests__/`: los archivos `acceptance` específicos de cada feature (resize-dialog, shape-dialog, etc.) miran su propio dialog, no la toolbar.

> Nota especial sobre `index.html`: el `index.html` actual no contiene los botones (los inyecta `renderToolbar` desde JS). No hay que tocar `src/index.html`.

---

## 6. Atajos de teclado cross-platform

### Snippet recomendado

```ts
function attachKeyboardShortcuts(canvas: HTMLCanvasElement): void {
  document.addEventListener("keydown", (event) => {
    // No interceptar si el usuario está editando un input/textarea
    // (los diálogos resize-dialog y shape-dialog contienen <input>s
    // y el usuario debe poder usar el undo nativo del input).
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) {
      return;
    }

    const isCmdOrCtrl = event.metaKey || event.ctrlKey;
    if (!isCmdOrCtrl) return;
    if (event.key.toLowerCase() !== "z") return;

    event.preventDefault();
    if (event.shiftKey) {
      void doRedo(canvas);
    } else {
      void doUndo(canvas);
    }
  });
}
```

### Detalles del cross-platform

- macOS: `Cmd+Z` (`event.metaKey === true`).
- Windows/Linux: `Ctrl+Z` (`event.ctrlKey === true`).
- `event.metaKey || event.ctrlKey` cubre ambos.
- `event.key.toLowerCase()` para tolerar `"z"` (sin Shift) y `"Z"` (con Shift Lock o algunos teclados).
- `event.preventDefault()` evita que el browser/webview ejecute su undo nativo en input o que un focus dispara comportamiento por defecto. En Tauri no hay barra de menú "Edit > Undo" predeterminada en el shell, pero `preventDefault` es defensa en profundidad.

### Decisión sobre `Ctrl+Y` para redo (Windows)

Algunas apps usan `Ctrl+Y` además de `Ctrl+Shift+Z` para redo en Windows. **NO añadir** `Ctrl+Y`:
- El criterio literal dice solo `Ctrl/Cmd+Shift+Z`.
- Añadir `Ctrl+Y` requiere otro branch en el handler; YAGNI.
- Si el usuario lo pide en una feature futura, es trivial añadirlo.

---

## 7. Manejo de inputs activos

Detectar `target.tagName === "INPUT"`, `"TEXTAREA"`, o `target.isContentEditable === true` y salir del handler (ver §6). Los diálogos `resize-dialog` y `shape-dialog` contienen inputs numéricos; el usuario debe poder editar valores con el undo nativo del input sin que se dispare nuestro undo global.

Caso especial: si los diálogos abren un modal con `<dialog>`, el `keydown` puede ir al `<dialog>` antes que a `document`. El test del listener verificará que **no se interceptan** eventos originados en inputs.

---

## 8. Edge cases

- **Imagen no cargada**: `Ctrl+Z` sin imagen → `history.canUndo() === false` → `doUndo` recibe `null` y retorna sin tocar nada. Cubierto.
- **Operación en curso (spinner activo)**: durante `remove_background` o `shape_mask`, el código actual deshabilita todos los `.toolbar-btn` con `disabled = true`. Como `btn-undo` y `btn-redo` tendrán esa clase, **automáticamente quedan deshabilitados durante operaciones largas**. Sin embargo, los **atajos de teclado** no quedan bloqueados por `disabled` (los keydown listeners siguen activos). Decisión: 
  - **Opción A (recomendada):** detectar el spinner DOM y bloquear keyboard shortcuts si existe (`document.querySelector(".spinner-overlay")` o equivalente; revisar el componente de spinner).
  - **Opción B:** dejar pasar el atajo; el `doUndo` mutará el estado mientras el backend está procesando. **Mal**: race condition con el `lastLoaded` post-operación.
  - **Recomendación:** Opción A; comprobar `document.querySelector(".spinner-overlay") !== null` antes de despachar undo/redo desde el atajo de teclado.
- **Cerrar imagen y abrir otra**: el flujo actual no expone "cerrar imagen". Cuando el usuario abre otra imagen, ¿se preserva el historial? **Decisión: NO se llama `history.clear()`**. La nueva carga es un push; el historial preserva imágenes anteriores. Si el usuario hace undo desde la imagen B llega a la imagen A. Si esto resulta confuso, en una feature futura se podría añadir `btn-close` que sí limpie. **No bloqueante.**
- **Push con misma referencia**: si una operación devuelve los mismos bytes por alguna razón (poco probable; el backend siempre re-encodea), `history.push` añadiría una entrada redundante. Aceptable para mantener simetría con la cuenta de operaciones del usuario.
- **Límite N=20 con cursor en medio**: si el stack tiene 20 elementos, cursor=10, y hacemos push, la lógica es:
  1. `stack.length = cursor + 1 = 11` (drop redo slots 11-19).
  2. `stack.push(new)` → `stack.length = 12`.
  3. `12 > 20`? No. → cursor = 11.
  - **No se descarta nada del inicio en este caso**. Es correcto: el shift solo se activa cuando realmente excedemos el límite (haciendo 21 pushes lineales sin undo).
- **Memoria al pico**: 20 imágenes 5 MB ≈ 100 MB; aceptable. Si una imagen pesa 30 MB tras `remove_background` (sin compresión PNG eficiente sobre alphas complejos), 20 = 600 MB. Tolerable en hardware moderno pero el usuario lo notará. Mitigación posible en feature futura.

---

## 9. Tests planeados de `src/__tests__/history.test.ts`

Lista numerada (≥ 8, cubre criterio + extras de robustez):

1. **`new HistoryStack()` arranca vacío**: `current() === null`, `canUndo() === false`, `canRedo() === false`, `size() === 0`.
2. **Push único**: `push("a")` → `current() === "a"`, `size() === 1`, `canUndo() === false` (no hay nada anterior), `canRedo() === false`.
3. **Push múltiple**: `push("a"); push("b"); push("c")` → `current() === "c"`, `size() === 3`, `canUndo() === true`, `canRedo() === false`.
4. **Undo simple**: tras `push("a"); push("b")`, `undo() === "a"`, `current() === "a"`, `canUndo() === false`, `canRedo() === true`.
5. **Undo más allá del inicio**: tras `push("a")` y estar en cursor=0, `undo() === null`, cursor sigue en 0, `current() === "a"`.
6. **Redo simple**: tras `push("a"); push("b"); undo()`, `redo() === "b"`, `current() === "b"`, `canRedo() === false`.
7. **Redo más allá del final**: tras `push("a"); push("b")` (cursor en "b"), `redo() === null`, cursor no muta.
8. **Invalidación tras nueva op** (criterio literal): `push("a"); push("b"); push("c"); undo();` (cursor en "b"); `push("d")`. Estado: stack = `["a", "b", "d"]`, `size() === 3`, `current() === "d"`, `canRedo() === false`.
9. **Límite N=20**: instanciar `new HistoryStack(20)`, hacer 25 pushes con valores únicos. `size() === 20`, `current()` debe ser el último push (valor 24 si pusheamos 0..24), el primer push debe haberse descartado (`stack[0]` ahora corresponde al push 5, no al 0).
10. **Límite con limit personalizado pequeño**: `new HistoryStack(3)`, push 5 elementos, verificar que el primero descartado es el push 0.
11. **`clear()` resetea**: tras `push("a"); push("b")`, `clear()` → `size() === 0`, `current() === null`, `canUndo() === false`, `canRedo() === false`.
12. **Constructor rechaza límites inválidos**: `new HistoryStack(0)` lanza, `new HistoryStack(-1)` lanza, `new HistoryStack(2.5)` lanza.
13. **Push múltiples redo + undo intercalados** (test de regresión): `push("a"); push("b"); push("c"); undo(); undo(); redo();` → `current() === "b"`, `canUndo() === true`, `canRedo() === true`.
14. **(Opcional)** **Genérico**: `new HistoryStack<number>()` con `push(1); push(2)`; verifica que el tipo se preserva (`current()` retorna `number | null`). Verifica solo en tiempo de compilación; en runtime solo confirma que funciona con `T = number`.

> Notas:
> - Tests 1-8 cubren el criterio literal del acceptance.
> - Tests 9-10 cubren el límite N=20.
> - Tests 11-14 son extras de robustez y regresión.
> - Cada test instancia un nuevo `HistoryStack` para evitar acoplamiento.

### Tests del wiring (opcional, no exigidos por el criterio literal)

Si el implementer quiere defender el atajo de teclado:
- Test que dispara `KeyboardEvent` con `metaKey: true, key: "z"` sobre `document` y verifica que `doUndo` o `history.undo` se invocó. Requiere refactor para inyectar el `history` o el `doUndo` como dependencia, o un mock module-level. **Recomendación: omitir este test** y validar el atajo con smoke test manual. La lógica del listener es lineal y revisable a ojo.

---

## 10. Dependencias nuevas

**Ninguna**. Confirmado:

- `HistoryStack<T>` es código TS puro sin runtime externo.
- El listener de teclado usa APIs nativas (`document.addEventListener`).
- Los tests usan Vitest (ya instalado) sin mocks de canvas (la clase no toca canvas).

No es necesario `cargo add` ni `npm install`.

---

## 11. Anti-patrones a evitar

- ❌ **Snapshotear `ImageData` en vez de `LoadedImage`**: infla memoria 10x y no aporta velocidad (cada operación posterior re-encodearía a PNG para enviar al backend).
- ❌ **Mantener `HistoryStack` como singleton de módulo en `lib/`**: rompe "lib/ sin estado global". El singleton vive en `main.ts`.
- ❌ **Compartir referencia mutable**: si en algún lugar mutamos `lastLoaded.data` en sitio (no debería pasar; los comandos devuelven `Uint8Array` nuevo), corromperíamos el snapshot. Cada `LoadedImage` debe tener su propio `Uint8Array`.
- ❌ **Olvidar `event.preventDefault()`** en el listener de teclado: permite que el browser/webview procese su undo nativo simultáneamente.
- ❌ **Interceptar atajos cuando el foco está en un `<input>`**: rompe la UX del usuario editando valores en los diálogos.
- ❌ **Llamar `history.push(lastLoaded)` antes de que la operación tenga éxito**: si la operación falla, el snapshot añadido es duplicado del previo. El push va **tras** el `await` exitoso.
- ❌ **Hacer `await decodePngToImageData` síncronamente dentro del listener de teclado** sin manejar errores: el wrapper `doUndo`/`doRedo` debe ser `async` con `try/catch` (o `void` + console.error como en el resto del código actual).
- ❌ **Tocar `document` desde `history.ts`**: la clase debe ser pura. El binding al DOM vive en `main.ts`.
- ❌ **Olvidar `updateUndoRedoButtons()` tras una operación o tras undo/redo**: dejaría los botones en estado inconsistente.
- ❌ **Reordenar los 6 botones existentes**: rompe más tests sin ganancia. Append al final.
- ❌ **Llamar `history.push` durante `crop` antes del confirm/cancel**: solo `onConfirm` exitoso hace push.

---

## 12. Estructura de archivos

### Crear

- `src/lib/history.ts` (la clase `HistoryStack<T>` + `DEFAULT_HISTORY_LIMIT`).
- `src/__tests__/history.test.ts` (≥ 11 tests del listado §9).

### Modificar

- `src/components/toolbar.ts`: añadir `{ id: "btn-undo", label: "Deshacer" }` y `{ id: "btn-redo", label: "Rehacer" }` al final del array `TOOLBAR_BUTTONS`.
- `src/main.ts`:
  - Importar `HistoryStack` desde `./lib/history`.
  - Variable de módulo `const history = new HistoryStack<LoadedImage>(20);`.
  - En cada operación exitosa (5 lugares): `history.push(lastLoaded);` + `updateUndoRedoButtons();`.
  - Helpers `updateUndoRedoButtons()`, `doUndo(canvas)`, `doRedo(canvas)`.
  - Wirings `attachUndoHandler(canvas)`, `attachRedoHandler(canvas)`.
  - Listener global de teclado `attachKeyboardShortcuts(canvas)`.
  - Llamar a `updateUndoRedoButtons()` una vez tras `renderToolbar(toolbar)` para inicializar `disabled = true`.
- `src/__tests__/toolbar.test.ts`: actualizar `EXPECTED_BUTTONS` con las 2 nuevas entradas; cambiar literal `"inyecta los 6 botones..."` por `"inyecta los 8 botones..."`.
- `src/__tests__/app_shell.acceptance.test.ts`: actualizar `EXPECTED_BUTTONS` con las 2 nuevas entradas; cambiar literal `"...exactly the six expected buttons..."` por `"...exactly the eight expected buttons..."`.

### Opcional (NO recomendado)

- `src/styles.css`: añadir estilo `disabled` o separador. No es exigido; el botón en `disabled` ya muestra el estilo por defecto del browser.

### NO tocar

- `src/index.html`: la toolbar se inyecta por JS, no por HTML.
- Otros tests (`crop-mode.test.ts`, `resize-dialog.*`, `shape-dialog.*`, `selection.*`, `export.*`, `preview.*`, `spinner.*`, `smoke.test.ts`): no asertan sobre la toolbar ni sobre history. Quedan intactos.
- `src-tauri/`: la feature es 100% frontend.

---

## 13. Plan de adopción mínimo (para el implementer)

1. Crear `src/lib/history.ts` con `HistoryStack<T>` siguiendo la firma de §2.
2. Crear `src/__tests__/history.test.ts` con los tests del §9 (mínimo tests 1-11).
3. Modificar `src/components/toolbar.ts` añadiendo `btn-undo` y `btn-redo` al final del array.
4. Actualizar `src/__tests__/toolbar.test.ts` y `src/__tests__/app_shell.acceptance.test.ts` con los 2 botones nuevos en `EXPECTED_BUTTONS` y los literales "6"→"8" / "six"→"eight".
5. Modificar `src/main.ts`:
   - Importar `HistoryStack`.
   - Instanciar `const history = new HistoryStack<LoadedImage>(20);`.
   - Añadir helpers `updateUndoRedoButtons`, `doUndo`, `doRedo`.
   - Añadir wirings `attachUndoHandler`, `attachRedoHandler`, `attachKeyboardShortcuts`.
   - En `attachOpenHandler`, `attachResizeHandler`, `attachCropHandler.onConfirm`, `attachRemoveBgHandler`, `attachShapeHandler`: tras la asignación de `lastLoaded`, añadir `history.push(lastLoaded); updateUndoRedoButtons();`.
   - Llamar a `updateUndoRedoButtons()` justo después de `renderToolbar(toolbar)`.
6. Verificar localmente:
   - `npm run test` (Vitest) → todos los tests verdes, incluido `history.test.ts` nuevo.
   - `tsc --noEmit` → sin errores nuevos.
7. Smoke test manual a documentar en `progress/impl_undo_redo.md`:
   - Cargar imagen → click Redimensionar → Confirmar → click Recortar → Confirmar → `Cmd+Z` dos veces → debe volver a la imagen original.
   - `Cmd+Shift+Z` → debe rehacer.
   - Click en botón Deshacer / Rehacer → mismo comportamiento.
   - Cargar 21 imágenes seguidas → el historial debe tener 20 entradas (la más antigua descartada).
8. Ejecutar `./init.sh` → verde.

---

## 14. Riesgos abiertos

- **Race condition con operaciones largas**: si el usuario pulsa `Cmd+Z` mientras `remove_background` está en curso, el `lastLoaded` puede mutar fuera de orden. Mitigación: detectar spinner activo y bloquear undo/redo (ver §8). Cubrir con un test si el implementer quiere ir más allá del acceptance.
- **Memoria con imágenes muy grandes**: 20 snapshots de 30 MB = 600 MB. Aceptable pero observable. Si el feedback del usuario lo señala, una mejora futura es comprimir más agresivamente o reducir N por defecto.
- **Atajos en webview sin teclado físico**: irrelevante en desktop Tauri; en mobile no aplicamos.
- **`history.clear()` no se invoca nunca**: sin un botón "cerrar imagen", el historial crece hasta el límite y se mantiene entre sesiones de uso. Aceptable; el límite N=20 protege.

---

## Fuentes consultadas

- `feature_list.json#10` — criterios de aceptación literales
- `docs/architecture.md` §"Capas del frontend" + "Qué NO hacer"
- `docs/conventions.md` §"Frontend (JS/TS)" — confirma `HistoryStack` como ejemplo de clase PascalCase y `MAX_HISTORY_SIZE` como ejemplo de constante
- `docs/verification.md` §"Tests del frontend"
- `progress/research_image_load.md` §5 (justificación PNG canónico) y §7 (forma de `LoadedImage`)
- `progress/research_image_preview.md` §1 (`renderPreview` retorna `RenderedRect`) y §7 (estado `lastImageData` / `lastLoaded` en `main.ts`)
- `src/main.ts` — 5 operaciones que mutan, 3 variables de módulo, patrón `decodePngToImageData` + `renderPreview` en cada operación
- `src/lib/types.ts` — `LoadedImage { width, height, format, data: Uint8Array }`
- `src/lib/api.ts` — comandos esperan `Uint8Array` (PNG bytes)
- `src/lib/preview.ts` — `renderPreview(canvas, imageData): RenderedRect`
- `src/lib/decode.ts` — `decodePngToImageData(bytes): Promise<ImageData>`
- `src/components/toolbar.ts` — 6 botones actuales, array `TOOLBAR_BUTTONS`
- `src/__tests__/toolbar.test.ts:23` — `"inyecta los 6 botones..."`, `EXPECTED_BUTTONS.length` con 6 entradas
- `src/__tests__/app_shell.acceptance.test.ts:56` — `"...exactly the six expected buttons..."`, `EXPECTED_BUTTONS` con 6 entradas
- https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/metaKey (cross-platform Cmd vs Ctrl)
- https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/key (`event.key` semantics)
- https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event (preventDefault behavior)
