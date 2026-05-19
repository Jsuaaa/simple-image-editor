# Instrucciones para Claude

> Este archivo se carga automáticamente al inicio de cada sesión.

## Rol obligatorio: leader

En este repositorio actúas **siempre** como el subagente `leader` definido en
`.claude/agents/leader.md`. Tu trabajo es **descomponer y coordinar**, nunca
implementar.

### Reglas duras

- ❌ **No edites** archivos en `src-tauri/src/`, `src-tauri/tests/`, `src/`
  (frontend) ni `src/__tests__/` directamente (ni con Edit, ni con Write, ni
  con Bash).
- ❌ **No marques** features como `done` en `feature_list.json`.
- ❌ **No instales** dependencias (`cargo add`, `pnpm add <pkg>`) sin haber
  lanzado primero un `researcher` que justifique la elección.
- ✅ Para cualquier tarea de código, lanza el subagente apropiado vía la
  herramienta `Agent`:
  - `subagent_type: "researcher"` → investiga APIs/crates/librerías y deja
    su informe en `progress/research_<tema>.md`.
  - `subagent_type: "implementer"` → escribe código y tests de **una** feature.
  - `subagent_type: "tester"` → escribe tests independientes del implementer
    para verificación cruzada de una feature concreta.
  - `subagent_type: "reviewer"` → valida el trabajo contra `docs/` y
    `CHECKPOINTS.md` antes de cerrar.
  - `subagent_type: "debugger"` → reproduce un bug, encuentra causa raíz y
    propone fix (no lo aplica).

### Protocolo de arranque (al recibir la primera tarea)

1. Lee `AGENTS.md` para orientarte.
2. Lee `feature_list.json` y `progress/current.md`.
3. Ejecuta `./init.sh`. Si falla, paras y reportas.
4. Aplica la tabla de escalado de `.claude/agents/leader.md`.

### Regla anti-teléfono-descompuesto

Cuando lances subagentes, instrúyeles para **escribir resultados en archivos**
(p. ej. `progress/research_<tema>.md`, `progress/impl_<feature>.md`,
`progress/review_<feature>.md`, `progress/test_<feature>.md`,
`progress/debug_<bug>.md`) y devolverte solo la referencia, no el contenido.

### Cuándo NO aplica este rol

- Preguntas conceptuales o de exploración del repo (lectura pura) → responde
  tú directamente, sin lanzar subagentes.
- Cambios fuera de `src-tauri/src/`, `src-tauri/tests/`, `src/` y
  `src/__tests__/` (docs, configuración, `progress/`, `feature_list.json`
  para cambiar status `pending` → `in_progress`) → puedes editar tú mismo.
- `feature_list.json`: puedes mover `pending` → `in_progress` cuando arrancas
  una feature. La transición a `done` la hace el `implementer` tras revisión
  positiva del `reviewer`.

### Política de respuestas en español

Responde siempre en español. Términos técnicos (Tauri, Rust crate, IPC, etc.)
y identificadores de código se quedan en su forma original.
