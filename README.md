# simple-image-editor

Aplicación de escritorio sencilla para editar fotos, construida con
[Tauri](https://tauri.app/) + React 18 + Tailwind 3. El objetivo es ofrecer
un puñado de operaciones cotidianas (redimensionar, recortar, quitar fondo,
recortar en formas, exportar) sin la complejidad de un editor profesional.
Backend Rust (procesa bytes), frontend React (UI Pro con tool rail, canvas,
inspector y status bar; tema claro/oscuro persistido).

> El proyecto está organizado siguiendo principios de **Harness Engineering**:
> el repositorio mismo es el sistema operativo para los agentes de IA que
> trabajan en él. Mira `AGENTS.md` antes de tocar nada.

## Funcionalidades previstas

- Cargar imágenes desde el disco (PNG, JPG, WebP).
- Cambiar la resolución manteniendo o ignorando proporciones.
- Recortar rectangular con selección visual.
- Quitar el fondo automáticamente.
- Recortar la imagen en formas (óvalo, triángulo, círculo, etc.).
- Exportar a PNG/JPG con calidad configurable.

El listado vivo de tareas y su estado está en `feature_list.json`.

## Cómo está organizado el arnés

| Pilar | Manifestación en este repo |
|-------|----------------------------|
| **1. El repositorio ES el sistema** | `AGENTS.md`, `init.sh`, `feature_list.json`, `progress/`, `docs/` |
| **2. Orquestación multi-agente**    | `.claude/agents/leader.md`, `implementer.md`, `reviewer.md`, `researcher.md`, `tester.md`, `debugger.md` |
| **3. Supervisión y mejora**         | `CHECKPOINTS.md`, hooks en `.claude/settings.json`, suites de tests Rust + frontend |

## Para empezar

```bash
./init.sh
```

Si todo está verde, abre `AGENTS.md` y sigue desde ahí.

> La primera feature `bootstrap_tauri` aún no se ha ejecutado, así que
> `cargo` y `pnpm` no encontrarán proyecto que compilar. `init.sh` lo
> detecta y solo bloquea si **ya existe** el proyecto Tauri pero está roto.

## Para usar la app (humanos)

Una vez completada la feature `bootstrap_tauri` y al menos `app_shell`:

```bash
pnpm install             # primera vez
pnpm tauri:dev           # arranca la app en modo desarrollo
pnpm tauri:build         # bundle de producción
```

## Probarlo tú mismo con Claude Code

Si abres Claude Code en la raíz del repo, ya estás dentro del arnés:
`CLAUDE.md` fuerza al modelo a actuar como `leader` (orquesta, no edita
código).

Receta rápida:

1. `./init.sh` — debe terminar verde.
2. Abre `feature_list.json` y verifica que hay al menos una feature con
   `status: "pending"`.
3. Lanza Claude Code en la raíz del repo: `claude`.
4. Pídele literalmente: **«implementa la siguiente feature pendiente»**.

Lo que verás en chat:

- El **leader** anuncia el plan, decide qué subagentes necesita y los lanza.
- Por chat **no pasa código** — solo referencias del tipo
  `done -> progress/impl_<feature>.md`. Esa es la regla
  anti-teléfono-descompuesto.

Dónde queda la traza de cada subagente:

| Archivo                          | Quién lo escribe | Qué contiene                                        |
|----------------------------------|------------------|-----------------------------------------------------|
| `progress/current.md`            | leader           | Plan vivo de la sesión                              |
| `progress/research_<tema>.md`    | researcher       | Hallazgos sobre APIs, crates o librerías            |
| `progress/impl_<feature>.md`     | implementer      | Archivos tocados + output de los tests              |
| `progress/test_<feature>.md`     | tester           | Tests independientes y su resultado                 |
| `progress/review_<feature>.md`   | reviewer         | Checklist contra `docs/` y `CHECKPOINTS.md`         |
| `progress/debug_<bug>.md`        | debugger         | Reproducción, causa raíz y fix propuesto            |
| `feature_list.json`              | implementer      | `pending` → `in_progress` → `done`                  |
| `progress/history.md`            | leader           | Resumen append-only al cerrar la sesión             |

## Estructura

```
.
├── AGENTS.md              # Mapa para agentes (divulgación progresiva)
├── CHECKPOINTS.md         # Criterios de "estado final correcto"
├── CLAUDE.md              # Fuerza el rol leader para Claude Code
├── README.md              # Este archivo
├── feature_list.json      # Alcance: una feature a la vez
├── init.sh                # Verificación e inicialización
├── progress/
│   ├── current.md         # Sesión activa (estado vivo)
│   └── history.md         # Bitácora append-only
├── docs/
│   ├── architecture.md    # Capas Tauri y reglas de diseño
│   ├── conventions.md     # Estilo Rust y frontend
│   └── verification.md    # Cómo demostrar que funciona
├── .claude/
│   ├── agents/            # leader, implementer, reviewer, researcher, tester, debugger
│   └── settings.json      # Hooks que automatizan la verificación
├── src-tauri/             # Backend Rust (lo crea la feature bootstrap_tauri)
│   ├── src/
│   ├── tests/
│   └── Cargo.toml
└── src/                   # Frontend (lo crea la feature bootstrap_tauri)
    └── ...
```

## Aprendizajes que ilustra este proyecto

- **Divulgación progresiva** en `AGENTS.md`: el agente no recibe todas las
  reglas de golpe, recibe un mapa para buscarlas bajo demanda.
- **Una feature a la vez** validada por `init.sh` (rechaza más de un
  `in_progress` en `feature_list.json`).
- **Estado en disco**, no en chat: `progress/current.md` y `history.md`
  sobreviven a reinicios y context windows reventadas.
- **Verificación ejecutable**: `init.sh` corre los tests reales de Rust,
  no se fía de lo que diga el agente.
- **Patrón multi-agente extendido**: además de leader/implementer/reviewer,
  hay roles específicos para investigación previa (researcher), verificación
  cruzada (tester) y diagnóstico de bugs (debugger).
- **Anti teléfono-descompuesto**: los subagentes escriben sus resultados
  en archivos `progress/*.md` y solo devuelven una referencia ligera.
