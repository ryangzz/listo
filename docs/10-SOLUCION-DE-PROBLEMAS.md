# 10 — Solución de problemas

Formato de cada problema: **síntoma**, **causa**, **diagnóstico** y **solución**. La causa se clasifica así:

- **Comprobada**: verificada en el laboratorio (hay evidencia en la configuración, en una herramienta o en un resultado).
- **Mitigación aplicada**: la solución está vigente y verificada, pero el mensaje de error original no quedó registrado.
- **Hipótesis**: explicación probable no confirmada.

Principios:

- No se recomienda desactivar antivirus, Play Protect, la verificación de apps ni ningún otro mecanismo de seguridad.
- Antes de borrar cachés, desinstalar apps o cambiar configuraciones globales, diagnostica: muchas fallas se resuelven reconectando o repitiendo con la variante `:online`.
- Si un comando de `package.json` falla, la cadena `&&` se detiene: lee el **primer** error, no el último.

Diagnóstico general rápido:

```powershell
npm run android:diagnose
node scripts/signing.cjs tools
npm run version:check
npm run doctor
```

---

## Rutas largas de Windows

- **Síntoma:** errores de compilación nativa o de archivos no encontrados en rutas muy profundas de `node_modules` o `android/app/.cxx` (por ejemplo, `Filename longer than 260 characters`).
- **Causa:** mitigación aplicada. Windows limita las rutas a 260 caracteres para los programas que no declaran soporte de rutas largas.
- **Diagnóstico:** `Get-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled` (debe ser `1`); revisar la longitud de la ruta del proyecto.
- **Solución vigente:** `LongPathsEnabled = 1`, proyecto en una ruta corta (`C:\dev\Listo`), SDK en `C:\Android\Sdk` y CMake 3.31.6 (Ninja 1.12.1). Ver [02](02-CONFIGURACION-ANDROID-SDK.md#soporte-de-rutas-largas-de-windows).

## Android SDK en rutas con espacios

- **Síntoma:** fallos de herramientas nativas (CMake, NDK, scripts `.bat`) con rutas partidas en el espacio.
- **Causa:** mitigación aplicada. La ubicación por defecto del SDK (`%LOCALAPPDATA%\Android\Sdk`) está dentro de la carpeta del usuario, que en este equipo contiene un espacio.
- **Diagnóstico:** `echo $env:ANDROID_HOME`; `Get-Content android\local.properties`.
- **Solución vigente:** SDK en `C:\Android\Sdk`, `ANDROID_HOME` y `sdk.dir` apuntando ahí.

## Problemas con CMake y Ninja

- **Síntoma:** fallos en tareas `configureCMake*` / `buildCMake*` de módulos nativos.
- **Causa:** mitigación aplicada. Se fijó `android.cmakeVersion=3.31.6` en `%USERPROFILE%\.gradle\gradle.properties`. **Hipótesis** sobre el motivo original: el Ninja 1.10.2 incluido en CMake 3.22.1 no maneja rutas largas en Windows; el de CMake 3.31.6 (Ninja 1.12.1) sí.
- **Diagnóstico:** confirmar que existe `C:\Android\Sdk\cmake\3.31.6` y la propiedad global; buscar en la salida de Gradle la versión de CMake utilizada.
- **Solución:** instalar `cmake;3.31.6` con `sdkmanager` y definir la propiedad global. En un equipo nuevo **no** basta con clonar el repositorio: la propiedad está fuera del proyecto.

## Descarga lenta de dependencias

- **Síntoma:** la primera compilación (o `dev:build`, que siempre es en línea) pasa mucho tiempo en "Download ..." o falla por tiempo de espera.
- **Causa:** hipótesis. Volumen de dependencias de Gradle/Maven y de npm en la primera compilación, más la velocidad de la red.
- **Diagnóstico:** observar en qué repositorio se detiene la descarga (`--console=plain` lo muestra).
- **Solución:** completar **una** compilación en línea (`build:apk:online` o `dev:build`) y después usar las variantes `--offline`. No borrar `%USERPROFILE%\.gradle\caches` sin motivo.

## Dependencias no disponibles en modo offline

- **Síntoma:** `No cached version of <dependencia> available for offline mode` o `Could not resolve ...` en `build:apk`, `build:aab`, `build:apk:universal` o `build:aab:production`.
- **Causa:** comprobada por diseño. `--offline` solo usa la caché local; falta una dependencia (equipo nuevo, dependencia nueva, caché borrada o una arquitectura/variante que nunca se compiló).
- **Solución:** ejecutar una vez la variante en línea equivalente (`build:apk:online` / `build:aab:online`) y repetir la compilación offline. Para `build:apk:universal` y `build:aab:production` no hay variante en línea: ejecuta temporalmente el mismo comando Gradle sin `--offline` (cópialo de `package.json`) o consúltalo antes de cambiar scripts.

## Errores de conexión ADB

- **Síntoma:** `No hay dispositivos ADB disponibles`, o el teléfono no aparece en `adb devices -l`.
- **Causa:** hipótesis más frecuentes: cable solo de carga, Depuración USB desactivada, controlador USB del fabricante, modo USB del teléfono.
- **Diagnóstico:** `npm run android:diagnose`; `npm run android:devices`.
- **Solución:** cable de datos y otro puerto; activar Opciones de desarrollador → Depuración USB; seguir la recomendación que muestra el administrador. **No** ejecutes `adb kill-server` mientras haya otro proceso usando ADB (Metro, logs).

## Dispositivo offline o unauthorized

- **Síntoma:** el administrador muestra el dispositivo con estado `offline` o `unauthorized` y se niega a usarlo.
- **Causa:** comprobada por el administrador (estado reportado por `adb devices`). `unauthorized`: no se aceptó la huella RSA de la PC. `offline`: conexión presente sin comunicación.
- **Diagnóstico:** `npm run android:diagnose`.
- **Solución:** `unauthorized` → desbloquear el teléfono y aceptar "¿Permitir la depuración USB?" (marcar "Permitir siempre"); si no aparece, revocar autorizaciones en Opciones de desarrollador y reconectar. `offline` → reconectar el cable, o `adb reconnect offline`. Después: `npm run android:current`.

## ETIMEDOUT

Aparece en contextos distintos:

| Contexto | Causa | Solución |
|---|---|---|
| Administrador ADB: `ADB excedio el tiempo limite de ejecucion` | Comprobada por diseño: se superó el límite (30 s general, 600 s instalación) | Revisar que el teléfono esté desbloqueado y conectado (`android:diagnose`); repetir. Una instalación lenta puede estar esperando un diálogo en el teléfono |
| `signing.cjs`: herramienta con código `ETIMEDOUT` | Una herramienta del JDK/SDK no respondió a tiempo | Repetir; comprobar herramientas con `node scripts/signing.cjs tools` |
| Gradle/npm descargando dependencias | Hipótesis: red lenta o repositorio no disponible | Repetir más tarde; ver [Descarga lenta](#descarga-lenta-de-dependencias) |

## INSTALL_FAILED_VERIFICATION_FAILURE

- **Síntoma:** `adb install` responde `Failure [INSTALL_FAILED_VERIFICATION_FAILURE]`.
- **Causa:** hipótesis. El verificador de paquetes de Android (Google Play Protect / verificación de apps instaladas por USB) rechazó la instalación o no recibió respuesta a tiempo, por ejemplo porque el teléfono estaba bloqueado o el diálogo de verificación no se respondió.
- **Diagnóstico:** repetir la instalación mirando la pantalla del teléfono; comprobar que tiene red; verificar la firma del APK (`npm run signing:verify:apk:current`).
- **Solución:** mantener el teléfono desbloqueado durante la instalación y responder al diálogo de Play Protect si aparece; repetir. **No** se recomienda desactivar Play Protect ni la verificación de apps.

## Certificados incompatibles

- **Síntoma:** `INSTALL_FAILED_UPDATE_INCOMPATIBLE: ... signatures do not match` al instalar con `install -r`.
- **Causa:** comprobada por la regla de Android: la app instalada tiene otro certificado (otro keystore, una compilación de EAS con credenciales distintas, o una versión de Google Play firmada por Google).
- **Diagnóstico:** `npm run signing:fingerprint -- <apk>` sobre el APK nuevo y comparar con `signing.expected.json`; `npm run android:info` para ver qué versión está instalada.
- **Solución:** instalar un APK firmado con el certificado correcto. Desinstalar la app borra sus datos: hazlo solo si los datos no importan y con autorización explícita.

## APK desactualizados

- **Síntoma:** se instala una versión anterior a la configurada, o `INSTALL_FAILED_VERSION_DOWNGRADE`.
- **Causa:** comprobada. Un APK viejo de `android/app/build/outputs/` o de `artifacts/` tiene firma válida pero otra versión.
- **Diagnóstico:** `npm run signing:verify:apk:current` (falla mostrando la identidad esperada y la del artefacto).
- **Solución:** recompilar (`npm run build:apk`). `android:install` ya verifica en modo estricto antes de instalar. Para instalar un artefacto histórico a propósito, su Version Code debe ser mayor o igual al instalado.

## Metro sin conexión o pantalla inicial en blanco

- **Síntoma:** la app Development muestra pantalla en blanco, un error de conexión o el lanzador de desarrollo sin proyecto.
- **Causa:** comprobada en el flujo de desarrollo: la app `.dev` no contiene el JavaScript; si Metro no está en ejecución o se perdió `adb reverse` (cable desconectado, reinicio del servidor ADB), no tiene qué cargar.
- **Diagnóstico:** ¿hay una terminal con `npm run dev:start`? ¿`adb reverse --list` (vía `node scripts/adb-device.cjs reverse --list`) muestra `tcp:8081`?
- **Solución:** `npm run dev:start` y luego `npm run dev:connect`. Si persiste: recarga con `r` en Metro y revisa `npm run android:logs -- ReactNativeJS:V AndroidRuntime:E *:S`.
- **Release en blanco (hipótesis):** Release no usa Metro; una pantalla en blanco indicaría un error de JavaScript al iniciar. Revisar `npm run android:logs:crash` y los logs `ReactNativeJS`.

## Variables de entorno faltantes

| Síntoma | Variable | Solución |
|---|---|---|
| `SDK location not found` | `ANDROID_HOME` / `android/local.properties` | Crear `local.properties` con `sdk.dir=C:/Android/Sdk` o definir `ANDROID_HOME` |
| `JAVA_HOME is not set` / `java` no encontrado | `JAVA_HOME`, `PATH` | Ver [01](01-INSTALACION-ENTORNO.md#2-java-jdk-17) |
| `verify-aab --current` no encuentra bundletool | `BUNDLETOOL_JAR` | Definirla y abrir una **terminal nueva** |
| `apksigner`/`aapt2` no encontrados | `ANDROID_HOME` | Comprobar `build-tools` instaladas |
| `adb` / `sdkmanager` no reconocidos | `PATH` | Agregar `platform-tools` y `cmdline-tools\latest\bin` |

Las variables creadas con `setx` o desde la configuración de Windows **no** se aplican a terminales ya abiertas (incluida la terminal integrada de VS Code: reinicia VS Code).

## Advertencias de Gradle

- **Síntoma:** mensajes como `Deprecated Gradle features were used in this build`, avisos de las propiedades `android.builtInKotlin=false` / `android.newDsl=false`, o el aviso `[ExpoRootProject]` sobre la versión de Kotlin.
- **Causa:** comprobada por configuración: son avisos de compatibilidad de las plantillas de Expo/React Native con Gradle 9 y AGP 9 (el proyecto desactiva explícitamente el Kotlin integrado y el nuevo DSL). No impiden la compilación.
- **Solución:** ninguna mientras la compilación termine correctamente. **No** las "corrijas" actualizando dependencias ni regenerando `android/`: eso requiere autorización y se evalúa al actualizar el Expo SDK.

## Expo Doctor: comprobación desactivada

- **Síntoma:** `The appConfigFieldsNotSyncedCheck is disabled`.
- **Causa:** comprobada. Está desactivada a propósito en `package.json` porque `android/` se mantiene manualmente y no se regenera desde `app.json`.
- **Solución:** ninguna. Por eso el resultado es "19/19 comprobaciones habilitadas".
