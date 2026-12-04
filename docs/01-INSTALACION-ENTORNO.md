# 01 — Instalación del entorno (Windows)

Preparación de un equipo Windows para desarrollar, compilar y firmar apps React Native + Expo **sin Android Studio**. La configuración del Android SDK está en [02 — Android SDK](02-CONFIGURACION-ANDROID-SDK.md).

## Por qué sin Android Studio, sin emuladores y con dispositivos físicos

Decisión del laboratorio (no es una limitación de Expo):

| Decisión | Motivo |
|---|---|
| Sin Android Studio | El equipo tiene 16 GB de RAM compartidos con WSL 2, Docker y VS Code. Android Studio y su indexación consumen varios GB que no hacen falta: Gradle, el SDK y ADB funcionan desde la línea de comandos. Además, todo el flujo queda en scripts reproducibles (`package.json`), no en asistentes gráficos. |
| Sin emuladores | Un emulador necesita virtualización y varios GB de RAM adicionales, y compite con WSL 2 por recursos. |
| Dispositivo físico | Comportamiento real de rendimiento, firma, instalación (Play Protect, verificación de paquetes) y red. Dispositivo usado: Samsung Galaxy A15 (`SM-A155M`). |

Consecuencias:

- Los componentes del SDK se instalan con `sdkmanager` (ver [02](02-CONFIGURACION-ANDROID-SDK.md)).
- No hay editor visual de `AndroidManifest.xml` ni de recursos: se editan como texto o mediante `app.json` y config plugins.
- Las compilaciones se limitan a `arm64-v8a` por defecto (la arquitectura del dispositivo), lo que reduce tiempo y tamaño (ver [07](07-COMPILACION-LOCAL.md)).

## Versiones utilizadas realmente

Verificado el 4 de diciembre de 2026 en el equipo del laboratorio:

| Herramienta | Versión | Cómo se verifica |
|---|---|---|
| Windows | 11 Pro, compilación 26300 | `winver` |
| RAM visible | 15.7 GB (16 GB instalados) | Administrador de tareas |
| Node.js | 26.14.0 | `node -v` |
| npm | 11.21.3 | `npm -v` |
| Java JDK | Microsoft Build of OpenJDK 17.0.21.1 (LTS) | `java -version` |
| Git | 2.56.1.windows.2 | `git --version` |
| VS Code | 1.148.0 | `code --version` |
| Claude Code | 2.1.337 | `claude --version` |
| Expo CLI (local del proyecto) | 58.1.23 | `npx expo --version` |
| Expo SDK | 58 (`expo ~58.1.1`) | `package.json` |
| React Native | 0.88.1 | `package.json` |
| EAS CLI | 28.0.0 (instalado globalmente con npm) | `eas --version` |
| Gradle (wrapper) | 9.4.1 | `android/gradle/wrapper/gradle-wrapper.properties` |
| ADB | 1.0.41 (Platform Tools 37.0.3) | `adb version` |

