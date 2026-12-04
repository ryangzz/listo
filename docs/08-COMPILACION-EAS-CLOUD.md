# 08 — Compilación en EAS Cloud

EAS Build compila en servidores de Expo. En LISTO se usó para validar que una compilación remota es **compatible** con las locales (misma firma, instalaciones cruzadas sin desinstalar).

## Configuración del proyecto

| Elemento | Valor | Archivo |
|---|---|---|
| Cuenta / proyecto | `tvcenlinea` / `LISTO` | expo.dev |
| `projectId` | `expo.extra.eas.projectId` | `app.json` |
| Versión mínima de EAS CLI | `>= 28.0.0` | `eas.json` |
| Fuente de versiones | `"appVersionSource": "local"` (usa `app.json`) | `eas.json` |
| Exclusiones de subida | `.easignore` | raíz |

Comandos de sesión:

```powershell
eas whoami
eas login
```

## Perfiles

| Perfil | Configuración | Resultado | Estado |
|---|---|---|---|
| `development` | `developmentClient: true`, `distribution: internal` | APK Development (dev client) | **Solo configurado.** Nunca se compiló en EAS; el Development se compila localmente |
| `preview` | `distribution: internal`, `android.buildType: apk` | APK Release instalable | **Probado** (versiones 1.0.1 y 1.0.2) |
| `production` | `autoIncrement: false`, `android.buildType: app-bundle` | AAB para Google Play | **Solo configurado.** Nunca se compiló ni se envió |
| `submit.production` | Vacío | — | **Sin configurar** (no hay cuenta de servicio de Play) |

## Versionado local

- `appVersionSource: local` + `autoIncrement: false`: EAS usa exactamente `expo.version` y `expo.android.versionCode` de `app.json` y no los modifica.
- Por lo tanto, antes de una compilación EAS que se vaya a distribuir, sube la versión **localmente** con el administrador de versiones ([05](05-ADMINISTRADOR-VERSIONES.md)).
- No uses el versionado remoto de EAS en este proyecto: habría dos fuentes de verdad.

## Credenciales remotas

- EAS firma con el keystore guardado en sus servidores para este proyecto, que es **el mismo** keystore de subida usado localmente (huellas coincidentes; ver [06](06-FIRMA-DIGITAL.md#credenciales-remotas-de-eas)).
- En EAS **no** se usa `-PuseLocalSigning`, así que Gradle no lee `credentials.json`; EAS inyecta su propia configuración de firma.
- `credentials.json` y `credentials/` están en `.easignore`: **nunca** se suben con el código.

## Exclusiones mediante `.easignore`

Cuando existe `.easignore`, EAS lo usa **en lugar de** `.gitignore`. Por eso repite todas las exclusiones de `.gitignore` y agrega:

| Grupo | Ejemplos |
|---|---|
| Credenciales | `credentials.json`, `credentials/`, `*.jks`, `*.keystore` (excepto `debug.keystore`), `.env`, `.env.*` |
| Artefactos y cachés Android | `/android/**/build/`, `/android/**/.gradle/`, `/android/**/.cxx/`, `local.properties`, `*.jsbundle` |
| Archivos locales | `/.git/`, `/.vscode/`, `/.claude/`, `/.adb-device.json`, `/artifacts/`, `*.apk`, `*.aab` |
| Administrador de versiones | `/.version.lock`, `/.*.version-backup`, `/.*.version-tmp-*` |

Al agregar una exclusión a `.gitignore`, agrégala también a `.easignore`.

## Compilar y descargar

```powershell
npm run version:check
eas build --platform android --profile preview
```

> La compilación consume cuota de la cuenta de Expo y sube el código del proyecto (filtrado por `.easignore`) a los servidores de Expo.

Al terminar, EAS muestra la URL de la compilación. Descarga el APK desde esa página y guárdalo en `artifacts/` con la versión en el nombre (ej. `artifacts/listo-eas-preview-1.0.2.apk`).

Última compilación EAS registrada (preview, 1.0.2): https://expo.dev/accounts/tvcenlinea/projects/LISTO/builds/819a1cc1-23da-47c8-80e6-7df6f783d4e1

## Verificación de APK remotos

```powershell
npm run signing:verify:apk -- artifacts/listo-eas-preview-1.0.2.apk              # firma y huella
npm run signing:verify:apk -- artifacts/listo-eas-preview-1.0.2.apk --current    # además identidad y versión = app.json
```

El modo `--current` solo pasa si `app.json` sigue en la misma versión que el APK descargado.

## Compatibilidad con compilaciones locales

| Aspecto | Local (`build:apk`) | EAS (`preview`) |
|---|---|---|
| Firma | Keystore de subida | Mismo keystore (misma huella) |
| Application ID | `com.tvcenlinea.LISTO` | `com.tvcenlinea.LISTO` |
| Versión | `app.json` | `app.json` |
| Arquitecturas | `arm64-v8a` | Las cuatro (`armeabi-v7a`, `arm64-v8a`, `x86`, `x86_64`) |
| Tamaño (1.0.2) | 31.60 MiB | 95.25 MiB |

La diferencia de tamaño se debe a las arquitecturas: EAS no recibe `-PreactNativeArchitectures` y usa el valor de `gradle.properties` (las cuatro). Verificado el 4 de diciembre de 2026 listando las carpetas `lib/` de ambos APK.

## Instalaciones cruzadas

Como la firma y el Application ID coinciden, se validó (fase 6) la secuencia **local → EAS → local** con `adb install -r`, sin desinstalar y conservando los datos de la app. Reglas:

- Cada instalación debe tener un Version Code **igual o mayor** al instalado (Android rechaza bajar de versión).
- Usa `npm run android:info` para confirmar qué versión quedó instalada.
- Para instalar un APK de EAS con el administrador: `node scripts/adb-device.cjs install -r artifacts/<archivo>.apk` (verifica primero la firma).

## Advertencias: carpeta `android/` mantenida manualmente

- Como `android/` existe, EAS **no** ejecuta `expo prebuild`: compila la carpeta tal como está. Los cambios nativos de `app.json` (ícono, splash, `scheme`, plugins) **no** se aplican en EAS si no se reflejan antes en `android/` (ver [03](03-FLUJO-DESARROLLO.md#cuándo-basta-con-guardar-y-cuándo-hay-que-recompilar)).
- El repositorio todavía **no** tiene commits y `android/` aparece como no rastreada (ver [13](13-RESULTADOS-VALIDACION.md#limitaciones-e-incidencias)). Las compilaciones EAS de la fase 6 funcionaron en ese estado, pero no hay un historial que permita reproducir exactamente qué se compiló. Confirmar el proyecto en Git (incluida `android/`) es un paso pendiente.
- Nunca ejecutes `npx expo prebuild --clean` sin autorización: regeneraría `android/` y perdería la firma local, los sufijos `.dev`/`-dev` y la lectura de versiones desde `app.json`.
