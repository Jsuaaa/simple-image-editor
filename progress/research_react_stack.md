# Research — React + Tailwind stack para Tauri 2 + Vite 5

**Pregunta del leader:** versiones exactas y compatibles para añadir React + Tailwind al stack actual (Vite 5.4, TS 5.6, Vitest 2.1, jsdom 25, Tauri 2, Node >=20).

## TL;DR (versiones a fijar en `package.json`)

```
react              ^18.3.1
react-dom          ^18.3.1
@types/react       ^18.3.12
@types/react-dom   ^18.3.1
@vitejs/plugin-react        ^4.7.0
tailwindcss        ^3.4.19
postcss            ^8.5.14
autoprefixer       ^10.5.0
@testing-library/react       ^16.3.2
@testing-library/jest-dom    ^6.9.1
@testing-library/user-event  ^14.6.1
@testing-library/dom         ^10.4.1   # peer requerida por TLR 16
```

## Decisiones clave (lo no obvio)

### React 18.3.x vs 19.x
- `react@latest` hoy es **19.2.6** y `react@18` cerró en **18.3.1**.
- React 19 elimina APIs deprecadas y endurece tipos; muchas libs (ej. ecosistema de canvas/UI que probablemente integremos para `lib/preview`) aún publican peer `^18`. Para un editor de imágenes con dependencias todavía por elegir, **18.3.1 minimiza fricción** y sigue recibiendo soporte de tipos vía `@types/react@18.3.x`.
- Recomendación: **fijar 18.3.1**. Si más adelante necesitamos `use()` / Actions / `<form action>`, migramos en una feature aparte.

### `@vitejs/plugin-react` para Vite 5.4
- `@vitejs/plugin-react@6.0.2` (latest) declara `peerDependencies: { vite: "^8.0.0" }`. `5.x` exige Vite ^7 y además requiere Node `^20.19.0 || >=22.12.0`.
- La **última versión compatible con Vite 5.4** es `@vitejs/plugin-react@4.7.0` (peer `vite: ^4.2.0 || ^5.0.0 || ^6.0.0`, engines Node `>=16`). Es la elección obligada salvo que actualicemos Vite, lo cual está fuera de alcance.
- HMR + `server.strictPort: 1420` con Tauri 2: no requiere config adicional; `plugin-react` 4.x usa `@vitejs/plugin-react`'s Fast Refresh estándar. `host` solo se necesita en mobile (no aplica).

### Tailwind v3 vs v4
- v4 (`tailwindcss@4.3.0`) introduce config CSS-first (`@import "tailwindcss"` + `@theme`), requiere `@tailwindcss/postcss` o `@tailwindcss/vite` y rompe el `tailwind.config.{js,ts}` clásico.
- v3.4.19 (etiqueta `v3-lts` en npm) sigue siendo el camino con **mayor compatibilidad de ejemplos, plugins (typography, forms) y tooling de Vitest/PostCSS**. Para un proyecto pequeño con poca superficie de utilidades, no ganamos nada migrando.
- Recomendación: **Tailwind 3.4.19** con `darkMode: 'class'` y `content: ['./src/**/*.{ts,tsx,html}']`. PostCSS 8.5.14 + autoprefixer 10.5.0.

### Testing
- `@testing-library/react@16.3.2` declara peer `react ^18 || ^19` y requiere `@testing-library/dom ^10`. Compatible con Vitest 2.1 + jsdom 25 sin parches.
- `jest-dom@6.9.1` y `user-event@14.6.1` son la última estable; no exigen React específicas.

## Riesgos a vigilar
- **StrictMode doble-render** puede ejecutar dos veces efectos de `lib/preview` (decode/draw). Si causa parpadeo, envolver `<App />` sin `StrictMode` o aislar los efectos con `useRef` guard. No bloqueante.
- `@vitejs/plugin-react@4.7.0` deja Vite 5.4 en una rama LTS de facto; cualquier upgrade a Vite 7/8 implicará subir plugin a 5.x/6.x y validar Node 20.19+.
- Tauri 2 + `strictPort: true` ya está en `vite.config.ts`; al añadir `plugin-react()` no se altera el contrato con Tauri (no usamos SSR ni `appType: 'spa'` distinto del default).

## Fuentes
- npm registry (`npm view`) consultado 2026-05-18: react 19.2.6 latest / 18.3.1, react-dom idem, @vitejs/plugin-react 6.0.2 latest (peer vite ^8), 5.x (peer vite ^7), 4.7.0 (peer vite ^4|^5|^6).
- tailwindcss dist-tags: `latest: 4.3.0`, `v3-lts: 3.4.19`.
- @testing-library/react 16.3.2 peerDependencies (react ^18 || ^19).
- https://tauri.app/start/frontend/vite/ (config `server.port 1420`, `strictPort`).
- https://tailwindcss.com/docs/upgrade-guide (v4 CSS-first).
- Referencia interna: `vite.config.ts` (root `src`, port 1420, target es2022).
