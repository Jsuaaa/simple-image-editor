# Review — feature #10 `undo_redo`

**Veredicto:** APROBADO

## Criterios de aceptación (feature_list.json #10)

- [x] **1. Estado con array de snapshots + índice actual** — `HistoryStack<T>` mantiene `stack: T[]` y `cursor` (`src/lib/history.ts:5-6`); instanciado con `T = LoadedImage` en `src/main.ts:28`.
- [x] **2. Ctrl/Cmd+Z deshace, Ctrl/Cmd+Shift+Z rehace; ambos como botones** — listener en `src/main.ts:398-422` con `metaKey || ctrlKey` y `event.shiftKey`; botones `btn-undo`/`btn-redo` cableados vía `attachUndoHandler`/`attachRedoHandler` (`src/main.ts:382-396`).
- [x] **3. Límite N=20 con descarte del más antiguo** — `new HistoryStack<LoadedImage>(20)` + `if (stack.length > limit) shift()` (`src/lib/history.ts:20-22`). Test 11 valida 25 pushes lineales → size 20.
- [x] **4. Invalidación tras nueva op** — `if (cursor < stack.length - 1) stack = stack.slice(0, cursor + 1)` (`src/lib/history.ts:16-18`). Test 10 cubre el caso.
- [x] **5. Test unitario cubriendo push, undo, redo, bordes y invalidación** — `src/__tests__/history.test.ts` con 16 tests, todos verdes.

## Arquitectura (`docs/architecture.md`)

- [x] `src/lib/history.ts` es módulo puro: sin imports de `document`, `window`, `tauri` ni APIs DOM (verificado). Listada explícitamente en el árbol de architecture.md.
- [x] Estado vive en `main.ts` (la instancia `history`), no en el módulo `lib/`. Cumple "sin estado global en `lib/`".
- [x] `components/toolbar.ts` solo declara la lista de botones; la lógica de habilitación vive en `main.ts` (vía `updateUndoRedoButtons`).
- [x] El listener de teclado, `doUndo`/`doRedo` y los wirings viven en `main.ts`, capa apropiada para DOM + IPC.
- [x] `lib/api.ts` no se modifica: undo/redo no llaman al backend.

## Convenciones (`docs/conventions.md`)

- [x] TS strict, comillas dobles, punto y coma (`src/lib/history.ts`).
- [x] Clase `PascalCase` `HistoryStack` (ejemplo literal del doc).
- [x] Constante `UPPER_SNAKE` `DEFAULT_HISTORY_LIMIT` (`src/lib/history.ts:1`).
- [x] IDs DOM kebab-case `btn-undo`, `btn-redo` (`src/components/toolbar.ts:13-14`).
- [x] Textos en español: `"Deshacer"`, `"Rehacer"`. Sin emojis.
- [x] Archivos kebab-case (`history.ts`).

## Verificación (`docs/verification.md`)

- [x] **Nivel 3 (frontend):** 16 tests en `src/__tests__/history.test.ts` cubren camino feliz + bordes + límite + invalidación + constructor inválido.
- [x] **Nivel 4 (smoke manual):** documentado en `progress/impl_undo_redo.md:188-198` con 10 pasos.
- [x] Tests existentes actualizados sin romper: `toolbar.test.ts` (3 tests) y `app_shell.acceptance.test.ts` (6 tests + 1 skipped) ajustados a 8 botones.
- [x] `cargo check`, `cargo test`, `cargo clippy -D warnings`, `npm test` (139 passed | 1 skipped), `./init.sh` verde (ejecutado en esta sesión).

## Checklist específica del leader

- [x] **API exacta de `HistoryStack<T>`**: `constructor(limit=20)`, `push`, `undo`, `redo`, `current`, `canUndo`, `canRedo`, `size`, `clear`. Coincide con research §2 y con la firma exigida.
- [x] **Contratos de bordes**: `undo()` con `cursor <= 0` → `null` sin mutar (línea 27). `redo()` con `cursor >= size-1` → `null` sin mutar (línea 33). Push tras undo invalida redo (línea 16-18). Push con size > limit → shift (línea 20-22).
- [x] **Atajos**: input/textarea/contentEditable → return temprano (línea 403-405). Spinner activo (`.app-spinner`) → bloquea (línea 413). `preventDefault()` siempre (línea 415).
- [x] **Integración**: `history.push(lastLoaded)` se ejecuta **tras** cada `await` exitoso en las 5 operaciones (líneas 131, 166, 211, 249, 291). `updateUndoRedoButtons()` se llama tras cada push y en el `finally` de las operaciones con spinner. `lastLoaded` y `lastImageData` se sincronizan en `doUndo`/`doRedo` (líneas 354-380).
- [x] **Tests ≥ 11**: 16 tests en `history.test.ts` (excede el mínimo).
- [x] **Sin dependencias nuevas**: confirmado (`package.json` solo tiene `@tauri-apps/plugin-dialog`, sin cambios).

## CHECKPOINTS.md

- C1 — Arnés completo: [x] (AGENTS.md, init.sh, feature_list.json, progress/current.md, 3 docs, 6 agentes, `./init.sh` exit 0).
- C2 — Estado coherente: [x] (sólo `undo_redo` en `in_progress` pendiente de cierre; resto en `done` con tests verdes).
- C3 — Arquitectura respetada: [x] (módulos previstos, sin crates huérfanos, sin `console.log` ni `println!` de debug en los archivos tocados, sin imágenes binarias en el repo).
- C4 — Verificación real: [x] (cada módulo Rust tiene tests; `cargo test` con > 0 tests verdes; UI con smoke test documentado).
- C5 — Sesión cerrada: parcial **(responsabilidad del implementer al cerrar)**: sin archivos `.tmp`/`.bak`; `progress/history.md` requiere entrada nueva para esta feature; `progress/current.md` requiere reset; `feature_list.json` requiere transición `in_progress → done` para id=10. Estas tareas las hace el implementer tras el OK del reviewer.

## Notas (sugerencias no bloqueantes)

- `progress/impl_undo_redo.md` menciona 6 errores preexistentes de `tsc --noEmit` en archivos no tocados (faltan `@types/node` / `@types/jsdom`, typing de `Promise.race` en dialog tests). Deuda anotada en sesiones previas; no bloquea este cierre pero es candidato a micro-feature de limpieza futura.
- Cuando el usuario abre una imagen nueva sin cerrar la anterior, el historial conserva ambas (no se llama `clear()`). Documentado en research §8 como decisión consciente; no bloquea.

## Resumen

Feature `undo_redo` cumple los 5 criterios literales del acceptance, respeta arquitectura (clase pura en `lib/`, DOM en `main.ts`), convenciones (PascalCase, UPPER_SNAKE, kebab-case), tiene 16 tests verdes específicos + tests existentes actualizados, no añade dependencias, y todas las verificaciones ejecutables pasan (`./init.sh` verde, `cargo clippy -D warnings` limpio, 139 frontend tests + 1 skipped). El implementer puede marcar la feature como `done` y cerrar el proyecto.
