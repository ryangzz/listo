# 07 — Compilación local (APK y AAB)

Todas las compilaciones locales se ejecutan con scripts de `package.json`, que llaman a `android\gradlew.bat` con parámetros fijos y encadenan validaciones previas y posteriores. Requiere el entorno de [01](01-INSTALACION-ENTORNO.md) y [02](02-CONFIGURACION-ANDROID-SDK.md), y para Release, las credenciales locales de [06](06-FIRMA-DIGITAL.md).

## Scripts disponibles

| Script | Tarea Gradle | Arquitecturas | Red | Validación previa | Validación posterior |
|---|---|---|---|---|---|
| `dev:build` | `assembleDebug` | `arm64-v8a` | En línea | — | — |
| `build:apk` | `assembleRelease` | `arm64-v8a` | `--offline` | `release:preflight` | `signing:verify:apk:current` |
| `build:apk:online` | `assembleRelease` | `arm64-v8a` | En línea | `release:preflight` | `signing:verify:apk:current` |
| `build:apk:universal` | `assembleRelease` | `armeabi-v7a, arm64-v8a, x86, x86_64` | `--offline` | `release:preflight` | `signing:verify:apk:current` |
| `build:aab` | `bundleRelease` | `arm64-v8a` | `--offline` | `release:preflight` | `signing:verify:aab:current` |
| `build:aab:online` | `bundleRelease` | `arm64-v8a` | En línea | `release:preflight` | `signing:verify:aab:current` |
| `build:aab:production` | `bundleRelease` | Las cuatro | `--offline` | `release:preflight` | `signing:verify:aab:current` |

Parámetros comunes de Release: `--no-daemon --max-workers=2 -PuseLocalSigning=true --console=plain` (ver [09](09-OPTIMIZACION-RECURSOS.md) para el motivo de los límites).

`release:preflight` = `version:check` (versiones sincronizadas) + `signing:check` (credenciales, contraseñas y huella del keystore). Si algo falla, la cadena `&&` se detiene **antes** de compilar.

## Compilaciones offline y online

- `--offline`: Gradle no accede a la red y usa solo la caché `%USERPROFILE%\.gradle\caches`. Es más rápido y reproducible, pero **falla** si falta alguna dependencia (ver [10](10-SOLUCION-DE-PROBLEMAS.md#dependencias-no-disponibles-en-modo-offline)).
- Usa la variante `:online` la primera vez en un equipo, después de cambiar dependencias o el Expo SDK, o si la compilación offline reporta dependencias faltantes.
- `dev:build` siempre es en línea.

## ARM64 y universal

| | `arm64-v8a` (por defecto en los scripts) | Universal (cuatro ABIs) |
|---|---|---|
| Dispositivos | Teléfonos de 64 bits actuales (incluye el Samsung Galaxy A15 del laboratorio) | También 32 bits (`armeabi-v7a`) y x86 / x86_64 (emuladores, algunos Chromebooks) |
| Tamaño y tiempo | Menor | Mayor (código nativo ×4) |
| Uso | Pruebas internas | Distribución amplia |

`gradle.properties` declara las cuatro arquitecturas por defecto; los scripts las sobrescriben con `-PreactNativeArchitectures`.

## APK Release

```powershell
npm run build:apk            # compilar y verificar
npm run android:install      # verificar (estricto) e instalar en el dispositivo seleccionado
npm run android:launch       # abrir la app
npm run android:release      # las tres cosas en cadena
npm run android:info         # confirmar versión instalada
```

El APK Release funciona sin Metro ni cable USB (JavaScript empaquetado con Hermes). R8 (`android.enableMinifyInReleaseBuilds=true`) y la compresión de PNG están activos en Release.

## APK Development

```powershell
npm run dev:build
npm run dev:install
```

Firmado con `debug.keystore`, Application ID `.dev`; necesita Metro. Ver [03](03-FLUJO-DESARROLLO.md).

## AAB (Android App Bundle)

```powershell
npm run build:aab                 # arm64-v8a: pruebas de estructura y firma
npm run build:aab:production      # cuatro arquitecturas: candidato para Google Play
npm run android:validate:aab      # bundletool validate (estructura)
```

- `signing:verify:aab:current` necesita `BUNDLETOOL_JAR` para leer el manifiesto del AAB.
- `android:validate:aab` usa la ruta fija `C:/Android/Tools/Bundletool/bundletool.jar` en lugar de `BUNDLETOOL_JAR` (inconsistencia conocida; ver [11](11-CHECKLIST-NUEVOS-PROYECTOS.md#configuraciones-específicas-de-windows)).
- Un AAB **no** se instala directamente con `adb install`. Para probarlo en un dispositivo habría que generar un conjunto de APK con Bundletool (`build-apks` + `install-apks`); este flujo **no** se ha validado en el laboratorio.

## Diferencias entre APK y AAB

| | APK | AAB |
|---|---|---|
| Instalación directa | Sí (`adb install`, archivo compartido) | No |
| Google Play | Ya no se acepta para apps nuevas | Formato requerido |
| Quién genera los APK finales | Nosotros | Google Play (APK optimizados por dispositivo) |
| Firma final en el dispositivo | La nuestra | La clave de firma de Google (si se usa Play App Signing) |

## Validaciones

Antes de compilar (automático): `version:check` + `signing:check`.

Después de compilar (automático): firma íntegra, un solo firmante, huella esperada, sin certificado Debug, y Application ID + Version Name + Version Code iguales a `app.json`.

Manuales opcionales:

```powershell
npm run signing:verify:apk -- artifacts/<archivo>.apk     # artefacto histórico (solo firma)
npm run android:signing                                    # signingReport de Gradle
```

> `android:signing` (signingReport de Gradle) muestra la **ruta del keystore y el alias** (no las contraseñas). No compartas esa salida.

## Ubicación de artefactos

| Artefacto | Ruta |
|---|---|
| APK Release | `android/app/build/outputs/apk/release/app-release.apk` |
| APK Development | `android/app/build/outputs/apk/debug/app-debug.apk` |
| AAB Release | `android/app/build/outputs/bundle/release/app-release.aab` |
| Copias manuales y descargas de EAS | `artifacts/` (excluida de Git y EAS; organizada a mano) |

Cada compilación sobrescribe el artefacto anterior en `android/app/build/outputs/`. Si necesitas conservar uno, cópialo a `artifacts/` con la versión en el nombre (ej. `listo-1.0.2-arm64.apk`).

## Consideraciones para Google Play

- Un AAB que pasa `bundletool validate` y la verificación de firma es **estructuralmente correcto**, pero eso **no garantiza** que Google Play lo acepte. Play Console aplica validaciones propias (nivel de API objetivo, permisos, política de datos, ficha de la tienda, Version Code no usado, firma de la clave de subida registrada, etc.).
- Para Play usa `build:aab:production` (todas las arquitecturas) o el perfil `production` de EAS.
- LISTO no se ha subido a Google Play: no hay resultados de aceptación.
