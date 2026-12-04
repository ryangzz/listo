# LISTO — Laboratorio de desarrollo móvil

LISTO es una app de **laboratorio** (listas de tareas con cantidades y unidades de medida) creada para preparar, validar y estandarizar el entorno de desarrollo React Native + Expo antes de iniciar proyectos móviles comerciales. **No** es la app del ecommerce.

Lo que el laboratorio deja listo para reutilizar:

- Desarrollo en Windows con dispositivo físico, sin Android Studio ni emuladores.
- Compilación local de APK y AAB firmados, y compilación en EAS Cloud con la misma firma.
- Tres administradores en Node.js con 139 pruebas automatizadas: dispositivos ADB, versiones y firma digital.
- Documentación en [`docs/`](docs/00-INDICE.md).

## Stack tecnológico

| Área | Tecnología |
|---|---|
| Framework | Expo SDK 58, React Native 0.88.1, React 19.3, TypeScript 6 |
| Navegación | Expo Router (rutas en `src/app/`) |
| Estado y datos | Context + reducer; AsyncStorage |
| Desarrollo | `expo-dev-client`, Metro, ADB Reverse |
| Android | Carpeta `android/` mantenida manualmente, Gradle 9.4.1, Hermes, R8 |
| Distribución | Gradle local y EAS Build |
| Herramientas propias | `scripts/adb-device.cjs`, `scripts/version.cjs`, `scripts/signing.cjs` |

## Requisitos

Windows con Node.js y npm, JDK 17, Git, Android SDK por línea de comandos (`C:\Android\Sdk`), Bundletool, EAS CLI y un teléfono Android con Depuración USB. Versiones exactas y pasos: [01 — Instalación del entorno](docs/01-INSTALACION-ENTORNO.md) y [02 — Android SDK](docs/02-CONFIGURACION-ANDROID-SDK.md).

## Inicio rápido (Development)

```powershell
npm ci                     # dependencias exactas de package-lock.json
npm run android:select     # elegir el teléfono conectado por USB
npm run dev:setup          # compilar e instalar la app Development + adb reverse
npm run dev:start          # terminal 1: Metro
npm run dev:launch         # terminal 2: abrir la app conectada a Metro
```

Detalle: [03 — Flujo de desarrollo](docs/03-FLUJO-DESARROLLO.md).

## Comandos más utilizados

| Comando | Para qué |
|---|---|
| `npm run dev:start` / `dev:connect` / `dev:restart` | Metro, reconectar, reiniciar la app Development |
| `npm run android:diagnose` | Estado de dispositivos ADB |
| `npm run android:logs` / `android:logs:crash` | Logs del dispositivo |
| `npm run android:info` / `dev:info` | Versión instalada de Release / Development |
| `npm run version:check` / `version:patch` | Comprobar / incrementar la versión |
| `npm run release:preflight` | Versión + credenciales de firma antes de compilar |
| `npm run build:apk` / `build:aab` | Compilación Release local firmada y verificada |
| `npm run android:release` | Compilar, verificar, instalar y abrir Release |
| `npm run test:adb` / `test:version` / `test:signing` | Pruebas de los administradores |
| `npm run lint` / `lint:scripts` / `npx tsc --noEmit` / `npm run doctor` | Calidad |

## Development y Release

| | Development | Release |
|---|---|---|
| Application ID | `com.tvcenlinea.LISTO.dev` | `com.tvcenlinea.LISTO` |
| Versión | `1.0.2-dev (3)` | `1.0.2 (3)` |
| JavaScript | Desde Metro (Fast Refresh) | Empaquetado en el APK |
| Firma | `debug.keystore` | Keystore de subida del laboratorio |

Ambas apps conviven en el teléfono con datos independientes.

## Documentación

Índice completo y rutas de lectura: [docs/00-INDICE.md](docs/00-INDICE.md).

| | |
|---|---|
| Instalación | [01 Entorno](docs/01-INSTALACION-ENTORNO.md) · [02 Android SDK](docs/02-CONFIGURACION-ANDROID-SDK.md) |
| Desarrollo | [03 Flujo](docs/03-FLUJO-DESARROLLO.md) · [04 ADB](docs/04-ADMINISTRADOR-ADB.md) |
| Distribución | [05 Versiones](docs/05-ADMINISTRADOR-VERSIONES.md) · [06 Firma](docs/06-FIRMA-DIGITAL.md) · [07 Local](docs/07-COMPILACION-LOCAL.md) · [08 EAS](docs/08-COMPILACION-EAS-CLOUD.md) |
| Entorno y problemas | [09 Recursos](docs/09-OPTIMIZACION-RECURSOS.md) · [10 Solución de problemas](docs/10-SOLUCION-DE-PROBLEMAS.md) |
| Proyectos nuevos | [11 Checklist](docs/11-CHECKLIST-NUEVOS-PROYECTOS.md) · [12 Metodología con IA](docs/12-METODOLOGIA-DESARROLLO-IA.md) |
| Resultados | [13 Resultados de validación](docs/13-RESULTADOS-VALIDACION.md) |

Instrucciones para agentes de IA: [AGENTS.md](AGENTS.md).

## Estado actual

- Versión 1.0.2 (3). Fases 1 a 7 completadas (fase 7: documentación).
- Validado: APK Release, APK Development y AAB locales; APK `preview` en EAS con la misma firma; instalaciones cruzadas; Release sin Metro; Fast Refresh.
- No validado: Google Play, perfiles EAS `development` y `production`, iOS.
- Pendiente (fase 8): ajuste de memoria tras la ampliación de RAM ([09](docs/09-OPTIMIZACION-RECURSOS.md#pendiente-fase-8)).
- Detalle: [13 — Resultados](docs/13-RESULTADOS-VALIDACION.md).

## Advertencias de seguridad

- `credentials.json`, `credentials/` y los keystores **nunca** se versionan ni se suben a EAS (excluidos en `.gitignore` y `.easignore`). No los compartas en chats, tickets ni herramientas de IA.
- El keystore y las credenciales de LISTO **no** se reutilizan en ninguna app comercial.
- `signing.expected.json` contiene una huella **pública**; sí se versiona.
- `logcat` incluye datos de todas las apps del teléfono: revísalo antes de compartirlo.
- No ejecutes `npx expo prebuild --clean`: la carpeta `android/` se mantiene a mano y contiene la configuración de firma.

## Licencia

Ver [LICENSE](LICENSE).
