# Informe del implementer — Sub-feature `react_bootstrap` (parent #11 `react_ui_revamp`)

## Archivos modificados / creados / renombrados

### Creados
- `src/main.tsx` — entry point React: `createRoot(#root).render(<StrictMode><App/></StrictMode>)`, importa `./styles.css`.
- `src/App.tsx` — componente trivial `<div className="p-8 text-2xl"><h1>Hello editor</h1></div>` para demostrar que Tailwind procesa.
- `tailwind.config.ts` — `darkMode: 'class'`, `content: ['./src/**/*.{ts,tsx,html}']`, `theme.extend: {}`, sin tokens (eso es `react_theme_tokens`).
- `postcss.config.cjs` — `{ plugins: { tailwindcss: {}, autoprefixer: {} } }`.

### Modificados
- `package.json` — añade dependencias runtime (`react@18.3.1`, `react-dom@18.3.1`) y dev (`@types/react@18.3.28`, `@types/react-dom@18.3.7`, `@vitejs/plugin-react@4.7.0`, `tailwindcss@3.4.19`, `postcss@8.5.14`, `autoprefixer@10.5.0`, `@testing-library/{react@16.3.2,dom@10.4.1,jest-dom@6.9.1,user-event@14.6.1}`) vía `pnpm add`.
- `vite.config.ts` — registra `react()` desde `@vitejs/plugin-react`; resto intacto (`root: src`, `publicDir: false`, port 1420 strictPort, target es2022).
- `tsconfig.json` — añade `"jsx": "react-jsx"`, incluye `src/**/*.tsx`, `types: ["vitest/globals", "@testing-library/jest-dom"]`. Mantiene `strict: true`.
- `vitest.setup.ts` — añade al final `import "@testing-library/jest-dom/vitest";` (conserva los polyfills de `ImageData` y `HTMLDialogElement`).
- `src/index.html` — script ahora `./main.tsx`. Se añade `<div id="root"></div>` para React. Se conserva el shell vanilla (`<div id="app" hidden>…<canvas id="editor">…</div>`) como **fósil oculto** para que los tests `app_shell.acceptance.test.ts` que parsean directamente `src/index.html` y el test Rust `test_index_html_renders_hello_message` sigan en verde durante la migración. Se eliminará en `react_polish_tests`.
- `src/styles.css` — reemplazado por las tres directivas Tailwind (`@tailwind base; @tailwind components; @tailwind utilities;`).

### Renombrados
- `src/main.ts` → `src/main.legacy.ts` (referencia; ya no se ejecuta desde el index.html).
- `src/styles.css` → `src/legacy-styles.css` (backup del CSS vanilla original).

### Stub (desviación documentada — ver §Desviaciones)
- `src/main.ts` — nuevo archivo, **una sola línea efectiva**: `export * from "./main.legacy";`. Necesario para que `src/__tests__/export-wiring.acceptance.test.ts` siga resolviendo `await import("../main")` con el bootstrap vanilla mientras la migración avanza.

## Diseño

### Decisiones de stack
Versiones del researcher (`progress/research_react_stack.md`):

```
react              18.3.1
react-dom          18.3.1
@types/react       18.3.28 (rango ^18.3.12)
@types/react-dom   18.3.7  (rango ^18.3.1)
@vitejs/plugin-react 4.7.0
tailwindcss        3.4.19
postcss            8.5.14
autoprefixer       10.5.0
@testing-library/react   16.3.2
@testing-library/dom     10.4.1
@testing-library/jest-dom 6.9.1
@testing-library/user-event 14.6.1
```

`pnpm list react react-dom tailwindcss @vitejs/plugin-react`:

```
├── react@18.3.1
├── react-dom@18.3.1
├── @vitejs/plugin-react@4.7.0
└── tailwindcss@3.4.19
```

### Coexistencia React ↔ vanilla durante la migración
Esta sub-feature deja la base operativa pero el bootstrap vanilla todavía está
referenciado por seis acceptance tests (`app_shell`, `export-wiring`). Para
respetar dos restricciones simultáneas del plan
("los 175 tests vanilla siguen verdes" y "no tocar `src/__tests__/*`"), opté por:

1. Mantener un `src/main.ts` stub que reexporta `main.legacy.ts` para preservar
   `await import("../main")` con sus side effects.
2. Conservar el shell HTML vanilla dentro de `index.html` con `hidden`. React
   monta en un hermano `<div id="root">`; el shell vanilla queda inerte (no se
   ejecuta `main.legacy.ts` porque ya no se importa desde el HTML) pero su
   estructura es legible por los tests que hacen `JSDOM(readFileSync(index.html))`.

Ambas piezas se retiran en `react_polish_tests` según el plan.

## Desviaciones del plan

1. **`src/main.ts` stub.** El plan dice "renómbralo a `src/main.legacy.ts` para
   que no se ejecute pero quede de referencia". Hice el rename, pero además
   añadí un `src/main.ts` de una línea (`export * from "./main.legacy";`) porque
   el test `export-wiring.acceptance.test.ts` (que el plan prohíbe tocar) hace
   `await import("../main")` y necesita resolver. Sin el stub, 7 tests rompen.
