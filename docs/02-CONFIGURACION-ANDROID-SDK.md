# 02 — Configuración del Android SDK (sin Android Studio)

## Estructura de carpetas del laboratorio

```text
C:\Android\
├── Sdk\                         ← ANDROID_HOME (ruta corta y sin espacios)
│   ├── cmdline-tools\latest\    ← sdkmanager, avdmanager (la subcarpeta debe llamarse "latest")
│   ├── platform-tools\          ← adb
│   ├── platforms\android-37.0\
│   ├── build-tools\36.0.0\  37.0.0\
│   ├── ndk\27.1.12297006\
│   ├── cmake\3.22.1\  3.31.6\   ← cada CMake trae su propio ninja.exe
│   └── licenses\
└── Tools\
    └── Bundletool\bundletool.jar  ← BUNDLETOOL_JAR
```

## Componentes instalados

Verificado el 4 de diciembre de 2026 (carpetas del SDK y `--version` de cada herramienta):

| Componente | Versión | Quién lo usa |
|---|---|---|
| Command-line Tools | 22.0 (`cmdline-tools/latest/source.properties`) | `sdkmanager` |
| Platform Tools | 37.0.3 (ADB 1.0.41) | `adb`, administrador ADB |
| Platform | `android-37.0` | `compileSdk 37` |
| Build Tools | 37.0.0 (y 36.0.0) | Gradle usa 37.0.0; `signing.cjs` usa la más nueva (`apksigner.jar`, `aapt2`) |
| NDK | 27.1.12297006 | Módulos nativos (Hermes, Reanimated, etc.) |
| CMake | 3.31.6 (y 3.22.1) | Compilación nativa; **3.31.6 es la seleccionada** (ver abajo) |
| Ninja | 1.12.1 (en CMake 3.31.6); 1.10.2 (en CMake 3.22.1) | Lo invoca CMake |
| Bundletool | 1.18.3 | Validar AAB y leer su manifiesto |

Valores que usa el proyecto (definidos por el plugin `expo-root-project` de Expo SDK 58, no en archivos del repositorio): `compileSdk 37`, `targetSdk 36`, `minSdk 24`, `buildToolsVersion 37.0.0`, `ndkVersion 27.1.12297006`.

> Si actualizas el Expo SDK, estos valores pueden cambiar. Revisa los requisitos antes de compilar e instala los componentes nuevos con `sdkmanager`.

## Instalación paso a paso

