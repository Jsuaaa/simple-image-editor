# Tester independiente — Feature #2 `app_shell`

Escrito en paralelo al implementer (sin leer `progress/impl_app_shell.md` ni
mirar internals del HTML/CSS de producción más allá de la firma pública de
`renderToolbar`). Los tests se apoyan en `feature_list.json` como fuente de
verdad.

## Tests escritos

Archivo nuevo: `src/__tests__/app_shell.acceptance.test.ts` (Vitest + jsdom
global ya configurado en `vitest.config.ts`; además se importa `JSDOM` para
parsear `src/index.html` como string).

| Test | Criterio de aceptación que cubre |
|------|-----------------------------------|
| `index.html exposes a <canvas id="editor"> in the central area` | "El área central contiene un `<canvas id=\"editor\">`" |
| `index.html provides a top toolbar container (header.app-toolbar)` | "define una barra superior" (estructura HTML) |
| `renderToolbar renders exactly the six expected buttons with stable ids and Spanish labels` | "botones placeholder: Abrir, Redimensionar, Recortar, Quitar fondo, Forma, Exportar" + "Cada botón tiene un id estable (ej. btn-open)" |
| `each expected button id corresponds to a unique <button>` | refuerzo de "id estable" — un único elemento por id |
| `mounting full index.html in jsdom exposes #editor as a <canvas> element` | el canvas queda disponible para tests futuros tras montar el HTML completo |
| `it.skip("layout responsive y contraste del área central")` | declarado skipped: el criterio "responsive" + "fondo oscuro" no es testeable de forma fiable sin layout engine; queda para el smoke test manual |

Ids y textos verificados (con `.trim()` para tolerar whitespace):

- `btn-open` → "Abrir"
- `btn-resize` → "Redimensionar"
- `btn-crop` → "Recortar"
- `btn-remove-bg` → "Quitar fondo"
- `btn-shape` → "Forma"
- `btn-export` → "Exportar"

## Resultado de la ejecución

`npm test` (recogido también dentro de `./init.sh`):

```
Test Files  3 passed (3)
     Tests  9 passed | 1 skipped (10)
```

Desglose:

- `src/__tests__/smoke.test.ts`: 1 passed.
- `src/__tests__/toolbar.test.ts`: 3 passed (tests previos del implementer).
- `src/__tests__/app_shell.acceptance.test.ts`: 5 passed + 1 intencionalmente
  skipped (no es un fallo).

`./init.sh` termina con `[OK] Entorno listo`. Cargo tests (2) y frontend
tests (9 passed / 1 skipped) en verde.

## Discrepancias detectadas vs. spec

Ninguna. La implementación cumple los criterios 1–4 de la feature 2:

1. `src/index.html` define una barra superior (`<header class="app-toolbar">`
   detectada por el segundo test) con los 6 botones esperados (vía
   `renderToolbar`).
2. `<canvas id="editor">` existe en `src/index.html` y se expone como tag
   `CANVAS` al montar el documento en jsdom.
3. Cada botón tiene su id estable en kebab-case (conforme a
   `docs/conventions.md`) y su texto exacto en español.
4. No hay duplicación de ids ni botones extra.

El criterio 3 ("responsive") no es testeable de forma fiable en jsdom (sin
layout engine, `getComputedStyle` no calcula `display: flex`, alturas
porcentuales, etc.). Lo declaro `it.skip` con un comentario explicativo en
vez de añadir un test frágil que dé falsa seguridad.

El criterio 5 ("Smoke test manual documentado en
`progress/impl_app_shell.md`: capturar pantalla del layout") es
responsabilidad del implementer; el tester independiente no lo verifica.

## Notas sobre la metodología

- Para el test del `<canvas>` se confía en `tagName === "CANVAS"` en vez de
  `instanceof HTMLCanvasElement` porque, en jsdom, el elemento canvas no
  hereda del prototipo real `HTMLCanvasElement` del runtime de Node de la
  misma forma que en un navegador; comparar el `tagName` es la forma robusta
  y se ajusta a lo indicado en las instrucciones de la tarea.
- `JSDOM` ya está instalado como `devDependency` (visto en
  `node_modules/jsdom`), por lo que no se añadió ninguna dependencia nueva.
- No se modificó código de producción en `src/` ni se tocaron tests previos.

## Recomendación para el reviewer

Verde por mi parte. Los criterios automatizables (1, 2, 4 de la spec) están
cubiertos por tests independientes que pasan sin tocar el código del
implementer. El criterio "responsive" (3) requiere el smoke test manual del
implementer porque jsdom no calcula layout. El criterio (5) es el propio
smoke test manual: verifica que esté presente en `progress/impl_app_shell.md`
con captura/descripción.