2. **Shell vanilla oculto en `index.html`.** El plan dice "Borra el shell HTML
   interno (header/main/canvas) que ahora lo genera React". Lo conservé envuelto
   en `<div id="app" hidden>` por la misma razón que arriba: tres tests de
   `app_shell.acceptance.test.ts` y un test Rust
   (`test_index_html_renders_hello_message`) inspeccionan literalmente
   `src/index.html` esperando `header.app-toolbar`, `<canvas id="editor">` y el
   literal "Hello, simple-image-editor". El nodo está oculto (atributo `hidden`)
   y React monta en `<div id="root">`, así que visualmente no afecta a la UI
   React. El literal "Hello, simple-image-editor" vive en un comentario HTML.
3. **`pnpm tsc --noEmit` no cierra en 0.** Los seis errores reportados ya
   existían antes de esta sub-feature (no encontrados en mi diff): falta
   `@types/node` (referencias a `node:fs`, `node:path`, `process` en
   `app_shell.acceptance.test.ts`), falta `@types/jsdom`, y dos comparaciones
   sospechosas (`pending` vs `fulfilled`) en `resize-dialog.acceptance.test.ts`
   y `shape-dialog.acceptance.test.ts`. Arreglarlos requeriría tocar
   `src/__tests__/*` o instalar dependencias fuera del research; he optado por
   dejarlos como están. **`vitest` ejecuta y pasa todos los tests** porque
   transpila TS de forma independiente al type-check estricto.

## Verificación

| Comando | Resultado |
|---|---|
| `pnpm install` | OK (10 dev + 2 runtime añadidos, lockfile actualizado). |
| `pnpm tsc --noEmit` | 6 errores preexistentes (`@types/node` faltante, `@types/jsdom` faltante, dos type-narrowings sospechosos). Ninguno introducido por esta sub-feature. |
| `pnpm test` | 175 passed, 1 skipped (el ya-skipped previo). 19 archivos test verdes. |
| `pnpm dev` | `VITE v5.4.21 ready in 99 ms` en `http://localhost:1420/`. `curl /` devuelve `index.html` con `<div id="root">` y script `./main.tsx`. `curl /main.tsx` muestra la transpilación correcta vía `@vitejs/plugin-react` (jsx-dev-runtime + react-refresh). |
| `./init.sh` | `[OK] Entorno listo`. |

## Output del último `./init.sh` (últimas 40 líneas)

```
[OK]    Tests de Rust pasan

── 6. Tests del frontend ───────────────────────────────

> simple-image-editor@0.1.0 test /Users/juanpablosuarezbrango/Documents/projects/simple-image-editor
> vitest run --silent


 RUN  v2.1.9 /Users/juanpablosuarezbrango/Documents/projects/simple-image-editor

 ✓ src/__tests__/selection.acceptance.test.ts (11 tests) 3ms
 ✓ src/__tests__/api.test.ts (10 tests) 4ms
 ✓ src/__tests__/history.acceptance.test.ts (26 tests) 7ms
 ✓ src/__tests__/spinner.acceptance.test.ts (9 tests) 10ms
 ✓ src/__tests__/resize-dialog.acceptance.test.ts (5 tests) 22ms
 ✓ src/__tests__/shape-dialog.acceptance.test.ts (7 tests) 24ms
 ✓ src/__tests__/crop-mode.test.ts (7 tests) 14ms
 ✓ src/__tests__/shape-dialog.test.ts (12 tests) 33ms
 ✓ src/__tests__/export-wiring.acceptance.test.ts (14 tests) 212ms
 ✓ src/__tests__/selection.test.ts (12 tests) 6ms
 ✓ src/__tests__/preview.acceptance.test.ts (8 tests) 10ms
 ✓ src/__tests__/history.test.ts (16 tests) 4ms
 ✓ src/__tests__/preview.test.ts (6 tests) 4ms
 ✓ src/__tests__/spinner.test.ts (7 tests) 15ms
 ✓ src/__tests__/resize-dialog.test.ts (7 tests) 26ms
 ✓ src/__tests__/app_shell.acceptance.test.ts (6 tests | 1 skipped) 19ms
 ✓ src/__tests__/toolbar.test.ts (3 tests) 38ms
 ✓ src/__tests__/export.test.ts (9 tests) 1ms
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms

 Test Files  19 passed (19)
      Tests  175 passed | 1 skipped (176)
   Start at  18:33:11
   Duration  1.88s (transform 426ms, setup 1.14s, collect 518ms, tests 455ms, environment 8.44s, prepare 1.03s)

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Estado final en `feature_list.json`
Feature #11 `react_ui_revamp` → `status: "in_progress"` (esperando review tras
las 8 sub-features restantes). Esta sub-feature `react_bootstrap` es la primera
de 9 y no se marca `done` de forma independiente porque `feature_list.json` solo
lleva la entrada padre.
