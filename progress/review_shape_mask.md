# Review — feature #8 `shape_mask`

**Veredicto:** APROBADO

## Criterios de aceptación

- [x] **Signatura literal `apply_shape_mask(data, shape, params)`** — `src-tauri/src/commands/shape_mask.rs:17-22` exporta el comando con la firma exacta `(data: Vec<u8>, shape: String, params: serde_json::Value) -> Result<MaskedImage, AppError>`.
- [x] **Formas `circle`/`ellipse`/`triangle`/`rounded_rect`** — `src-tauri/src/core/shapes.rs:213-249` dispatcha las 4 ramas + `InvalidShape` para el resto.
- [x] **`params` JSON con campos propios de cada forma** — `serde_json::from_value::<XParams>` por rama (líneas 215, 224, 233, 239) cubierto por `test_params_invalidos_devuelven_invalid_params` y `test_unknown_field_se_rechaza`.
- [x] **Píxel intacto dentro / alpha=0 fuera (RGB preservado)** — `shapes.rs:191-201` solo toca `pixel[3]`. Validado por `test_preserva_rgb_de_pixeles_fuera` (`shape_mask_test.rs:309-330`).
- [x] **4 esquinas transparentes para círculo inscrito** — `test_circle_inscrito_100x100_4_esquinas_transparentes` (`shape_mask_test.rs:48-86`).
- [x] **Vértice superior visible para triángulo** — `test_triangle_default_vertice_superior_visible` (`shape_mask_test.rs:135-153`) verifica `pixel(50,0)[3] == 255`.
- [x] **Frontend con selector + diálogo de parámetros** — `src/components/shape-dialog.ts` con `<select id="shape-select">` (4 opciones), `<div id="shape-params">` dinámico, inputs por forma, validación inline. Wireado en `src/main.ts:244-282`.

## Arquitectura (`docs/architecture.md`)

- [x] `commands/shape_mask.rs` solo orquesta IPC + spawn_blocking; delega en `core::shapes`.
- [x] `core/shapes.rs` puro: sin `tauri::`, sin macros del crate. Solo `image` + `serde` + `crate::error`/`crate::core::pixels` (lo permite la regla — `pixels` también es `core`).
- [x] `apply_shape_mask` registrado en `src-tauri/src/lib.rs:12` y `:25` (generate_handler).
- [x] `src/lib/api.ts:40-46` centraliza la llamada IPC; el componente no importa `@tauri-apps/api/core` directamente.

## Convenciones (`docs/conventions.md`)

- [x] Rust 2021, sin `unwrap()`/`expect()` en producción. Los `unwrap_or`/`unwrap_or_else` (`shapes.rs:73-108`) son variantes seguras con default explícito.
- [x] `AppError::InvalidShape` y `InvalidParams` con mensajes en español (`error.rs:34-38`).
- [x] TS strict, comillas dobles, `;`, kebab-case en archivos (`shape-dialog.ts`) e IDs DOM (`shape-select`, `shape-confirm`, `shape-cancel`, `shape-circle-radius`, etc.).
- [x] Sin `console.log` de debug en archivos nuevos; sólo `console.error` en el catch del handler (consistente con `attachRemoveBgHandler`).
- [x] `cargo clippy --all-targets -- -D warnings` → sin warnings.

## Verificación (`docs/verification.md`)

- [x] Tests integración Rust (14): `src-tauri/tests/shape_mask_test.rs` cubre los 2 criterios literales + edge cases (shape desconocida, params inválidos, radio 0, bytes no-imagen, JPG→PNG, deny_unknown_fields, RGB preservado).
- [x] Tests unitarios `core::shapes` (10): geometría pura (in_circle, in_ellipse, in_triangle, in_rounded_rect + degenerados y bordes).
- [x] Tests frontend (12): `src/__tests__/shape-dialog.test.ts` cubre select, regeneración de inputs, confirm vacío, confirm con valores, cancel, triangle completo/parcial, decimales rechazados, cleanup DOM.
- [x] Fixtures in-memory con `ImageBuffer::from_fn`; sin PNG/JPG commiteados.
- [x] Smoke test manual documentado (7 pasos) en `progress/impl_shape_mask.md:166-174`.

## Dispatch Opción C + structs

- [x] `shape: String` + `params: serde_json::Value`; cada forma deserializa con `serde_json::from_value::<XParams>(params).map_err(|e| AppError::InvalidParams(e.to_string()))` (`shapes.rs:215-240`).
- [x] Structs con `Default + Deserialize + #[serde(deny_unknown_fields)]` (`shapes.rs:9-40`).
- [x] Default del triángulo: `[(w/2,0), (0,h-1), (w-1,h-1)]` con vértice superior centrado (`shapes.rs:92-97`); verificado por test literal.

## CHECKPOINTS.md

- C1: [x] `./init.sh` termina con `[OK] Entorno listo. Puedes empezar a trabajar.`
- C2: [x] Solo `shape_mask` en `in_progress`; orden coherente de IDs.
- C3: [x] Módulos añadidos (`core/shapes.rs`, `commands/shape_mask.rs`) coinciden con la lista oficial de `docs/architecture.md:23-37`. Cero dependencias nuevas en `Cargo.toml`/`package.json`.
- C4: [x] `cargo test` verde con 14+10 tests de shape; `npm test` verde con 12 tests del dialog. Smoke documentado.

## Notas no bloqueantes (sugerencias)

1. `shapes.rs:30` — `TriangleParams` con `vertices: Option<[[i32; 2]; 3]>` rechaza arrays de longitud distinta a 3 con un mensaje de serde algo críptico ("invalid length"). Aceptable; el dialog frontend ya enfuerza la cardinalidad antes de invocar.
2. `shape-dialog.ts:30` — el parámetro `_current` (con `width`/`height`) se acepta pero no se usa para sugerir defaults en placeholders. Mejora futura.
3. `src/components/shape-dialog.ts:208` — `_container` del helper `buildChoice` se ignora porque los IDs son globales; pasarlo no aporta. Sugerencia: eliminar el parámetro para reducir ruido (no bloquea).
