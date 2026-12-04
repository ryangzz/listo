# 09 — Optimización de recursos

Documenta la configuración **actual** (4 de diciembre de 2026). No es una recomendación definitiva: la ampliación de RAM está programada para el **lunes 7 de diciembre de 2026** y la configuración final se registrará en la fase 8 (ver [Pendiente: fase 8](#pendiente-fase-8)).

## Entorno actual

| Elemento | Estado verificado |
|---|---|
| Sistema | Windows 11 Pro, 16 GB de RAM (15.7 GB visibles) |
| WSL 2 | Distribución `Ubuntu-26.04` |
| Docker | Docker Engine 29.10.1 **dentro de WSL 2**, sin Docker Desktop |
| Desarrollo móvil | Directamente en Windows (Node, JDK, Android SDK, Gradle y ADB son nativos de Windows; **no** se usa WSL para compilar Android) |
| Dispositivo | Teléfono físico por USB; sin emuladores |

Motivos de desarrollar en Windows y no en WSL: ADB por USB funciona directamente en Windows; desde WSL requeriría reenviar el dispositivo USB. Además se evita duplicar el SDK y las cachés de Gradle en dos sistemas de archivos.

## Límites de WSL 2 (`%USERPROFILE%\.wslconfig`)

```ini
[wsl2]
memory=3GB
processors=4
swap=2GB
guiApplications=false
localhostForwarding=true

[experimental]
autoMemoryReclaim=gradual
```

- WSL (y por lo tanto Docker) no puede usar más de 3 GB de RAM; el resto queda para Windows, VS Code, Metro y Gradle.
- `autoMemoryReclaim=gradual` devuelve a Windows la memoria que WSL libera.
- Es configuración **global del usuario**: no forma parte del proyecto y no se modificó en esta fase.

## Configuración de Gradle

`android/gradle.properties` (proyecto):

| Propiedad | Valor | Efecto |
|---|---|---|
| `org.gradle.jvmargs` | `-Xmx3072m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8` | Heap máximo de 3 GB para la JVM de Gradle |
| `org.gradle.parallel` | `false` | No compila módulos en paralelo |
| `org.gradle.workers.max` | `2` | Máximo 2 tareas simultáneas (los scripts repiten `--max-workers=2`) |
| `org.gradle.daemon` | `false` | Sin daemon (los scripts repiten `--no-daemon`) |
| `org.gradle.caching` | No definido (desactivado) | Sin caché de compilación de Gradle |

`%USERPROFILE%\.gradle\gradle.properties` (global del usuario): solo `android.cmakeVersion=3.31.6` (ver [02](02-CONFIGURACION-ANDROID-SDK.md#cmake-y-ninja)).

### Workers

Con 2 workers, la compilación nativa (CMake/Ninja de varios módulos) y la compilación Kotlin no saturan la RAM. A cambio, la primera compilación tarda más. Los compiladores nativos y el daemon de Kotlin pueden abrir procesos adicionales fuera del heap de Gradle, por eso el límite se aplica también al número de tareas.

### JVM

3 GB de heap + hasta 768 MB de metaspace. Sumado a WSL (3 GB), Metro, VS Code y el navegador, el sistema queda cerca de su límite durante una compilación completa.

### Daemon

Sin daemon, cada compilación arranca una JVM nueva y, al terminar, **libera toda su memoria**. El costo es el tiempo de arranque y la pérdida de la caché en memoria entre compilaciones. Con 16 GB se priorizó liberar memoria.

### Caché y compilaciones incrementales

Aunque no hay daemon ni `org.gradle.caching`, las compilaciones repetidas son **incrementales**, porque Gradle reutiliza:

- `android/app/build/`, `android/build/` y `android/app/.cxx/` (salidas y compilación nativa del proyecto).
- `%USERPROFILE%\.gradle\caches\` (dependencias descargadas y transformadas). Es lo que permite `--offline`.

Tiempos incrementales reportados: Development 1 min 20 s; AAB 1 min 5 s (ver [13](13-RESULTADOS-VALIDACION.md)). No se registró el tiempo de una compilación completa desde cero.

> Borrar `android/app/build`, `android/app/.cxx` o `%USERPROFILE%\.gradle\caches` obliga a recompilar todo (y a descargar dependencias). Hazlo solo para diagnosticar un problema concreto.

### Uso de dispositivos físicos

No ejecutar emuladores ahorra varios GB de RAM y la virtualización asociada. Compilar solo `arm64-v8a` reduce el trabajo nativo a una arquitectura en vez de cuatro.

## Pendiente: fase 8

Completar **después** de la ampliación de RAM (programada para el lunes 7 de diciembre de 2026). Hasta entonces, la configuración anterior es la vigente.

| Dato | Antes (fase 7) | Después (fase 8) |
|---|---|---|
| RAM instalada | 16 GB | _pendiente_ |
| `.wslconfig` `memory` | 3GB | _pendiente_ |
| `org.gradle.jvmargs` | `-Xmx3072m -XX:MaxMetaspaceSize=768m` | _pendiente_ |
| `org.gradle.workers.max` / `--max-workers` | 2 | _pendiente_ |
| `org.gradle.daemon` | `false` | _pendiente_ |
| `org.gradle.parallel` | `false` | _pendiente_ |
| `org.gradle.caching` | no definido | _pendiente_ |
| Compilación completa desde cero (Development) | no medida | _pendiente_ |
| Compilación incremental Development | 1 min 20 s (reportado) | _pendiente_ |
| Compilación incremental AAB | 1 min 5 s (reportado) | _pendiente_ |
| Memoria máxima observada durante la compilación | no medida | _pendiente_ |

Procedimiento sugerido para la fase 8 (para que las mediciones sean comparables):

1. Medir con la configuración actual **antes** de cambiar nada, con el mismo estado de cachés.
2. Cambiar **un** parámetro a la vez y repetir la medición.
3. Registrar el comando exacto, la duración que reporta Gradle y el pico de memoria (Administrador de tareas o `Get-Counter`).
4. Actualizar este documento y los scripts de `package.json` solo con la configuración que se adopte.
