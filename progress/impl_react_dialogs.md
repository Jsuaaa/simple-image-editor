# Informe del implementer — Sub-feature 6 `react_dialogs`

## Archivos creados

- `src/components/dialogs/Modal.tsx` — wrapper genérico sobre `<dialog>` nativo con polyfill jsdom, click-on-backdrop cierra, evento `cancel` cierra, estética Pro (`rounded-section`, `border-border`, `bg-surface`).
- `src/components/dialogs/ResizeDialog.tsx` — formulario con `Ancho`, `Alto`, checkbox `Conservar proporción`. Mantiene ratio inicial (`current.width/current.height`); editar un eje recalcula el otro cuando `keepAspect=true`. Validación de enteros positivos.
- `src/components/dialogs/ShapeDialog.tsx` — select de 4 formas; sub-formulario dinámico (circle/ellipse/triangle/rounded_rect); reglas legacy: enteros opcionales, triangle "todos o ninguno". Exporta `PARTIAL_TRIANGLE_MSG` y `NON_INT_MSG`.
- `src/components/dialogs/ExportDialog.tsx` — radios PNG/JPG/WebP. Para no-PNG muestra slider `quality` 1–100 con default 92. Resuelve `{ format, quality? }`.
- `src/components/dialogs/Spinner.tsx` — overlay fijo `inset-0` con SVG animado y `aria-busy="true"`, `aria-live="polite"`, `role="status"`.
- `src/state/DialogsContext.tsx` — `DialogsProvider` + `useDialogs()`. Monta los 4 componentes con estado local; serializa aperturas (rechaza concurrencia con `console.warn` + `Promise.resolve(null)`); `withSpinner` envuelve una promesa mostrando el overlay y la oculta en `finally`.

## Archivos modificados

- `src/lib/types.ts` — añadidos `ResizeDialogResult` (movido del legacy) y `ExportResult`. Sin cambios en lógica existente.
- `src/styles.css` — añadido `dialog.app-dialog::backdrop` con `rgba(0,0,0,0.32)` + `backdrop-filter: blur(12px)` y reset del `<dialog>` (padding/border/bg) en la capa base.
- `src/App.tsx` — envoltorio `<DialogsProvider>` dentro de `<EditorProvider>`. Sin conectar todavía a los botones (sub-feature 5 lo hace).

## Tests añadidos (22)

- `src/components/dialogs/ResizeDialog.test.tsx` (6) — render inicial, ratio recalculado, submit válido, submit ancho=0 → error, cancelar, Esc/`cancel` evento.
- `src/components/dialogs/ShapeDialog.test.tsx` (4) — cambio de select, triangle parcial, circle vacío, rounded_rect completo.
- `src/components/dialogs/ExportDialog.test.tsx` (5) — PNG sin slider, JPG con slider 92, submit PNG sin quality, submit WebP con quality, cancelar.
- `src/components/dialogs/Spinner.test.tsx` (3) — invisible no renderiza, visible con label custom y atributos a11y, label por defecto.
- `src/state/DialogsContext.test.tsx` (4) — `openResize` resuelve con resultado al confirmar, resuelve `null` al cancelar, `withSpinner` muestra/oculta el overlay, `useDialogs` fuera de provider lanza.

## Signatura de `useDialogs()`

```ts
interface DialogsContextValue {
  openResize: (current: { width: number; height: number }) => Promise<ResizeDialogResult | null>;
  openShape: (current: { width: number; height: number }) => Promise<ShapeChoice | null>;
  openExport: () => Promise<ExportResult | null>;
  withSpinner: <T>(label: string, fn: () => Promise<T>) => Promise<T>;
}
```

## Decisiones

- Mantengo el `<dialog>` nativo (igual que el legacy) para preservar `Escape` → evento `cancel` (y el polyfill de jsdom ya estaba). El Modal genérico hace `showModal()` / `close()` en un `useEffect` con guardas defensivas por si el polyfill faltase en algún entorno.
- Click sobre el `<dialog>` (no sobre el contenido interno) actúa como cierre por backdrop comparando `event.target === event.currentTarget`.
- `ResizeDialogResult` y `ExportResult` se han subido a `src/lib/types.ts` (autorizado en el prompt; son aliases puros, sin lógica).
- Una sola apertura activa a la vez: ref `busyRef` (no estado) para no invalidar las identidades de `openResize/openShape/openExport`. Aperturas concurrentes loguean `warn` y devuelven `null`.

## Output del último `./init.sh` (últimas 30 líneas)

```
 ✓ src/components/dialogs/ExportDialog.test.tsx (5 tests) 161ms
 ✓ src/components/dialogs/Spinner.test.tsx (3 tests) 49ms
 ✓ src/__tests__/smoke.test.ts (1 test) 3ms
 ✓ src/components/editor/EmptyState.test.tsx (2 tests) 51ms
 ✓ src/components/editor/Inspector.test.tsx (3 tests) 53ms

 Test Files  34 passed (34)
      Tests  240 passed | 1 skipped (241)
   Start at  19:05:35
   Duration  3.90s …

[OK]    Tests del frontend pasan

── 7. Resumen ──────────────────────────────────────────
[OK]    Entorno listo. Puedes empezar a trabajar.
```

## Desviaciones

- En el test del slider para `ResizeDialog`, jsdom + `user.type` con `<input type="number" min={1}>` no propagaba valores numéricos (cero) por completo; usé `fireEvent.change` + `fireEvent.submit(form)` directos. Mismo patrón en otros tests con `getElementById` cuando había conflicto entre el `aria-label` del Modal y la etiqueta "Forma" del select. Comportamiento de producción intacto.
- Sin tocar `feature_list.json` (a la espera de review).

## Estado final en `feature_list.json`

Feature 11 (parent) sigue `in_progress`. Sub-feature `react_dialogs` queda lista para review.
