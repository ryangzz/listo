# Administrador de versiones

`scripts/version.cjs` centraliza la versión de una app Expo. Es una herramienta genérica: solo usa módulos nativos de Node.js y no contiene nombres ni identificadores de un proyecto. Todo lo lee de los archivos.

Para llevarlo a otro proyecto Expo:

1. Copia `version.cjs`, `version.test.cjs` y esta guía a `scripts/`.
2. Agrega los scripts de `package.json` (ver [Comandos](#comandos)). Si el proyecto usa npm, agrega `--require-lockfile` a cada uno.
3. Agrega las [exclusiones](#archivos-auxiliares) a `.gitignore` y `.easignore`.

## Fuente principal

`app.json` es la **única** fuente de verdad:

| Campo | Uso |
|---|---|
| `expo.version` | Version Name (`versionName` en Android). Formato estable `X.Y.Z`. |
| `expo.android.versionCode` | Version Code. Entero de 1 a 2 100 000 000 (límite de Google Play). |

Los demás archivos solo **reflejan** `expo.version`:

| Archivo | Campos |
|---|---|
| `package.json` | `version` |
| `package-lock.json` | `version` (raíz) y `packages[""].version` |

Las versiones de las dependencias nunca se tocan.

Gradle lee `app.json` directamente (`android/app/build.gradle`), así que no hace falta tocar `android/`. Con `eas.json` en `"appVersionSource": "local"`, EAS también usa los valores de `app.json`.

> La variante Development agrega `-dev` al Version Name y `.dev` al Application ID desde Gradle. Esta herramienta muestra los valores base de `app.json`.

### Lockfile: modo estricto

- **Sin `--require-lockfile`** (portable): si no existe `package-lock.json`, se omite y se avisa. Sirve para proyectos con otro gestor de paquetes.
- **Con `--require-lockfile`** (proyectos npm): si falta `package-lock.json`, todos los comandos fallan, incluidos `current`, `check` y `--dry-run`.

Los scripts de este proyecto usan el modo estricto, porque se trabaja con npm.

## Comandos

| Comando | Qué hace | Escribe |
|---|---|---|
| `npm run version:current` | Muestra nombre, Application ID Android, Version Name, Version Code y el estado de cada archivo | No |
| `npm run version:check` | Valida formato, límites y sincronización. Sale con código 1 si hay algún problema | No |
| `npm run version:patch` | `1.0.1 (2)` → `1.0.2 (3)` | Sí |
| `npm run version:minor` | `1.0.1 (2)` → `1.1.0 (3)` | Sí |
| `npm run version:major` | `1.0.1 (2)` → `2.0.0 (3)` | Sí |
| `npm run version:set -- 2.0.0 10` | Establece versión y versionCode a mano | Sí |
| `npm run version:sync` | Copia `expo.version` a `package.json` y `package-lock.json`. No incrementa nada y **nunca** modifica `app.json` | Sí |
| `npm run test:version` | Pruebas automáticas (`node:test`, carpetas temporales) | No |

Todos los comandos que escriben aceptan `--dry-run`:

```bash
npm run version:patch -- --dry-run
npm run version:set -- 2.0.0 10 --dry-run
```

Con npm, las opciones van **después de `--`**. Si se escribe `npm run version:patch --dry-run` (sin `--`), npm consume la opción. La herramienta lo detecta (`npm_config_dry_run`) y tampoco escribe.

Uso directo sin npm: `node scripts/version.cjs <comando> [--dry-run] [--require-lockfile] [--root <carpeta>]`. `--help` muestra la ayuda.

## Reglas

- **Incrementos (`patch`, `minor`, `major`) y `set`** se rechazan si los archivos no están sincronizados. Primero ejecuta `npm run version:sync` y revisa el resultado.
- Toda versión calculada se valida antes de planificar la escritura. Si un incremento supera el límite numérico seguro de JavaScript (`9007199254740991`), se rechaza.
- **`set`**:
  - La versión debe ser `X.Y.Z` estable: sin `v`, sin sufijos (`-beta`) ni ceros a la izquierda.
  - No se permite bajar la versión semántica (se compara numéricamente: `1.10.0` > `1.9.0`).
  - El versionCode debe ser **mayor** que el actual. Google Play rechaza versionCode repetidos.
  - Se puede subir solo el versionCode sin cambiar la versión (reconstrucción): `npm run version:set -- 1.0.1 3`.
  - Si los valores son iguales a los actuales, no hace nada.
- **`sync`** necesita que `app.json` sea válido.
- La herramienta **no** hace commits, tags ni push, y **no** ejecuta `npm version`, `npm install` ni EAS.

## Conservación de archivos

- Solo se cambian los campos de versión.
- Un archivo **solo se reescribe si alguno de sus campos de versión cambia**. Si ya tiene el valor correcto, no se toca, aunque su formato difiera del que produce la herramienta.
- Al reescribir, se conserva el orden de las propiedades, la sangría, los saltos de línea (LF/CRLF), el BOM y el salto final.
- Si un archivo que sí cambia tiene un formato que no se puede reproducir exactamente (por ejemplo, JSON en una sola línea o espacios irregulares), la herramienta lo avisa antes de escribir y también en `--dry-run`. Al escribirlo se normalizan los espacios; el contenido solo cambia en la versión.

## Seguridad e integridad

### Bloqueo de operaciones

Los comandos que escriben (`patch`, `minor`, `major`, `set`, `sync`) crean `.version.lock` en la raíz con apertura exclusiva **antes** de leer los archivos. El bloqueo se mantiene durante el cálculo, la escritura, la verificación y la restauración, si hace falta. Se libera al terminar, también si hay errores.

- Si ya existe un bloqueo, la operación se rechaza. El mensaje muestra el PID, el comando y la fecha guardados en el bloqueo.
- La herramienta **nunca** borra un bloqueo que no creó ella misma.
- `current`, `check` y `--dry-run` no crean bloqueos ni ningún otro archivo. Si existe un bloqueo, muestran un aviso porque podría haber una escritura en curso.

### Proceso de escritura

1. Se adquiere el bloqueo.
2. Se leen y validan los tres archivos. Si alguno tiene JSON inválido, falta o tiene una estructura inesperada, no se escribe nada. Si hay respaldos de una operación anterior, también se detiene (ver [Recuperación](#recuperación)).
3. Se calcula y valida la versión de destino.
4. Cada archivo nuevo se escribe en un temporal propio de la misma carpeta (`.<archivo>.version-tmp-<pid>-<hora>-<aleatorio>`). Se sincroniza con el disco (`fsync`) y se verifica. Si falla la escritura, el `fsync`, el cierre o la verificación, se borran los temporales de esta operación y no se modifica nada. Los temporales de otros procesos no se tocan.
5. Cada original se copia a su respaldo (`.<archivo>.version-backup`).
6. Los temporales reemplazan a los originales (con reintentos si Windows bloquea un archivo un instante). Si falla un reemplazo, se restauran desde los respaldos los archivos ya reemplazados.
7. **Verificación con los respaldos todavía en disco:** se vuelve a leer cada archivo y se comprueba que contiene exactamente lo planeado y que el proyecto quedó sincronizado con el destino.
   - Si falla, se restauran los originales, se comprueba que quedaron iguales a como estaban y se informa **ESCRITURA FALLIDA** (código 1).
8. Solo después de una verificación correcta se borran los respaldos.
9. Se libera el bloqueo.

### Resultados posibles

| Resultado | Código | Mensaje |
|---|---|---|
| Escritura correcta | 0 | `Versión actualizada: ...` |
| Escritura correcta con problemas de limpieza | 0 | `Versión actualizada: ...` + `Aviso de limpieza: la escritura y la verificación fueron CORRECTAS...`. Los archivos están bien, pero quedó un respaldo o el bloqueo sin borrar. Bórralo a mano; mientras exista, los siguientes comandos se negarán a continuar. |
| Escritura fallida, originales restaurados | 1 | `Error al escribir ...` o `ESCRITURA FALLIDA ...` + `Se restauraron los archivos originales` |
| Escritura fallida sin poder restaurar | 1 | `... Restáuralos a mano` + lista `respaldo -> archivo` (los respaldos se conservan) |

### Limitaciones

La escritura **no es atómica entre varios archivos**. Cada reemplazo individual usa `rename`, que en un mismo disco reemplaza el archivo completo. Pero si el proceso muere de golpe (corte de luz, cierre forzado, falla del sistema) **entre** dos reemplazos, puede quedar un archivo con la versión nueva y otro con la vieja. Para esos casos:

- Los respaldos `.version-backup` y el bloqueo `.version.lock` quedan en disco, y la herramienta se niega a continuar hasta que los revises.
- `npm run version:check` muestra qué archivos quedaron desincronizados.
- Si muere antes de crear los respaldos, solo pueden quedar temporales `.version-tmp-*`, que son inofensivos y se pueden borrar.
- `fsync` reduce, pero no elimina, el riesgo de perder datos ante un corte de luz. Depende del sistema de archivos y del disco.
- El bloqueo solo coordina ejecuciones de esta herramienta. No impide que un editor u otro programa modifique los archivos al mismo tiempo; si eso ocurre durante una escritura, la verificación lo detecta y restaura los originales.
- El PID que muestra un bloqueo es solo informativo: el sistema puede reutilizar ese número para otro proceso.

## Recuperación

### Bloqueo abandonado (`Otra operación de versiones está en curso...`)

1. Confirma que no hay otra terminal ni otro proceso ejecutando un comando `version:*`. El mensaje indica si el PID guardado parece seguir en ejecución.
2. Ejecuta `npm run version:check`. No necesita el bloqueo.
3. Si existen archivos `.version-backup`, sigue primero el siguiente procedimiento.
4. Borra `.version.lock` a mano y vuelve a ejecutar el comando.

### Respaldos sueltos (`Se encontraron respaldos de una operación anterior...`)

Para cada `.<archivo>.version-backup`:

1. Compáralo con `<archivo>`, por ejemplo con `git diff --no-index .app.json.version-backup app.json`.
2. Si `<archivo>` está dañado o a medias, copia el respaldo encima del archivo.
3. Borra el respaldo.

Después ejecuta `npm run version:check`. Si solo falta sincronizar, usa `npm run version:sync`. Si el respaldo y el archivo son iguales, o el archivo ya está correcto, basta con borrar el respaldo.

### Temporales sueltos (`.<archivo>.version-tmp-*`)

Son copias que nunca reemplazaron al original. Se pueden borrar cuando no haya ninguna operación en curso.

## Archivos auxiliares

Exclusiones para `.gitignore` y `.easignore`:

```gitignore
# Administrador de versiones (bloqueo, respaldos y temporales)
/.version.lock
/.*.version-backup
/.*.version-tmp-*
```

## Códigos de salida

| Código | Significado |
|---|---|
| 0 | Correcto, sin cambios, o escritura correcta con avisos de limpieza |
| 1 | Inconsistencia, validación fallida, bloqueo existente o error de lectura/escritura |
| 2 | Uso incorrecto (comando o argumentos) |

## Flujo recomendado para publicar

```bash
npm run version:check            # todo sincronizado
npm run version:patch -- --dry-run
npm run version:patch
git diff                         # revisar app.json, package.json y package-lock.json
# compilar, probar y luego hacer commit/tag a mano
```
