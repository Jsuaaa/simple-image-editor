# Tester independiente — Feature #10 `undo_redo`

## Alcance

- Feature 100% frontend: solo módulo puro `src/lib/history.ts` (`HistoryStack<T>`).
- No se añaden tests Rust (no hay backend tocado).
- Tests de aceptación escritos sin leer el cuerpo del módulo del implementer
  ni el `progress/impl_undo_redo.md`. Solo se consultó la firma pública
  (constructor + métodos) y `progress/research_undo_redo.md` (contrato).
- Archivo nuevo: `src/__tests__/history.acceptance.test.ts` (separado de
  `src/__tests__/history.test.ts` del implementer).

## Firma pública verificada (extraída sin leer el cuerpo)

```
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

Coincide con el research. **No hay discrepancias de firma**.

## Tests añadidos (26)

Agrupados en describes que mapean 1:1 a los criterios literales del
acceptance criterio #5 ("push, undo, redo, undo más allá del inicio, redo
más allá del final, invalidación tras nueva op") y a los criterios
adicionales (límite N=20, criterios 1-4 a nivel de módulo).

### Criterio "push" (2 tests)
- `stack vacío reporta null/false en todos los accesores`
- `tras un único push, current es ese valor y no se puede undo ni redo`

### Criterio "push múltiple + undo" (3 tests)
- `tres push deja cursor en el último, canUndo true, canRedo false, size 3`
- `primer undo retorna el snapshot anterior y habilita redo`
- `segundo undo retorna el primer valor; canUndo se vuelve false en cursor=0`

### Criterio "undo más allá del inicio" (3 tests)
- `undo en cursor=0 devuelve null y no muta el estado`
- `llamar undo dos veces más allá del inicio sigue devolviendo null sin mutar`
- `undo en stack vacío devuelve null sin lanzar`

### Criterio "redo" (1 test)
- `desde cursor en el primer elemento, redo avanza al siguiente snapshot`

### Criterio "redo más allá del final" (2 tests)
- `redo en el último elemento devuelve null y no muta`
- `varias llamadas a redo en el último elemento siempre devuelven null sin mutar`

### Criterio "invalidación tras nueva op" (3 tests)
- `push después de undo descarta el redo posterior`
- `la cola descartada queda inaccesible: redo tras invalidación devuelve null`
- `tras invalidación el undo recorre solo la historia conservada`

### Criterio "límite N=20" (5 tests)
- `DEFAULT_HISTORY_LIMIT es 20`
- `tras 25 pushes con limit=20, size queda en 20 y current es el último valor`
- `19 undos consecutivos llegan al valor 6 (los primeros 5 se descartaron)`
- `con limit=3, push 1..4 descarta el más antiguo y cursor apunta al último`
- `con limit=3 tras shift, undo recorre solo los valores conservados`

### `clear()` (2 tests)
- `tras varios push y un undo, clear deja el stack en estado inicial`
- `se puede pushear de nuevo tras clear y los pushes anteriores no reaparecen`

### Propiedades de invariantes (5 tests)
- `push tras undo extremo (que devuelve null) sigue añadiendo al final`
- `push + undo + redo restablece el estado simétricamente`
- `size() es siempre la longitud del stack interno (incluye slots accesibles por redo)`
- `size() baja a cursor+1 tras invalidación por push`
- `intercalado push/undo/redo es coherente`

## Resultado de `npm test --silent`

```
Test Files  18 passed (18)
     Tests  165 passed | 1 skipped (166)
```

De los 26 tests añadidos en `history.acceptance.test.ts`, **los 26 pasan**.

```
✓ src/__tests__/history.acceptance.test.ts (26 tests) 6ms
```

Resto del suite continúa verde (incluyendo `history.test.ts` del implementer
con sus 16 tests, lo que cruza-valida que ambos suites convergen en el
mismo contrato).

## Discrepancias detectadas

**Ninguna**. El comportamiento observado coincide con la firma y el contrato
del `progress/research_undo_redo.md`:

- Bordes (`undo` más allá del inicio y `redo` más allá del final) devuelven
  `null` y no mutan, como exige la spec.
- Invalidación tras nueva op descarta la cola; `size()` baja al cursor+1.
- Límite N=20 con `DEFAULT_HISTORY_LIMIT` y shift de la cabecera al
  exceder el límite.
- `current()` retorna `null` con stack vacío.
- `clear()` resetea el estado completo.

## Confirmación de criterios verificables a nivel de módulo

| Criterio del acceptance                                                                                          | Verificable a nivel de `history.ts` | Cubierto en mis tests |
|------------------------------------------------------------------------------------------------------------------|--------------------------------------|-----------------------|
| 1. El estado de la app guarda snapshots + índice actual                                                          | Parcial (la clase lo modela)         | Sí — push + current   |
| 2. `Ctrl/Cmd+Z` deshace, `Ctrl/Cmd+Shift+Z` rehace; botones                                                      | No (vive en `main.ts` + DOM)         | Fuera de alcance      |
| 3. Tras N=20 operaciones se descarta la más antigua                                                              | Sí                                   | Sí — 5 tests          |
| 4. Cada operación nueva tras un undo invalida el historial posterior                                             | Sí                                   | Sí — 3 tests          |
| 5. Test unitario de `src/lib/history.{js|ts}` cubriendo: push, undo, redo, undo más allá del inicio, redo más allá del final, invalidación tras nueva op | Sí | Sí — los 6 escenarios literales |

**Notas:**
- Criterio 2 (atajos de teclado + botones) requiere tests de integración del
  wiring en `src/main.ts` y `src/components/toolbar.ts`. Está fuera del
  alcance de este informe de tester independiente sobre el módulo puro.
  El reviewer debe verificar que el implementer haya cableado el atajo y
  los botones, idealmente con tests separados o smoke test manual
  documentado.
- Criterio 1 está verificado a nivel de modelo (la clase implementa el
  array de snapshots + índice). La parte "estado de la app" requiere que
  `main.ts` instancie y use `HistoryStack<LoadedImage>(20)`; verificable
  por el reviewer leyendo el wiring.

## Recomendación al reviewer

1. La capa de modelo `history.ts` está completa y robusta: 26 tests
   independientes pasan, sin discrepancias.
2. Verificar adicionalmente el wiring en `src/main.ts`:
   - Instancia `new HistoryStack<LoadedImage>(20)`.
   - Cada operación exitosa (`open`, `resize`, `crop`, `remove_bg`,
     `shape`) hace `history.push(lastLoaded)`.
   - Atajos `Cmd/Ctrl+Z` y `Cmd/Ctrl+Shift+Z` registrados.
   - Botones `btn-undo` / `btn-redo` presentes en la toolbar.
3. No se identifica ambigüedad en la spec del criterio #5: los 6
   escenarios listados están todos cubiertos con tests independientes.
