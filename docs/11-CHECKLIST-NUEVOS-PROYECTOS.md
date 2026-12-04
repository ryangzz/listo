# 11 — Checklist para nuevos proyectos

Guía para iniciar una app móvil comercial (por ejemplo, la app de movilidad del ecommerce) aprovechando la experiencia de LISTO **sin** copiar su identidad ni sus credenciales.

> **Reglas que no tienen excepción**
> - Nunca reutilizar el keystore, `credentials.json`, la huella esperada ni las credenciales remotas de EAS de LISTO.
> - Nunca copiar el `projectId` de EAS, el Application ID (`com.tvcenlinea.LISTO`), el esquema (`miprimeraapp`), el `slug`, el nombre, los íconos ni el splash de LISTO.
> - No copiar la carpeta `android/` de LISTO: se genera para el nuevo proyecto y se le aplican los cambios descritos abajo.

## 1. Identidad

- [ ] Nombre visible de la app.
- [ ] `slug` de Expo (minúsculas, sin espacios).
- [ ] **Application ID** definitivo (ej. `com.tvcenlinea.<app>`). Una vez publicado en Google Play **no se puede cambiar**. Recomendación: minúsculas (LISTO usa mayúsculas, `LISTO`, lo cual es válido pero poco convencional).
- [ ] Application ID de Development: el mismo + `.dev`.
- [ ] Esquema de enlaces profundos propio (no `miprimeraapp`, que es un resto de la plantilla).
- [ ] Cuenta y proyecto de Expo (EAS) del proyecto comercial.
- [ ] Ícono, ícono adaptable y splash propios.

## 2. Creación del proyecto

- [ ] Leer la documentación versionada de Expo del SDK vigente (ver [AGENTS.md](../AGENTS.md)): no asumir que lo de Expo SDK 58 sigue igual.
- [ ] Crear el proyecto con `create-expo-app` en una ruta corta y sin espacios (`C:\dev\<app>`).
- [ ] Eliminar el contenido de ejemplo de la plantilla y reemplazar el README.
- [ ] Generar `android/` **una sola vez** al inicio (`npx expo prebuild --platform android`), con autorización. A partir de ahí `android/` se mantiene a mano y se versiona en Git.

## 3. Dependencias

- [ ] Instalar dependencias solo con `npx expo install <paquete>` (versiones compatibles con el SDK).
- [ ] Incluir `expo-dev-client` para la Development build.
- [ ] No copiar la lista de dependencias de LISTO: incluye paquetes de la plantilla (`expo-glass-effect`, `@expo/ui`, `react-native-web`...) que el proyecto nuevo quizá no necesite.
- [ ] Sin actualizaciones automáticas: cada actualización es un cambio autorizado y probado.

## 4. Configuración

