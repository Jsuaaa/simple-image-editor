# CHECKPOINTS — Evaluación del estado final

> En sistemas multi-agente no se evalúa el camino, se evalúa el destino.
> Estos son los checkpoints objetivos que un juez (humano o IA) puede usar
> para decidir si el proyecto está sano.

## C1 — El arnés está completo

- [ ] Existen los 4 archivos base: `AGENTS.md`, `init.sh`, `feature_list.json`,
      `progress/current.md`.
- [ ] Existen los 3 docs: `docs/architecture.md`, `docs/conventions.md`,
      `docs/verification.md`.
- [ ] Existen los 6 agentes en `.claude/agents/`: `leader.md`, `implementer.md`,
      `reviewer.md`, `researcher.md`, `tester.md`, `debugger.md`.
- [ ] `./init.sh` termina con exit code 0.

## C2 — El estado es coherente

- [ ] Como mucho una feature en `in_progress` en `feature_list.json`.
- [ ] Toda feature `done` tiene tests asociados que pasan.
- [ ] `progress/current.md` está vacío o describe la sesión activa
      (no contiene basura de sesiones anteriores).
- [ ] Ninguna feature `done` está bloqueada por otra `pending` que era
      prerrequisito (orden coherente de IDs).

## C3 — El código respeta la arquitectura

- [ ] `src-tauri/src/` solo contiene los módulos previstos en `docs/architecture.md`.
- [ ] `src/` (frontend) respeta la separación entre vista, estado y llamadas
      a comandos Tauri descrita en `docs/architecture.md`.
- [ ] Las dependencias en `src-tauri/Cargo.toml` y `package.json` están justificadas
      en una feature de `feature_list.json` (no hay crates/paquetes huérfanos).
- [ ] No hay `println!`/`dbg!`/`console.log` de debug, ni `TODO`/`FIXME` sin
      contexto en commit message o `progress/`.
- [ ] No hay archivos binarios de imagen (`*.png`, `*.jpg`, `*.webp`) como
      fixtures dentro del repo salvo los explícitamente listados en
      `docs/verification.md`.

## C4 — La verificación es real

- [ ] Cada módulo de `src-tauri/src/` tiene al menos un test (`#[cfg(test)]` o
      en `src-tauri/tests/`).
- [ ] Los tests de Rust que tocan filesystem usan `tempfile::TempDir`, no rutas
      hardcodeadas en `/tmp`.
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` termina verde con > 0 tests.
- [ ] Las features de UI tienen al menos un smoke test (manual documentado o
      automatizado) ejecutable con un comando.

## C5 — La sesión se cerró bien

- [ ] No hay archivos sin trackear sospechosos (`*.tmp`, `target/` fuera de
      `.gitignore`, `node_modules/` fuera de `.gitignore`, `*.png` o `*.jpg`
      en raíz).
- [ ] `progress/history.md` tiene una entrada por la última sesión.
- [ ] La última feature trabajada está reflejada en su estado correcto
      (`done`, `blocked` o vuelta a `pending` si se abandonó).
- [ ] `progress/current.md` está reseteado a su plantilla.

## C6 — Estado final de la UI (React + Tailwind)

> Aplicable desde la feature `react_ui_revamp` (id 11) en adelante.

- [ ] `src/main.tsx` monta `<App/>` en `#root`; `src/index.html` solo
      contiene `<div id="root">` + `<script src="./main.tsx">`.
- [ ] El layout Pro renderiza: `Titlebar` + `Toolbar` + `ToolRail` +
      `Canvas` (o `EmptyState`) + `Inspector` + `StatusBar`.
- [ ] El toggle de tema cambia la clase `dark` en `<html>` y persiste en
      `localStorage` (clave `sie-theme`).
- [ ] La drop zone HTML5 y el Tauri `onDragDropEvent` aceptan imágenes
      arrastradas.
- [ ] Todas las operaciones del backend están cableadas desde el toolbar
      o la tool rail: load, resize, crop, remove_bg, shape_mask, export,
      undo/redo.
- [ ] `src/lib/*.ts` permanece sin imports de React ni Tailwind; sigue
      siendo lógica pura testeable en aislamiento.
- [ ] No quedan archivos vanilla legacy (`src/main.legacy.ts`,
      `src/components/*.ts` no React, `src/legacy-styles.css`).
- [ ] Tests RTL (`*.test.tsx`) cubren los componentes clave; `pnpm test`
      pasa al 100%.

---

**Cómo usar este archivo:** un agente revisor (`.claude/agents/reviewer.md`)
recorre cada checkbox, marca `[x]` o `[ ]`, y rechaza el cierre de sesión
si quedan boxes vacíos en C1-C6.
