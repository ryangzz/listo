# 13 — Resultados de validación

Registro de los resultados reales del laboratorio. Cada dato indica su tipo:

- **Reportado**: resultado de las fases 1 a 6; no se volvió a ejecutar en la fase 7.
- **Verificado (fase 7)**: comprobado el 4 de diciembre de 2026 sin compilar ni instalar nada (comandos de solo lectura, pruebas y archivos existentes).

## Identidad y versión

| Dato | Valor | Tipo |
|---|---|---|
| Versión Release | 1.0.2 (3) | Verificado (fase 7): `npm run version:check` |
| Versión Development | 1.0.2-dev (3) | Reportado; coherente con `versionNameSuffix "-dev"` en Gradle |
| Application ID Release / Development | `com.tvcenlinea.LISTO` / `com.tvcenlinea.LISTO.dev` | Verificado (fase 7): configuración |
| Dispositivo de prueba | Samsung Galaxy A15 (`SM-A155M`) | Reportado; modelo coincide con `.adb-device.json` |

## Compilaciones

| Resultado | Tipo |
|---|---|
| APK Release local (`arm64-v8a`) compilado e instalado | Reportado |
| APK Development local compilado e instalado | Reportado |
| AAB Release local compilado | Reportado |
| APK `preview` en EAS Cloud (1.0.1 y 1.0.2) | Reportado; APK presentes en `artifacts/` |
| Perfiles EAS `development` y `production` | **No ejecutados** (solo configurados) |

Última compilación EAS: https://expo.dev/accounts/tvcenlinea/projects/LISTO/builds/819a1cc1-23da-47c8-80e6-7df6f783d4e1

## Tamaños

| Artefacto | Tamaño | Tipo |
|---|---|---|
| APK Release local `arm64-v8a` (1.0.2) | 31.60 MiB (33 137 712 bytes) | Verificado (fase 7): `android/app/build/outputs/apk/release/app-release.apk` |
| APK EAS `preview` (1.0.2) | 95.25 MiB (99 878 850 bytes) | Verificado (fase 7): `artifacts/listo-eas-preview-1.0.2.apk` |
| Reducción del APK local frente al de EAS | ≈ 66.82 % (1 − 31.60 / 95.25) | Verificado (fase 7): cálculo |
| AAB Release local `arm64-v8a` (archivo en disco) | 24.90 MiB | Observado en fase 7 (archivo del 4 dic 2026, 15:03); no forma parte de los datos confirmados previamente |
| APK Development (archivo en disco) | 91.68 MiB | Observado en fase 7; sin minificar e incluye herramientas de depuración |

Causa de la diferencia local/EAS — **verificada (fase 7)**: el APK local contiene solo `lib/arm64-v8a`; el de EAS contiene `arm64-v8a`, `armeabi-v7a`, `x86` y `x86_64` (27 bibliotecas nativas por arquitectura en ambos).

## Tiempos

| Medición | Valor | Tipo |
|---|---|---|
| Compilación incremental Development | 1 min 20 s | Reportado |
| Compilación incremental AAB | 1 min 5 s | Reportado |
| Bundling de Metro | 14.207 s | Reportado |
| Compilación completa desde cero | No medida | — |
| Duración de la compilación en EAS | No registrada | — |

## Firma e instalación

| Resultado | Tipo |
|---|---|
| Huella SHA-256 local = huella de EAS | Reportado (la huella esperada está en `signing.expected.json`) |
| Instalaciones cruzadas local → EAS → local sin desinstalar | Reportado |
| Release funciona sin Metro ni USB | Reportado |
| Persistencia de datos (AsyncStorage) tras actualizar | Reportado |
| Rechazo de un APK 1.0.1 (2) en modo estricto con `app.json` en 1.0.2 (3) | Reportado (ejemplo documentado en `scripts/signing.md`) |

## Desarrollo

| Resultado | Tipo |
|---|---|
| Development con Metro + ADB Reverse | Reportado |
| Fast Refresh | Reportado |
| Restauración del código tras las pruebas funcionales | Reportado |

## Pruebas automatizadas y calidad

Ejecutadas en la fase 7 (4 de diciembre de 2026), Node.js 26.14.0:

| Comando | Resultado | Tipo |
|---|---|---|
| `npm run test:adb` | 20 pruebas, 20 aprobadas, 0 fallidas | Verificado (fase 7) |
| `npm run test:version` | 66 pruebas, 66 aprobadas, 0 fallidas | Verificado (fase 7) |
| `npm run test:signing` | 53 pruebas, 53 aprobadas, 0 fallidas | Verificado (fase 7) |
| **Total** | **139 pruebas aprobadas** | Verificado (fase 7) |
| `npm run version:check` | Sincronizado y válido (1.0.2 / 3 en `app.json`, `package.json` y `package-lock.json`) | Verificado (fase 7) |
| `npm run doctor` | 19/19 comprobaciones aprobadas (`appConfigFieldsNotSyncedCheck` desactivada a propósito) | Verificado (fase 7) |
| `npm run lint` | Sin errores ni advertencias (código 0) | Verificado (fase 7) |
| `npm run lint:scripts` | Sin errores ni advertencias (código 0) | Verificado (fase 7) |
| `npx tsc --noEmit` | Sin errores (código 0) | Verificado (fase 7) |

## Validaciones no realizadas

- Subida a Google Play Console (ni pruebas internas): no hay evidencia de aceptación de un AAB.
- Instalación de un AAB en el dispositivo mediante Bundletool (`build-apks` / `install-apks`).
- Perfiles EAS `development` y `production`; `eas submit`.
- APK universal local (`build:apk:universal`) y AAB de cuatro arquitecturas (`build:aab:production`): configurados, sin resultados registrados.
- Más de un dispositivo físico, otras versiones de Android, conexión inalámbrica de ADB en uso real.
- iOS (no hay equipo macOS ni carpeta `ios/`).
- Compilación limpia en un equipo nuevo siguiendo solo esta documentación.
- Restauración de un respaldo del keystore.
- Pruebas automatizadas de la app (`src/`): no existen; solo hay pruebas de los administradores.

## Limitaciones e incidencias

- **Git sin commits**: el repositorio está en la rama `main` sin ningún commit; `android/`, `scripts/`, `src/` (parte) y otros archivos aparecen como no rastreados. No hay historial que permita reproducir una compilación anterior.
- **Configuración fuera del repositorio**: `android.cmakeVersion=3.31.6` (`%USERPROFILE%\.gradle\gradle.properties`), variables de entorno y `.wslconfig` no viajan con el proyecto.
- **`android:validate:aab`** usa una ruta fija de Bundletool en lugar de `BUNDLETOOL_JAR`.
- **Esquema `miprimeraapp`**: resto de la plantilla inicial, usado por `dev:launch`.
- **Incidencias transitorias** (ETIMEDOUT, dispositivo `offline`/`unauthorized`, `INSTALL_FAILED_VERIFICATION_FAILURE`, descargas lentas): se resolvieron reconectando o repitiendo; sus causas exactas no quedaron registradas. Ver [10](10-SOLUCION-DE-PROBLEMAS.md).
- **Memoria**: configuración condicionada por 16 GB de RAM; pendiente de fase 8 ([09](09-OPTIMIZACION-RECURSOS.md#pendiente-fase-8)).
