# 05 — Administrador de versiones (`scripts/version.cjs`)

Referencia técnica completa (proceso de escritura, códigos de salida, recuperación paso a paso): [scripts/version.md](../scripts/version.md). Pruebas: `scripts/version.test.cjs` (66 pruebas, `npm run test:version`, usan carpetas temporales).

## Conceptos

| Concepto | Dónde vive | Para qué sirve |
|---|---|---|
| **Version Name** | `expo.version` en `app.json` → `versionName` en Android | Lo ve el usuario. Formato `MAJOR.MINOR.PATCH` |
| **Version Code** | `expo.android.versionCode` en `app.json` → `versionCode` | Entero interno. Android y Google Play solo aceptan actualizaciones con un valor **mayor** al instalado/publicado. Máximo 2 100 000 000 |

Estado actual: **1.0.2 (3)**. Development muestra `1.0.2-dev (3)` porque Gradle agrega el sufijo al tipo `debug`.

### Versionado semántico

| Tipo | Cuándo | Ejemplo |
|---|---|---|
| `patch` | Correcciones sin cambios visibles de funcionalidad | `1.0.1 (2)` → `1.0.2 (3)` |
| `minor` | Funcionalidad nueva compatible | `1.0.2 (3)` → `1.1.0 (4)` |
| `major` | Cambios incompatibles o rediseño | `1.0.2 (3)` → `2.0.0 (4)` |

Cada incremento sube también el Version Code en 1.

## `app.json` como fuente principal

- `app.json` es la **única** fuente de verdad.
- `package.json` (`version`) y `package-lock.json` (`version` y `packages[""].version`) solo la **reflejan**.
- `android/app/build.gradle` lee `app.json` directamente al compilar: no hay versiones escritas en Gradle.
- `eas.json` tiene `"appVersionSource": "local"` y `"autoIncrement": false`: EAS Cloud usa los valores de `app.json` y no los cambia.

## Comandos

| Comando | Qué hace | Escribe |
|---|---|---|
| `npm run version:current` | Muestra la versión y el estado de cada archivo | No |
| `npm run version:check` | Valida formato, límites y sincronización (código 1 si hay problemas) | No |
| `npm run version:patch` / `minor` / `major` | Incremento semántico + Version Code + 1 | Sí |
| `npm run version:set -- 2.0.0 10` | Fija versión y Version Code (no permite bajar) | Sí |
| `npm run version:sync` | Copia `expo.version` a `package.json` y `package-lock.json`. Nunca toca `app.json` | Sí |

Todos los scripts usan `--require-lockfile`: sin `package-lock.json`, fallan.

### Dry-run

```powershell
npm run version:patch -- --dry-run
npm run version:set -- 2.0.0 10 --dry-run
```

Las opciones van **después de `--`**. Si se escriben sin `--`, npm las consume; la herramienta lo detecta (`npm_config_dry_run`) y tampoco escribe.

### Reglas principales

- Incrementos y `set` se rechazan si los archivos no están sincronizados (primero `version:sync`).
- `set`: versión estable `X.Y.Z` (sin `v`, sin `-beta`, sin ceros a la izquierda); no se puede bajar la versión; el Version Code debe ser mayor que el actual. Para una recompilación con la misma versión: `npm run version:set -- 1.0.2 4`.
- La herramienta **no** hace commits, tags ni push, ni ejecuta `npm install` ni EAS.

## Bloqueos

Los comandos que escriben crean `.version.lock` (apertura exclusiva) **antes** de leer y lo liberan al terminar, incluso con errores.

- Si existe un bloqueo, la operación se rechaza y muestra PID, comando y fecha del bloqueo.
- La herramienta nunca borra un bloqueo que no creó.
- `current`, `check` y `--dry-run` no crean archivos; solo avisan si hay un bloqueo.

## Respaldos y recuperación

Proceso de escritura resumido: bloqueo → lectura y validación → temporales con `fsync` → respaldos `.<archivo>.version-backup` → reemplazo → **verificación con los respaldos todavía en disco** → borrado de respaldos → liberación del bloqueo. Si la verificación falla, restaura los originales y reporta `ESCRITURA FALLIDA`.

| Situación | Qué hacer |
|---|---|
| `Otra operación de versiones está en curso...` | Confirmar que no hay otro `version:*` en ejecución, revisar respaldos, borrar `.version.lock` a mano |
| `Se encontraron respaldos de una operación anterior...` | Comparar cada `.version-backup` con su archivo (`git diff --no-index`), restaurar si hace falta, borrar el respaldo, `version:check` |
| Temporales `.<archivo>.version-tmp-*` | Inofensivos: borrar cuando no haya operaciones en curso |

Detalle: [scripts/version.md — Recuperación](../scripts/version.md#recuperación).

## Limitaciones de atomicidad

- La escritura **no es atómica entre varios archivos**: cada reemplazo individual usa `rename`, pero si el proceso muere entre dos reemplazos (corte de luz, cierre forzado) pueden quedar archivos con versiones distintas. En ese caso quedan los respaldos y el bloqueo, y la herramienta se niega a continuar hasta que se revisen.
- `fsync` reduce, pero no elimina, el riesgo ante un corte de luz.
- El bloqueo solo coordina ejecuciones de esta herramienta; un editor puede modificar los archivos al mismo tiempo (la verificación lo detecta y restaura).

## Flujo recomendado antes de una compilación de distribución

```powershell
npm run version:check
npm run version:patch -- --dry-run
npm run version:patch
git diff app.json package.json package-lock.json
npm run build:apk            # o build:aab (ver 07)
```

> Un Version Code ya usado en una compilación distribuida (local o EAS) **no** debe reutilizarse para un artefacto diferente: Android rechaza instalar una versión con un Version Code menor al instalado, y Google Play rechaza los repetidos.

## Reutilización

Copiar `version.cjs`, `version.test.cjs` y `version.md`; agregar los scripts `version:*` de `package.json`; agregar las exclusiones `/.version.lock`, `/.*.version-backup` y `/.*.version-tmp-*` a `.gitignore` y `.easignore`. Si el proyecto usa `app.config.js` en lugar de `app.json`, la herramienta necesita adaptación.