- [ ] `app.json`: identidad del punto 1, `version: "1.0.0"`, `android.versionCode: 1`.
- [ ] `eas.json`: copiar la estructura de perfiles de LISTO (`appVersionSource: local`, `autoIncrement: false`, `preview` = APK, `production` = AAB) y revisar la versión mínima de EAS CLI.
- [ ] `android/app/build.gradle`: aplicar los tres cambios de LISTO (ver [Cambios Gradle a portar](#cambios-gradle-a-portar)).
- [ ] `android/gradle.properties`: límites de memoria y workers según [09](09-OPTIMIZACION-RECURSOS.md) (usar los valores finales de la fase 8).
- [ ] `.gitignore` y `.easignore`: copiar los de LISTO y revisar.
- [ ] `package.json`: copiar los scripts y adaptar Application IDs, esquema y rutas (ver [matriz](#matriz-de-reutilización)).
- [ ] `package.json` → `expo.doctor.appConfigFieldsNotSyncedCheck.enabled: false` (porque `android/` se mantiene a mano).

### Cambios Gradle a portar

1. Leer `versionCode` y `versionName` de `app.json` (bloque `expoAppConfig` de LISTO).
2. Tipo `debug`: `applicationIdSuffix ".dev"` y `versionNameSuffix "-dev"`.
3. Firma Release local con `-PuseLocalSigning=true` (bloque "Firma Release local" y `signingConfigs.release` sin alternativa Debug).

Portarlos como cambios concretos sobre el `build.gradle` generado del proyecto nuevo, no reemplazando el archivo completo (tiene `namespace` y `applicationId` propios).

## 5. Versionado

- [ ] Copiar `scripts/version.cjs`, `version.test.cjs` y `version.md`.
- [ ] `npm run test:version` y `npm run version:check`.

## 6. ADB

- [ ] Copiar `scripts/adb-device.cjs`, `adb-device.test.cjs` y `adb-device.md`.
- [ ] `npm run test:adb`, `npm run android:select`.

## 7. Firma digital

- [ ] Generar un keystore **nuevo** para la app (contraseñas pedidas de forma interactiva, nunca en la línea de comandos; valores ficticios):

```powershell
keytool -genkeypair -v -keystore credentials\android\upload-keystore.jks -alias <alias-de-la-app> -keyalg RSA -keysize 2048 -validity 10000
```

- [ ] Crear `credentials.json` con el formato de [06](06-FIRMA-DIGITAL.md#credenciales-locales-credentialsjson).
- [ ] Respaldar keystore y contraseñas (ver [06 — Respaldo](06-FIRMA-DIGITAL.md#respaldo-seguro-de-credenciales)) **antes** de la primera compilación distribuida.
- [ ] Configurar las credenciales remotas de EAS con **ese mismo** keystore (`eas credentials`), y no dejar que EAS genere uno distinto sin decidirlo.
- [ ] Copiar `scripts/signing.cjs`, `signing.test.cjs` y `signing.md`; crear `signing.expected.json` con la huella pública obtenida de `npm run signing:check` y contrastada con `eas credentials`.
- [ ] `git check-ignore -v credentials.json credentials/android` debe mostrar las reglas de exclusión.
- [ ] Al publicar en Google Play: activar Firma de apps de Google Play; el keystore propio pasa a ser la clave de subida.

## 8. Desarrollo

- [ ] `npm run dev:setup`, `npm run dev:start`, `npm run dev:launch` (ver [03](03-FLUJO-DESARROLLO.md)).
- [ ] Comprobar Fast Refresh y la coexistencia de Development y Release.

## 9. Compilación local

- [ ] `npm run build:apk:online` (la primera vez), después `build:apk`.
- [ ] `npm run android:release` y validar sin Metro ni cable.
- [ ] `npm run build:aab` y `npm run android:validate:aab`.

## 10. EAS Cloud

- [ ] `eas init` (crea el `projectId` propio en `app.json`).
- [ ] `eas build --platform android --profile preview`.
- [ ] Verificar el APK descargado con `signing:verify:apk` y probar la instalación cruzada local ↔ EAS.

## 11. Git

- [ ] Primer commit temprano que incluya `android/` (LISTO llegó a la fase 7 sin commits; no repetirlo).
- [ ] Antes de cada commit: `git status` y comprobar que no aparecen credenciales, `.env`, APK ni AAB.
- [ ] Ramas para cambios; tags para versiones distribuidas (manuales: el administrador de versiones no los crea).

## 12. Seguridad

- [ ] Credenciales solo en `credentials/` y `credentials.json` (excluidos), y en el respaldo cifrado.
- [ ] Nunca pegar contraseñas, keystores ni `credentials.json` en chats, tickets ni herramientas de IA.
- [ ] Revisar `logcat` antes de compartirlo.
- [ ] Variables secretas de EAS como secretos de EAS, no en `app.json` ni en el código.

## 13. Pruebas

- [ ] `npm run test:adb`, `test:version`, `test:signing`.
- [ ] `npm run lint`, `npm run lint:scripts`, `npx tsc --noEmit`, `npm run doctor`.
- [ ] Definir el marco de pruebas de la app (LISTO no tiene pruebas de la app, solo de los administradores).

## 14. Documentación

- [ ] Copiar la estructura de `docs/` y reescribir el contenido con los datos del nuevo proyecto.
- [ ] `AGENTS.md` con la arquitectura del nuevo proyecto y las reglas generales de LISTO.
- [ ] `CLAUDE.md` que importe `AGENTS.md`.
- [ ] Registrar resultados reales en un documento como [13](13-RESULTADOS-VALIDACION.md).

---

## Matriz de reutilización

### Reutilizables directamente

| Archivo | Notas |
|---|---|
| `scripts/adb-device.cjs`, `.test.cjs`, `.md` | Genéricos; sin identificadores |
| `scripts/version.cjs`, `.test.cjs`, `.md` | Genéricos; requieren `app.json` (no `app.config.js`) |
| `scripts/signing.cjs`, `.test.cjs`, `.md` | Genéricos; requieren `app.json` y `credentials.json` con formato EAS |
| `eslint.config.js` | Incluye los globales de Node para `scripts/*.cjs` |
| `.vscode/settings.json`, `.vscode/extensions.json` | Preferencias del editor |
| `.claude/settings.json` | Habilita el plugin de Expo para Claude Code |

### Requieren adaptación

| Archivo | Qué adaptar |
|---|---|
| `package.json` (scripts) | `com.tvcenlinea.LISTO` y `.dev` en `android:launch`, `android:info`, `dev:info`, `dev:launch`, `dev:stop`; esquema `miprimeraapp` en `dev:launch`; ruta de Bundletool en `android:validate:aab`; lista de archivos de `lint:scripts` |
| `app.json` | Toda la identidad, `extra.eas.projectId` (lo genera `eas init`), versión inicial |
| `eas.json` | Revisar versión de CLI y perfiles; `submit` cuando exista cuenta de Play |
| `android/app/build.gradle` | Portar solo los [tres cambios](#cambios-gradle-a-portar) |
| `android/gradle.properties` | Memoria y workers según el equipo (fase 8) |
| `.gitignore`, `.easignore` | Copiar y revisar; mantener ambos sincronizados |
| `AGENTS.md`, `CLAUDE.md`, `README.md` | Reglas generales reutilizables; arquitectura y estado propios |
| `docs/` | Estructura reutilizable; contenido propio |

### Configuraciones específicas de Windows

| Elemento | Dónde | Notas |
|---|---|---|
| `cd android && gradlew.bat ...` | Scripts `build:*`, `dev:build`, `android:signing` | En macOS/Linux sería `./gradlew` |
| `C:/Android/Tools/Bundletool/bundletool.jar` | Script `android:validate:aab` | Ruta fija; conviene usar `BUNDLETOOL_JAR` como `signing.cjs` |
| `sdk.dir=C:/Android/Sdk` | `android/local.properties` | Local de cada equipo |
| `android.cmakeVersion=3.31.6` | `%USERPROFILE%\.gradle\gradle.properties` | Global del usuario; repetir en cada equipo |
| `LongPathsEnabled` | Registro de Windows | Global del sistema |
| `.wslconfig` | `%USERPROFILE%` | Global del usuario; afecta a Docker |
| Variables `JAVA_HOME`, `ANDROID_HOME`, `BUNDLETOOL_JAR`, `PATH` | Variables de usuario | Ver [01](01-INSTALACION-ENTORNO.md#7-variables-de-entorno) |

### Específicas de LISTO (no copiar)

| Elemento | Motivo |
|---|---|
| `src/` (app de listas de tareas) | Código del laboratorio |
| `assets/` | Branding de la plantilla/laboratorio |
| `com.tvcenlinea.LISTO`, `LISTO`, `miprimeraapp`, `projectId` de EAS | Identidad del laboratorio |
| Sección de arquitectura de `AGENTS.md` | Describe la app de tareas |
| Carpeta `android/` completa | Contiene `namespace`, `applicationId`, recursos e íconos de LISTO |

### Nunca deben copiarse

| Archivo | Motivo |
|---|---|
| `credentials.json`, `credentials/`, `*.jks` | Claves privadas y contraseñas de LISTO |
| Credenciales remotas de EAS de LISTO | Pertenecen al proyecto LISTO |
| `signing.expected.json` | Huella del certificado de LISTO (se crea una nueva) |
| `.adb-device.json` | Selección local de un dispositivo |
| `android/local.properties` | Ruta local del SDK |
| `artifacts/`, `*.apk`, `*.aab` | Compilaciones de LISTO |
| `node_modules/`, `.expo/`, `android/**/build/`, `android/**/.gradle/`, `android/**/.cxx/` | Generados |
| `android/app/debug.keystore` | Se genera con el proyecto nuevo (no es secreto, pero no hay razón para compartirlo) |
| `.env`, `.env.*` | Secretos locales |

### Dependencias y herramientas externas necesarias

| Herramienta | Versión de referencia (LISTO) | Documento |
|---|---|---|
| Node.js / npm | 26.14.0 / 11.21.3 | [01](01-INSTALACION-ENTORNO.md) |
| JDK | 17 (Microsoft Build of OpenJDK) | [01](01-INSTALACION-ENTORNO.md) |
| Git, VS Code, Claude Code | Ver [01](01-INSTALACION-ENTORNO.md#versiones-utilizadas-realmente) | [01](01-INSTALACION-ENTORNO.md) |
| EAS CLI y cuenta de Expo | 28.0.0 | [08](08-COMPILACION-EAS-CLOUD.md) |
| Android SDK: cmdline-tools, platform-tools, platform, build-tools, NDK, CMake | Según el Expo SDK del proyecto | [02](02-CONFIGURACION-ANDROID-SDK.md) |
| Bundletool | 1.18.3 | [02](02-CONFIGURACION-ANDROID-SDK.md) |
| Teléfono Android con Opciones de desarrollador | Samsung Galaxy A15 en LISTO | [04](04-ADMINISTRADOR-ADB.md) |
| Cuenta de Google Play Console | No usada en LISTO | [06](06-FIRMA-DIGITAL.md#clave-de-subida-y-clave-de-firma-de-google-play) |
