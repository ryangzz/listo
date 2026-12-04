# 03 — Flujo de desarrollo cotidiano

Desarrollo con una **Development build** propia (`expo-dev-client`) instalada en un teléfono físico, conectada a Metro por USB mediante ADB Reverse. No se usa Expo Go ni emuladores.

## Development y Release: dos apps distintas en el mismo teléfono

| | Development | Release |
|---|---|---|
| Application ID | `com.tvcenlinea.LISTO.dev` | `com.tvcenlinea.LISTO` |
| Version Name | `1.0.2-dev` | `1.0.2` |
| Version Code | 3 | 3 |
| Origen de los sufijos | `applicationIdSuffix ".dev"` y `versionNameSuffix "-dev"` en `android/app/build.gradle` (tipo `debug`) | — |
| Firma | `android/app/debug.keystore` (certificado público de depuración) | Keystore de subida del laboratorio (ver [06](06-FIRMA-DIGITAL.md)) |
| JavaScript | Lo sirve Metro en tiempo real | Empaquetado dentro del APK (Hermes) |
| Necesita Metro | Sí | **No** (validado: funciona sin USB ni Metro) |
| Fast Refresh | Sí | No |
| Compilación | `npm run dev:build` | `npm run build:apk` (ver [07](07-COMPILACION-LOCAL.md)) |

Como el Application ID es distinto, ambas apps **conviven** instaladas: tienen ícono, datos (AsyncStorage) y firma independientes. Instalar una nunca reemplaza ni borra los datos de la otra.

## Primera vez (o después de un cambio nativo)

Requisitos: entorno de [01](01-INSTALACION-ENTORNO.md) y [02](02-CONFIGURACION-ANDROID-SDK.md), teléfono con Depuración USB activa y seleccionado con el administrador ADB ([04](04-ADMINISTRADOR-ADB.md)).

```powershell
npm run android:select     # una vez por equipo/teléfono
npm run dev:setup          # = dev:build + dev:install + dev:reverse
npm run dev:start          # terminal 1: Metro (se queda abierta)
npm run dev:launch         # terminal 2: abre la app .dev conectada a Metro
```

| Script | Qué hace |
|---|---|
| `dev:build` | `gradlew assembleDebug` solo para `arm64-v8a`, 2 workers, sin daemon. **No** usa `--offline` (puede descargar dependencias). Genera `android/app/build/outputs/apk/debug/app-debug.apk`. |
| `dev:install` | Instala ese APK con `adb install -r` en el dispositivo seleccionado (conserva datos). |
| `dev:reverse` | `adb reverse tcp:8081 tcp:8081`: el puerto 8081 del teléfono apunta al 8081 de la PC por el cable USB. |
| `dev:start` | `expo start --dev-client --localhost`: Metro escucha solo en `localhost`, no en la red Wi-Fi. |
| `dev:launch` | Abre la app `.dev` con el enlace `miprimeraapp://?__expo_url=http://127.0.0.1:8081`, que le indica a qué Metro conectarse. |
| `dev:connect` | `dev:reverse` + `dev:launch` (después de reconectar el cable). |
| `dev:stop` / `dev:restart` | Cierra a la fuerza la app `.dev` / la cierra y la vuelve a abrir conectada. |
| `dev:info` | Versión, versionCode, SDK, fechas y PID de la app `.dev` instalada. |

### Por qué `--localhost` + ADB Reverse

- Metro no queda expuesto en la red local.
- No depende de que PC y teléfono estén en la misma Wi-Fi, ni del firewall de Windows.
- El reenvío de `adb reverse` se pierde al desconectar el cable o reiniciar el servidor ADB: en ese caso ejecuta `npm run dev:connect`.

## Ciclo diario

```powershell
npm run dev:start          # terminal 1
npm run dev:connect        # terminal 2 (reverse + abrir la app)
```

Edita archivos de `src/` y guarda: Fast Refresh aplica el cambio en segundos conservando el estado de los componentes cuando es posible.

- Recarga completa: tecla `r` en la terminal de Metro.
- Menú de desarrollo: tecla `m` en la terminal de Metro, o agitar el teléfono.
- Reinicio de la app: `npm run dev:restart`.

## Cuándo basta con guardar y cuándo hay que recompilar

| Cambio | Acción |
|---|---|
| Archivos `.ts` / `.tsx` / `.js` de `src/` | Nada: Fast Refresh |
| Imágenes u otros recursos importados desde JavaScript | Normalmente Fast Refresh; si no aparece, recarga con `r` |
| Dependencia **solo JavaScript** | `npx expo install <paquete>` (con autorización, ver [AGENTS.md](../AGENTS.md)) y reiniciar Metro |
| Dependencia con **código nativo** | Recompilar: `npm run dev:setup` |
| Cualquier archivo de `android/` (Gradle, `AndroidManifest.xml`, recursos, `gradle.properties`) | Recompilar |
| `app.json`: `version` o `android.versionCode` | Recompilar (Gradle los lee de `app.json` al compilar) |
| `app.json`: nombre, ícono, splash, `scheme`, `package`, plugins | **Ver advertencia** |
| Actualización del Expo SDK o de React Native | Proyecto aparte con autorización; recompilar todo |

> **Advertencia — carpeta `android/` mantenida manualmente.** LISTO **no** regenera `android/` con `expo prebuild` (contiene la firma local y los sufijos de Development). Por eso, los campos nativos de `app.json` (ícono, splash, `scheme`, `package`, plugins) **no** se aplican solos a `android/`: el cambio debe reflejarse también a mano en `android/` y recompilarse. Por la misma razón está desactivada la comprobación `appConfigFieldsNotSyncedCheck` de Expo Doctor en `package.json`. Nunca ejecutes `npx expo prebuild --clean` sin autorización: borraría esta configuración.

## Logs

| Necesidad | Comando |
|---|---|
| `console.log` de la app | Terminal de Metro |
| Logs del dispositivo en tiempo real (Ctrl+C para salir) | `npm run android:logs` |
| Solo JavaScript y errores nativos | `npm run android:logs -- ReactNativeJS:V AndroidRuntime:E *:S` |
| Solo el proceso de la app | `npm run dev:info` (PID) y `npm run android:logs -- --pid=<PID>` |
| Último cierre inesperado | `npm run android:logs:crash` |

`logcat` contiene datos de **todas** las apps del teléfono: revisa la salida antes de compartirla (ver [04](04-ADMINISTRADOR-ADB.md#logs)).

## Problemas frecuentes

| Síntoma | Ver |
|---|---|
| La app `.dev` muestra pantalla en blanco o no conecta | [10 — Metro sin conexión](10-SOLUCION-DE-PROBLEMAS.md#metro-sin-conexión-o-pantalla-inicial-en-blanco) |
| El dispositivo aparece `offline` / `unauthorized` | [10 — ADB](10-SOLUCION-DE-PROBLEMAS.md#dispositivo-offline-o-unauthorized) |
| Fast Refresh no aplica un cambio nativo | Es lo esperado: recompila |