Las versiones del Android SDK (Build Tools, NDK, CMake, Ninja, Bundletool) están en [02](02-CONFIGURACION-ANDROID-SDK.md#componentes-instalados).

> No actualices estas herramientas "porque sí" a mitad de un proyecto. Una actualización de Node, JDK o Expo SDK es un cambio propio, con su prueba completa (compilación local, EAS y firma).

## 1. Node.js y npm

- Instalar la versión de Node.js indicada arriba (o la LTS compatible con el Expo SDK del proyecto; revisa la documentación versionada de Expo antes de cambiarla).
- El proyecto usa **npm** (`package-lock.json`). No mezclar con yarn, pnpm ni bun: el administrador de versiones exige el lockfile de npm (`--require-lockfile`).

Verificación:

```powershell
node -v
npm -v
where.exe node
```

## 2. Java JDK 17

Todas las compilaciones del laboratorio se hicieron con JDK 17 (Microsoft Build of OpenJDK). Antes de usar otra versión mayor, revisa los requisitos de la versión de React Native y del Android Gradle Plugin del proyecto.

- Ruta usada: `C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot`
- `JAVA_HOME` apunta a esa carpeta (sin `\bin`).
- `%JAVA_HOME%\bin` está en el `PATH`.

> El JDK sí está en una ruta con espacios (`Program Files`) y funciona. La regla de "rutas sin espacios" aplica al **Android SDK** (ver [02](02-CONFIGURACION-ANDROID-SDK.md#rutas-sin-espacios)).

Verificación:

```powershell
java -version
echo $env:JAVA_HOME
where.exe java
where.exe keytool
where.exe jarsigner
```

`keytool` y `jarsigner` son necesarios para el administrador de firma (`npm run signing:check`).

## 3. Git

- Git for Windows.
- Windows tiene habilitadas las rutas largas a nivel de sistema (`LongPathsEnabled = 1`, ver [02](02-CONFIGURACION-ANDROID-SDK.md#soporte-de-rutas-largas-de-windows)).
- `core.longpaths` **no** está configurado en Git en este equipo. No ha causado problemas porque el proyecto vive en una ruta corta (`C:\dev\Listo`). Si un proyecto futuro usa rutas profundas, evalúalo como cambio explícito.

Verificación:

```powershell
git --version
git config --show-origin --get core.autocrlf
```

## 4. VS Code

- Configuración del proyecto en `.vscode/settings.json` (acciones al guardar: `fixAll`, `organizeImports`, `sortMembers`) y extensiones recomendadas en `.vscode/extensions.json`.
- El comando `code` está en el `PATH`.

## 5. Claude Code

- CLI de Anthropic usada como agente de desarrollo (ver [12 — Metodología](12-METODOLOGIA-DESARROLLO-IA.md)).
- `.claude/settings.json` del proyecto habilita el plugin oficial de Expo.
- Las instrucciones para agentes están en [AGENTS.md](../AGENTS.md); [CLAUDE.md](../CLAUDE.md) lo importa.

Verificación: `claude --version`.

## 6. Expo CLI y EAS CLI

| Herramienta | Instalación | Uso |
|---|---|---|
| Expo CLI | **No** se instala globalmente; viene en `node_modules` con el paquete `expo` | `npx expo ...` (ej. `npx expo start`, `npx expo install`) |
| EAS CLI | Instalada globalmente (`npm install -g eas-cli`), versión 28.0.0 | `eas ...` o `npx eas-cli@latest ...` |

`eas.json` exige `"cli": { "version": ">= 28.0.0" }`. Con `npx eas-cli@latest` siempre se usa la última versión publicada; con la instalación global se usa la versión fija instalada. Ambas cumplen el requisito actual.

Iniciar sesión en EAS (una vez por equipo):

```powershell
eas login
eas whoami
```

## 7. Variables de entorno

Variables de **usuario** configuradas en el laboratorio:

| Variable | Valor en el laboratorio | Usada por |
|---|---|---|
| `JAVA_HOME` | `C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot` | Gradle, `signing.cjs` |
| `ANDROID_HOME` | `C:\Android\Sdk` | Gradle, `signing.cjs` (apksigner, aapt2) |
| `BUNDLETOOL_JAR` | `C:\Android\Tools\Bundletool\bundletool.jar` | `signing.cjs verify-aab --current` |
| `PATH` (agregados) | `%JAVA_HOME%\bin`, `C:\Android\Sdk\cmdline-tools\latest\bin`, `C:\Android\Sdk\platform-tools` | `java`, `sdkmanager`, `adb` |

`ANDROID_SDK_ROOT` **no** está definida (no hace falta; `ANDROID_HOME` es suficiente).

Para crear una variable de usuario en PowerShell (abre una terminal nueva después):

```powershell
setx BUNDLETOOL_JAR "C:\Android\Tools\Bundletool\bundletool.jar"
```

> `setx` trunca valores de más de 1024 caracteres. **No** lo uses para modificar `PATH`; edítalo desde "Variables de entorno" de Windows.

## 8. Verificación completa del entorno

Ejecutar en una terminal nueva, desde la raíz del proyecto:

```powershell
node -v; npm -v; java -version; git --version
echo $env:JAVA_HOME; echo $env:ANDROID_HOME; echo $env:BUNDLETOOL_JAR
adb version
sdkmanager --version
java -jar $env:BUNDLETOOL_JAR version
npx expo --version
eas --version
npm ci                      # solo en un clon nuevo; instala exactamente lo que fija package-lock.json
node scripts/signing.cjs tools
npm run doctor
```

`node scripts/signing.cjs tools` confirma que encuentra `java`, `keytool`, `jarsigner`, `apksigner.jar`, `aapt2` y `bundletool`.

Siguiente paso: [02 — Configuración del Android SDK](02-CONFIGURACION-ANDROID-SDK.md).
