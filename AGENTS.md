# AGENTS.md — Mapa de navegación para agentes de IA

> Este archivo es el **punto de entrada** para cualquier agente que trabaje en este
> repositorio. NO es una biblia de reglas: es un **mapa**. Lee solo lo que
> necesites cuando lo necesites (divulgación progresiva).

---

## 1. Antes de empezar (obligatorio)

1. Ejecuta `./init.sh` y verifica que termina sin errores. Si falla, **para**
   y resuelve el entorno antes de tocar código.
2. Lee `progress/current.md` para entender en qué estado quedó la última sesión.
3. Lee `feature_list.json` y elige **una** tarea con estado `pending`. No
   trabajes en más de una a la vez.

## 2. Mapa del repositorio

| Archivo / carpeta            | Qué contiene                                                  | Cuándo leerlo |
|------------------------------|---------------------------------------------------------------|---------------|
| `feature_list.json`          | Lista de features con estado (pending / in_progress / done)   | Siempre, al empezar |
| `progress/current.md`        | Estado de la sesión actual                                    | Siempre, al empezar |
| `progress/history.md`        | Bitácora append-only de sesiones anteriores                   | Si necesitas contexto histórico |
| `docs/architecture.md`       | Qué significa "hacer un buen trabajo" en este proyecto Tauri  | Antes de implementar |
| `docs/conventions.md`        | Reglas de estilo, nombres y estructura (Rust + TS/JS)         | Antes de escribir código |
| `docs/verification.md`       | Cómo verificar que tu trabajo funciona                        | Antes de declarar una tarea como `done` |
| `CHECKPOINTS.md`             | Criterios objetivos de "estado final correcto"                | Para auto-evaluarte |
| `.claude/agents/`            | Definiciones de subagentes (leader, implementer, reviewer, researcher, tester, debugger) | Si orquestas trabajo |
| `src-tauri/`                 | Código Rust del backend Tauri (comandos, IPC, lógica de imagen) | Para implementar features de backend |
| `src/`                       | Código del frontend (HTML/CSS/JS o TS)                        | Para implementar features de UI |
| `src-tauri/tests/`           | Tests Rust del backend                                        | Para verificar el backend |
| `src/__tests__/` o equivalente | Tests del frontend                                          | Para verificar la UI |

## 3. Reglas duras (no negociables)

- **Una sola feature a la vez.** No mezcles cambios de varias tareas en la misma sesión.
- **No declares una tarea `done` sin pruebas verdes.** Ejecuta `./init.sh` y
  asegúrate de que tests de backend y frontend pasan al 100%.
- **Documenta lo que haces** en `progress/current.md` mientras trabajas, no al final.
- **Deja el repositorio limpio** antes de cerrar la sesión (ver §5).
- **Si no sabes algo, busca en `docs/`** antes de inventarlo.
- **No introduzcas dependencias externas** sin discutirlo (marcar la feature como
  `blocked` y documentar el motivo).

## 4. Cómo elegir una tarea

```
1. Abre feature_list.json
2. Filtra por status == "pending"
3. Coge la de menor "id" (las features tienen dependencias implícitas en su orden)
4. Cambia su status a "in_progress" y guarda
5. Anota en progress/current.md: feature, hora de inicio, plan breve
```

## 5. Cierre de sesión (lifecycle)

Antes de terminar:

1. Ejecuta `./init.sh` — todo verde.
2. Si la tarea está acabada: marca `status: "done"` en `feature_list.json`.
3. Mueve el resumen de `progress/current.md` al final de `progress/history.md`.
4. Vacía `progress/current.md` dejando solo la plantilla.
5. No dejes archivos temporales, ni `println!`/`console.log` de debug, ni TODOs sin contexto.
6. No dejes binarios de imágenes de prueba en el repo (usa `/tmp/`).

## 6. Si te bloqueas

- Relee la sección relevante de `docs/`.
- Lanza el subagente `researcher` para investigar APIs de Tauri, crates de Rust,
  o librerías de frontend que necesites entender.
- Si una herramienta no hace lo que esperas, **no inventes un workaround**:
  documenta el bloqueo en `progress/current.md`, marca la feature como `blocked`
  en `feature_list.json` y para la sesión.

## 7. Tipos de subagentes disponibles

| Subagente      | Cuándo usarlo                                                       |
|----------------|---------------------------------------------------------------------|
| `leader`       | Coordina; tú actúas como este por defecto                           |
| `researcher`   | Investiga APIs/crates/librerías antes de implementar                |
| `implementer`  | Escribe el código de UNA feature                                    |
| `tester`       | Escribe tests independientes del implementador (verificación cruzada)|
| `reviewer`     | Valida que el cambio respete docs/ y CHECKPOINTS.md                 |
| `debugger`     | Reproduce un bug, identifica causa raíz y propone fix               |
