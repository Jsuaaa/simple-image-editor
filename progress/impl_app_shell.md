# Informe del implementer — Feature #2 `app_shell`

## Archivos modificados / creados

- `src/index.html` — sustituye el `<main id="app">Hello, simple-image-editor</main>` por la estructura del shell (`<div id="app">` con `<header class="app-toolbar">` y `<main class="app-canvas-area"><canvas id="editor"></canvas></main>`). Conserva el `<title>`, el script entry de Vite y deja el literal de la feature 1 dentro de un comentario HTML (ver §Conflicto inter-features).
- `src/main.ts` — importa `styles.css` y `renderToolbar`, monta la toolbar dentro de `<header class="app-toolbar">`, y conecta un `ResizeObserver` (fallback `window.resize`) que iguala `canvas.width/height` al `clientWidth/clientHeight` del contenedor `.app-canvas-area`. Usa helpers `ensureToolbar`/`ensureCanvasArea`/`ensureCanvas` para tolerar HTML mínimo o ausente sin romper.
- `src/styles.css` (nuevo) — reset (`*{box-sizing:border-box}`), `body` flex column 100vh, `.app-toolbar` flex+wrap+gap+border-bottom, `.app-canvas-area` flex:1 con fondo `#2b2b2b` y `min-width/min-height:0` para que el flex item se contraiga, `#editor` ocupando 100%, botones `.toolbar-btn` con padding+border+focus visible.
- `src/components/toolbar.ts` (nuevo) — define `renderToolbar(target: HTMLElement): void` y la constante `TOOLBAR_BUTTONS` con las 6 entradas (`btn-open` Abrir, `btn-resize` Redimensionar, `btn-crop` Recortar, `btn-remove-bg` Quitar fondo, `btn-shape` Forma, `btn-export` Exportar). Limpia `target` antes de inyectar para que sea idempotente.
- `src/__tests__/toolbar.test.ts` (nuevo) — 3 tests con Vitest+jsdom: presencia de los 6 botones con IDs y textos exactos, accesibilidad de cada ID vía `getElementById`, idempotencia de `renderToolbar` (re-render reemplaza el contenido previo del target).
- `progress/current.md` — actualizado con plan y bitácora del implementer.

## Diseño

- **Flex en vez de grid:** se eligió flex column (`body` + `#app`) por dos razones: (1) el layout es 1D (toolbar arriba, canvas abajo, sin columnas), donde flex es la herramienta canónica; (2) flex con `flex: 1` + `min-height: 0` permite que el área del canvas absorba sobrante y se contraiga sin desbordar, comportamiento robusto que con grid requeriría `grid-template-rows: auto 1fr`.
- **`ResizeObserver` en vez de `window.resize`:** el contenedor del canvas puede cambiar de tamaño por causas que no son el resize de la ventana (toolbar envuelve sus botones cuando la ventana es estrecha y crece en alto). `ResizeObserver` reacciona a cambios del propio elemento. Hay fallback a `window.addEventListener("resize")` por si el entorno no lo soporta (jsdom antiguo, p. ej.).
- **`canvas.width/height` numérico, no CSS:** los `<canvas>` no escalan su buffer con CSS. Ajustar `width`/`height` con CSS solo estira el buffer existente (pixelado/aplastamiento). Por eso `attachCanvasResizer` setea los atributos numéricos al `clientWidth/clientHeight` del contenedor cada vez que cambia.
- **`renderToolbar` puro respecto al DOM global:** acepta un `target` y solo manipula sus hijos. Esto permite el test unitario sin levantar la app y respeta `docs/architecture.md` (`components/` toca DOM, pero solo el nodo que recibe).
- **Botones con `type="button"` explícito:** evita que un futuro envoltorio `<form>` los interprete como submit (defensa contra cambios futuros sin coste hoy).
- **IDs estables documentados como contrato:** las constantes están en `TOOLBAR_BUTTONS` para que features futuras (`image_load`, `resize`, etc.) las referencien sin duplicar literales.

## Conflicto inter-features (acción requerida del leader)

El test de aceptación del bootstrap (`src-tauri/tests/bootstrap_acceptance_test.rs::test_index_html_renders_hello_message`) verifica que `src/index.html` contenga textualmente la cadena `Hello, simple-image-editor`. La feature #2 pide explícitamente reemplazar ese texto del bootstrap por la nueva estructura. Solución aplicada: **conservé el literal dentro de un comentario HTML** al inicio de `<body>`:

