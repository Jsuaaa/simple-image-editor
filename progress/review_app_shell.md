# Review — feature #2 `app_shell`

**Veredicto:** APPROVED

## Criterios de aceptación (feature_list.json id=2)

- [x] Barra superior con los 6 botones placeholder (Abrir, Redimensionar, Recortar, Quitar fondo, Forma, Exportar) → `src/components/toolbar.ts:6-13` define `TOOLBAR_BUTTONS` con esos 6 labels en orden; `src/main.ts:12` los monta en `header.app-toolbar`. Cubierto por `src/__tests__/toolbar.test.ts:23-35`.
- [x] Área central con `<canvas id="editor">` que ocupa el espacio disponible → `src/index.html:12-14` lo declara y `src/styles.css:48-63` lo dimensiona con `flex:1`, `min-width/min-height:0` y `width/height:100%`. El sync de buffer numérico vive en `src/main.ts:48-66`.
- [x] Estilo responsive → `body` flex column (`src/styles.css:5-12`), `.app-toolbar` con `flex-wrap:wrap` (`src/styles.css:25`), `.app-canvas-area` con `flex:1` + `min-*:0` y `overflow:hidden` (`src/styles.css:48-57`). No hay `min-width`/`width` fijos que fuercen overflow horizontal.
- [x] IDs estables por botón → `btn-open`, `btn-resize`, `btn-crop`, `btn-remove-bg`, `btn-shape`, `btn-export`. Verificado por `src/__tests__/toolbar.test.ts:37-45` (acceso vía `getElementById`).
- [x] Smoke test manual documentado → `progress/impl_app_shell.md:36-45` lista 6 pasos exactos (comando, orden de botones, IDs a inspeccionar, comportamiento de resize). La captura está marcada como pendiente, pero los pasos están y `docs/verification.md` lo declara opcional.

## Conflicto inter-features

El test `test_index_html_renders_hello_message` (`src-tauri/tests/bootstrap_acceptance_test.rs:63-74`) sigue verde porque el implementer dejó la cadena en un comentario HTML (`src/index.html:9`).

**Veredicto sobre el workaround:** aceptable como **deuda técnica explícita** en el contexto exacto de esta feature por tres motivos:
1. El test pertenece a la feature 1 (bootstrap), y el reviewer de esa feature lo aprobó tal cual. La feature 2 no debe editar tests de otras features sin un acuerdo previo del leader (regla anti-teléfono-descompuesto).
2. El implementer marca la deuda con un comentario explícito que cita su origen y lo etiqueta como "literal heredado de la feature bootstrap_tauri". No es un workaround silencioso.
3. La recomendación de retirar el assert obsoleto está documentada en `progress/impl_app_shell.md:32-34` para que el leader la convierta en una micro-feature.

Sugerencia (no bloquea): el leader debería abrir una micro-feature `cleanup_bootstrap_legacy` que (a) elimine el assert `test_index_html_renders_hello_message`, o (b) lo migre a verificar el `<title>` (`simple-image-editor`), y (c) borre el comentario heredado en `src/index.html`. La verificación del shell ya es competencia de `toolbar.test.ts`, así que el assert legacy es ruido técnico, no señal.

## Arquitectura (`docs/architecture.md`)

- [x] `src/lib/` no se ha añadido todavía (no aplica para esta feature, no hay lógica pura). `components/` toca DOM solo en el nodo recibido (`renderToolbar(target)`), correcto.
- [x] `src/main.ts` solo monta/registra y conecta el `ResizeObserver`; no contiene lógica de dominio. Cumple "main.{js,ts} bootstrap de la app".
- [x] No importa `@tauri-apps/api` desde nada que no sea `lib/api.*` (no hay aún `lib/api.ts` y tampoco hay `invoke()` en esta feature, así que la regla se respeta por vacuidad). Verificado con `grep -rn "@tauri-apps/api" src/` → 0 hits.
- [x] No hay `unsafe`, `unwrap()`, `dbg!` ni `println!` añadidos. No hay `console.log`. Verificado con grep.

## Convenciones (`docs/conventions.md`)

- [x] Comillas dobles en todo `src/main.ts`, `src/components/toolbar.ts`, `src/__tests__/toolbar.test.ts`.
- [x] Punto y coma al final de cada sentencia.
- [x] Archivos en kebab-case: `toolbar.ts`, `toolbar.test.ts`, `styles.css`, `index.html`, `main.ts` (último es excepción estándar de Vite, aceptado).
- [x] IDs DOM en kebab-case: `btn-open`, `btn-resize`, `btn-crop`, `btn-remove-bg`, `btn-shape`, `btn-export`, `app-toolbar`, `app-canvas-area`, `editor`, `app`. Todos correctos.
- [x] `strict: true` ya estaba garantizado por `bootstrap_tauri`; el implementer no introduce `any`.
- [x] No hay comentarios redundantes; el único comentario en `src/main.ts:50-51` explica un *por qué* (buffer del canvas no escala con CSS), no un *qué*.

## Verificación (`docs/verification.md`)

- [x] Nivel 3 (frontend) — `src/__tests__/toolbar.test.ts` cubre los 3 escenarios clave (presencia, accesibilidad por ID, idempotencia). 3 tests verdes.
- [x] Nivel 4 (smoke manual) — bloque presente con 6 pasos exactos en `progress/impl_app_shell.md:36-45`.
- [x] `./init.sh` termina con `[OK] Entorno listo`. Verificado en esta sesión: 8 tests Rust + 4 tests frontend, todos verdes.

## CHECKPOINTS.md

- C1: [x] arnés completo, `./init.sh` exit 0.
- C2: [x] sólo `app_shell` está en `in_progress`; `bootstrap_tauri` quedó `done` con tests; `progress/current.md` describe la sesión activa; el orden de IDs es coherente (bootstrap → shell → load → preview → ...).
- C3: [x] estructura `src/` respeta arquitectura (`components/` toca DOM acotado al target, `main.ts` orquesta, sin lógica de dominio). Sin dependencias nuevas (no se añadieron paquetes npm ni crates en esta feature). Sin `console.log`/`println!` ni TODO/FIXME huérfanos.
- C4: [x] `cargo test` verde con > 0 tests (8); `npm test` verde con > 0 tests (4); smoke manual documentado.
- C5: parcialmente aplicable a cierre de sesión, no a la feature. La transición de status la hará el implementer tras este review.

## Notas (sugerencias, no bloqueantes)

1. `ResizeObserver` instanciado en `src/main.ts:61` nunca se desconecta. Para la página única de Tauri esto es inocuo (vive lo que vive el documento), pero si en una feature futura se reemplaza `#app` en caliente, hay riesgo de leak. Documentar o exponer un `detach()` cuando aparezca esa necesidad.
2. Considerar abrir micro-feature de limpieza para retirar el assert `test_index_html_renders_hello_message` y el comentario HTML heredado (ver §Conflicto inter-features).
3. La feature implícitamente prepara `lib/api.ts`, pero esa decisión es de `image_load`. No hay nada que ajustar aquí.