1. Descargar "Command line tools only" para Windows desde la página de Android Studio (sección de descargas de línea de comandos).
2. Descomprimir en `C:\Android\Sdk\cmdline-tools\latest\` (el contenido debe quedar en `latest\bin`, `latest\lib`...).
3. Crear `ANDROID_HOME=C:\Android\Sdk` y agregar al `PATH`:
   - `C:\Android\Sdk\cmdline-tools\latest\bin`
   - `C:\Android\Sdk\platform-tools`
4. En una terminal nueva, aceptar licencias e instalar componentes:

```powershell
sdkmanager --licenses
sdkmanager --list            # confirma los identificadores exactos antes de instalar
sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;37.0.0" "ndk;27.1.12297006" "cmake;3.31.6"
```

> Los identificadores de paquetes cambian entre versiones del SDK (por ejemplo, `android-37` frente a `android-37.0`). Usa los que muestre `sdkmanager --list`.

5. Instalar Bundletool: descargar `bundletool-all-<versión>.jar` desde las versiones publicadas de `google/bundletool` en GitHub, guardarlo como `C:\Android\Tools\Bundletool\bundletool.jar` y crear `BUNDLETOOL_JAR`.

## Variables de entorno

| Variable | Valor | Notas |
|---|---|---|
| `JAVA_HOME` | Carpeta del JDK 17 (sin `\bin`) | Ver [01](01-INSTALACION-ENTORNO.md#2-java-jdk-17) |
| `ANDROID_HOME` | `C:\Android\Sdk` | Gradle y `signing.cjs` |
| `ANDROID_SDK_ROOT` | No definida | No es necesaria |
| `BUNDLETOOL_JAR` | `C:\Android\Tools\Bundletool\bundletool.jar` | Necesaria para `build:aab*` (`verify-aab --current`) |
| `PATH` | `%JAVA_HOME%\bin`, `...\cmdline-tools\latest\bin`, `...\platform-tools` | |

## `android/local.properties`

```properties
sdk.dir=C:/Android/Sdk
```

- Indica a Gradle dónde está el SDK. Usa `/` (o `\\` escapadas).
- Es **local de cada equipo**: está excluido en `.gitignore`, `android/.gitignore` y `.easignore`. En un clon nuevo hay que crearlo (o confiar en `ANDROID_HOME`).

## CMake y Ninja

El archivo de propiedades **global del usuario** `%USERPROFILE%\.gradle\gradle.properties` contiene:

```properties
android.cmakeVersion=3.31.6
```

Esto hace que el Android Gradle Plugin use CMake 3.31.6 (y su Ninja 1.12.1) en lugar de la versión por defecto para **todos** los proyectos del usuario.

- Esta configuración **no está en el repositorio**: en un equipo nuevo hay que repetirla (o el proyecto usará la versión de CMake por defecto).
- Motivo documentado como **hipótesis** (no quedó registro en el repositorio de la falla original): las versiones de Ninja anteriores a 1.12 tienen problemas con rutas de más de 260 caracteres en Windows, y la compilación nativa de React Native genera rutas muy profundas dentro de `node_modules` y `android/app/.cxx`. Ver [10 — Solución de problemas](10-SOLUCION-DE-PROBLEMAS.md#problemas-con-cmake-y-ninja).

## Rutas sin espacios

- El SDK está en `C:\Android\Sdk` y el proyecto en `C:\dev\Listo`: rutas **cortas y sin espacios**.
- La carpeta del usuario del laboratorio contiene un espacio (`C:\Users\<Nombre Apellido>\`). Por eso **no** se usa la ubicación por defecto del SDK (`%LOCALAPPDATA%\Android\Sdk`): las herramientas nativas (CMake, Ninja, NDK, scripts `.bat`) pueden fallar con rutas que contienen espacios.
- Recomendación para proyectos nuevos: código en `C:\dev\<proyecto>`, SDK en `C:\Android\Sdk`.

## Soporte de rutas largas de Windows

- Estado verificado: `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem\LongPathsEnabled = 1`.
- Esa clave permite rutas largas a programas que lo declaran, pero **no** a todos (Ninja < 1.12 es un ejemplo). Por eso, además, se mantienen rutas de proyecto cortas.
- Git: `core.longpaths` no está configurado (ver [01](01-INSTALACION-ENTORNO.md#3-git)).

Consulta (solo lectura):

```powershell
Get-ItemProperty HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled
```

> Modificar esta clave requiere privilegios de administrador y es un cambio global del sistema; hazlo solo de forma deliberada al preparar un equipo nuevo.

## Comandos de verificación

```powershell
sdkmanager --list_installed
adb version
& "$env:ANDROID_HOME\cmake\3.31.6\bin\cmake.exe" --version
& "$env:ANDROID_HOME\cmake\3.31.6\bin\ninja.exe" --version
java -jar $env:BUNDLETOOL_JAR version
Get-Content android\local.properties
Get-Content "$env:USERPROFILE\.gradle\gradle.properties"
node scripts/signing.cjs tools
```

## Problemas conocidos

| Síntoma | Ver |
|---|---|
| Errores de CMake/Ninja con rutas largas | [10 — CMake y Ninja](10-SOLUCION-DE-PROBLEMAS.md#problemas-con-cmake-y-ninja) |
| `SDK location not found` | [10 — Variables faltantes](10-SOLUCION-DE-PROBLEMAS.md#variables-de-entorno-faltantes) |
| Rutas con espacios | [10 — Rutas con espacios](10-SOLUCION-DE-PROBLEMAS.md#android-sdk-en-rutas-con-espacios) |
| `bundletool` no encontrado al compilar AAB | [10 — Variables faltantes](10-SOLUCION-DE-PROBLEMAS.md#variables-de-entorno-faltantes) |