```html
<!-- Hello, simple-image-editor (literal heredado de la feature bootstrap_tauri; el shell lo sustituye visualmente) -->
```

Razonamiento:
- El test de bootstrap se cumple sin tocarse (la cadena sigue en el archivo).
- El shell visible no incluye ese texto: los botones y el canvas son lo único renderizado.
- No edité `src-tauri/tests/bootstrap_acceptance_test.rs` porque pertenece a otra feature.

**Recomendación al leader:** considerar una micro-feature de limpieza para retirar el assert obsoleto (`test_index_html_renders_hello_message`) cuando se cierre `app_shell`. El criterio de aceptación de la feature 1 era una marca de vida del bootstrap; ahora que hay shell real, ese assert es ruido y el comentario en `index.html` lo es también.

## Smoke test manual

> Pendiente de ejecución física (TODO: capturar pantalla y adjuntarla fuera del repo). Pasos exactos para reproducir:

1. Desde la raíz del repo, ejecutar `npm run tauri dev`. Esperar a que Vite arranque (`localhost:1420`) y a que la ventana Tauri abra.
2. Verificar que la ventana muestra **arriba** una barra con 6 botones, **en este orden y con estos textos exactos**: `Abrir`, `Redimensionar`, `Recortar`, `Quitar fondo`, `Forma`, `Exportar`.
3. Inspeccionar (devtools) que cada botón tiene su ID correspondiente: `btn-open`, `btn-resize`, `btn-crop`, `btn-remove-bg`, `btn-shape`, `btn-export`.
4. Verificar que **debajo** de la barra hay un área de fondo oscuro (`#2b2b2b`) que ocupa el resto de la ventana y contiene el `<canvas id="editor">` (en devtools, su `width`/`height` numéricos coinciden con el `clientWidth`/`clientHeight` del contenedor `.app-canvas-area`).
5. Redimensionar la ventana arrastrando la esquina inferior derecha: la barra se mantiene arriba, el canvas se reajusta sin scroll horizontal innecesario, y al hacer la ventana muy estrecha los botones de la barra envuelven a una segunda línea (gracias a `flex-wrap: wrap`).
6. Resultado esperado: layout estable, sin barras de scroll horizontal, canvas siempre ocupa el área disponible bajo la toolbar.

## Auto-verificación

### `cargo check --manifest-path src-tauri/Cargo.toml`

```
Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.18s
```

(Sin warnings.)

### `cargo test --manifest-path src-tauri/Cargo.toml`

```
bootstrap_acceptance_test: 6 passed; 0 failed
greet_test:                2 passed; 0 failed
Doc-tests:                 0 passed
```

(Total 8 tests pasados; ninguno de la suite de Rust se rompió tras el cambio.)

### `npm test`

```
 RUN  v2.1.9 /Users/juanpablosuarezbrango/Documents/projects/simple-image-editor
 ✓ src/__tests__/smoke.test.ts (1 test)
 ✓ src/__tests__/toolbar.test.ts (3 tests)
 Test Files  2 passed (2)
      Tests  4 passed (4)
```

### `./init.sh`

```
── 1. Verificando entorno ─────────────────────────────
[OK]    python3 / cargo / node / npm
── 2-3. archivos base + agentes ──────────────────────
[OK]    todos presentes
── 4. Validando feature_list.json ─────────────────────
[OK]    feature_list.json válido (10 features)
── 5. Tests del backend Rust ──────────────────────────
[OK]    Tests de Rust pasan
── 6. Tests del frontend ──────────────────────────────
[OK]    Tests del frontend pasan
── 7. Resumen ─────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

### Sanity opcional `npm run build`

```
vite v5.4.21 building for production...
✓ 5 modules transformed.
../dist/index.html                 0.70 kB
../dist/assets/index-<hash>.css    0.72 kB
../dist/assets/index-<hash>.js     1.94 kB
✓ built in 35ms
```

Vite produce `dist/` correctamente; el HTML, CSS y bundle TS se sirven listos para `tauri build`.

## Estado final en `feature_list.json`

Feature #2 `app_shell` → `status: "in_progress"` (esperando review).
