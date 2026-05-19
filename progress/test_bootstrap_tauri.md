# Tester independiente — Feature #1 `bootstrap_tauri`

## Alcance

Verificación cruzada de los criterios de aceptación declarados en
`feature_list.json` para la feature 1, escrita **sin** consultar el código
interno del implementer salvo lo estrictamente necesario para conocer la
firma pública (`pub use commands::greet::greet;` reexportado en
`src-tauri/src/lib.rs`, que ya forma parte de la interfaz pública del crate).

No se han añadido nuevas dependencias: el test reutiliza `serde_json` que ya
es runtime dependency en `src-tauri/Cargo.toml`.

## Tests escritos

Archivo: `src-tauri/tests/bootstrap_acceptance_test.rs` (suite de integración
separada de la del implementer en `src-tauri/tests/greet_test.rs`).

| Test | Criterio de aceptación cubierto |
|------|--------------------------------|
| `test_greet_returns_string_containing_provided_name` | "comando `greet` de ejemplo" — comprueba que el string devuelto contiene el nombre pasado como argumento (caso genérico, "Tester"). |
| `test_greet_returns_string_containing_project_name` | "comando `greet` de ejemplo" — caso con el nombre del propio proyecto, garantiza que `greet` interpola el argumento real y no devuelve un literal fijo. |
| `test_required_project_files_exist` | "Existe src-tauri/Cargo.toml", "Existe src-tauri/src/main.rs", "Existe package.json", "Existe src/ con un index.html". Resuelve rutas a partir de `env!("CARGO_MANIFEST_DIR")` para ser CWD-independiente. |
| `test_index_html_renders_hello_message` | "index.html mínimo que renderiza 'Hello, simple-image-editor'" — lee el fichero y comprueba la cadena literal. |
| `test_package_json_has_tauri_dev_and_build_scripts` | "Existe package.json con scripts `tauri dev` y `tauri build`" — parsea `package.json` con `serde_json` y verifica que existe al menos un script cuyo comando contiene la secuencia de tokens `tauri dev` y otro con `tauri build` (tolerante a espacios y a prefijos tipo `tauri dev --port ...`). |
| `test_cargo_toml_declares_tauri_2x_dependency` | "Cargo.toml con dependencias mínimas de Tauri 2.x" — comprueba que aparece `tauri` y que la versión está en la familia 2.x (acepta `"2"` o `"2.x.y"`). |

El criterio "src-tauri/tests/ contiene al menos un test trivial que pasa con
`cargo test`" queda cubierto de facto por la existencia de este propio archivo
y por la suite preexistente `greet_test.rs`.

## Resultado de la ejecución

Comando ejecutado:
```
cargo test --manifest-path src-tauri/Cargo.toml
```

Resumen:
- `tests/bootstrap_acceptance_test.rs`: **6 passed, 0 failed**.
- `tests/greet_test.rs` (implementer): **2 passed, 0 failed**.
- unittests `lib.rs` / `main.rs`: 0 tests (esperado, no hay `#[cfg(test)] mod tests`).
- doctests: 0 tests.

Total: **8 passed, 0 failed**.

## Discrepancias detectadas vs. spec

Ninguna. La implementación cumple con los criterios 1, 2, 3, 4 y 6 tal y como
están redactados.

Observaciones menores (no son discrepancias, solo notas para el reviewer):
- El test `test_greet_returns_string_containing_provided_name` se contenta con
  que el string contenga el nombre; la implementación va más allá y devuelve
  el formato exacto `"Hello, <name>!"` (verificado por el test del implementer
  `test_greet_happy_path`). La spec no exige un formato concreto, así que mi
  test deliberadamente no se acopla a él.
- El test del package.json es tolerante a comandos compuestos (p. ej.
  `tauri dev --port 1420`). Si el reviewer prefiere una comprobación más
  estricta (exactamente `"tauri dev"` o `"tauri build"`), basta con eliminar
  el `split_whitespace`.

## Recomendación

- **Para el reviewer:** los criterios de aceptación 1, 2, 3, 4 y 6 son
  verificables automáticamente y pasan en verde con la implementación actual.
  El criterio 5 (`cargo check --manifest-path src-tauri/Cargo.toml`) queda
  pendiente de validación por el reviewer, pero implícitamente verde dado que
  `cargo test` (que incluye `cargo check`) terminó sin errores.
- No se propone ningún cambio al código de producción.
