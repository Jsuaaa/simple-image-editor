#!/usr/bin/env bash
# init.sh — Verificación e inicialización del entorno
#
# Este script lo ejecuta el agente al COMENZAR una sesión y antes de
# declarar cualquier tarea como `done`. Si falla, la sesión no debe avanzar.
#
# Salida esperada: códigos de salida claros y bloques marcados con [OK]/[FAIL].

set -u
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'

ok()    { printf "${GREEN}[OK]${NC}    %s\n" "$1"; }
warn()  { printf "${YELLOW}[WARN]${NC}  %s\n" "$1"; }
fail()  { printf "${RED}[FAIL]${NC}  %s\n" "$1"; }

EXIT_CODE=0

echo "── 1. Verificando entorno ─────────────────────────────"

# python3 (necesario para validar feature_list.json)
if ! command -v python3 >/dev/null 2>&1; then
  fail "python3 no está instalado (se usa para validar feature_list.json)"
  EXIT_CODE=1
else
  ok "python3 -> $(python3 --version)"
fi

# Rust / Cargo (necesario para backend Tauri)
if ! command -v cargo >/dev/null 2>&1; then
  warn "cargo no está instalado. Será obligatorio a partir de la feature 'bootstrap_tauri'."
else
  ok "cargo -> $(cargo --version)"
fi

# Node / pnpm (necesario para frontend Tauri)
if ! command -v node >/dev/null 2>&1; then
  warn "node no está instalado. Será obligatorio a partir de la feature 'bootstrap_tauri'."
else
  ok "node -> $(node --version)"
fi

if ! command -v pnpm >/dev/null 2>&1; then
  warn "pnpm no está instalado. Será obligatorio a partir de la feature 'bootstrap_tauri'."
else
  ok "pnpm -> $(pnpm --version)"
fi

echo ""
echo "── 2. Verificando archivos base del arnés ──────────────"

for f in AGENTS.md feature_list.json progress/current.md docs/architecture.md docs/conventions.md docs/verification.md CHECKPOINTS.md CLAUDE.md; do
  if [ ! -f "$f" ]; then
    fail "Falta archivo base: $f"
    EXIT_CODE=1
  else
    ok "Existe $f"
  fi
done

echo ""
echo "── 3. Verificando agentes ──────────────────────────────"

for agent in leader implementer reviewer researcher tester debugger; do
  f=".claude/agents/${agent}.md"
  if [ ! -f "$f" ]; then
    fail "Falta agente: $f"
    EXIT_CODE=1
  else
    ok "Existe $f"
  fi
done

echo ""
echo "── 4. Validando feature_list.json ──────────────────────"

python3 - <<'PY'
import json, sys
try:
    data = json.load(open("feature_list.json"))
    valid = {"pending", "in_progress", "done", "blocked"}
    in_progress = [f for f in data["features"] if f["status"] == "in_progress"]
    if len(in_progress) > 1:
        print(f"[FAIL]  Hay {len(in_progress)} features en in_progress (máximo 1)")
        sys.exit(1)
    for f in data["features"]:
        if f["status"] not in valid:
            print(f"[FAIL]  Estado inválido en feature {f['id']}: {f['status']}")
            sys.exit(1)
        for k in ("id", "name", "title", "description", "acceptance", "status"):
            if k not in f:
                print(f"[FAIL]  Feature {f.get('id', '?')} sin campo '{k}'")
                sys.exit(1)
    ids = [f["id"] for f in data["features"]]
    if len(ids) != len(set(ids)):
        print("[FAIL]  Hay ids duplicados en features")
        sys.exit(1)
    print(f"[OK]    feature_list.json válido ({len(data['features'])} features)")
except Exception as e:
    print(f"[FAIL]  feature_list.json inválido: {e}")
    sys.exit(1)
PY

if [ $? -ne 0 ]; then EXIT_CODE=1; fi

echo ""
echo "── 5. Tests del backend Rust ───────────────────────────"

if [ -f "src-tauri/Cargo.toml" ]; then
  if command -v cargo >/dev/null 2>&1; then
    if cargo test --manifest-path src-tauri/Cargo.toml --quiet 2>&1; then
      ok "Tests de Rust pasan"
    else
      fail "Hay tests de Rust rotos"
      EXIT_CODE=1
    fi
  else
    fail "src-tauri/ existe pero cargo no está instalado"
    EXIT_CODE=1
  fi
else
  warn "src-tauri/Cargo.toml no existe todavía (feature 'bootstrap_tauri' pendiente)"
fi

echo ""
echo "── 6. Tests del frontend ───────────────────────────────"

if [ -f "package.json" ]; then
  if command -v pnpm >/dev/null 2>&1; then
    if grep -q '"test"' package.json; then
      if pnpm test --silent 2>&1; then
        ok "Tests del frontend pasan"
      else
        fail "Hay tests del frontend rotos"
        EXIT_CODE=1
      fi
    else
      warn "package.json no define script 'test' todavía"
    fi
  else
    fail "package.json existe pero pnpm no está instalado"
    EXIT_CODE=1
  fi
else
  warn "package.json no existe todavía (feature 'bootstrap_tauri' pendiente)"
fi

echo ""
echo "── 7. Resumen ──────────────────────────────────────────"

if [ $EXIT_CODE -eq 0 ]; then
  ok "Entorno listo. Puedes empezar a trabajar."
else
  fail "Entorno NO está listo. Resuelve los errores antes de avanzar."
fi

exit $EXIT_CODE
