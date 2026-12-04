# Administrador de validación de firma Android

`scripts/signing.cjs` comprueba que las compilaciones Release estén firmadas con el certificado correcto **antes** de compilar, **después** de compilar y **antes** de instalar. Es una herramienta genérica: solo usa módulos nativos de Node.js y las herramientas del JDK y del Android SDK. No contiene rutas del equipo ni identificadores del proyecto.

Para llevarla a otro proyecto Expo:

1. Copia `signing.cjs`, `signing.test.cjs` y esta guía a `scripts/`.
2. Crea `signing.expected.json` con la huella SHA-256 **pública** del certificado de subida (ver [Huella esperada](#huella-esperada)).
3. Agrega los scripts de `package.json` (ver [Comandos](#comandos)).
4. Copia la validación de `credentials.json` de `android/app/build.gradle` (bloque "Firma Release local") y las exclusiones de [Información sensible](#información-sensible).

## Qué valida

| Comando | Valida | Falla si |
|---|---|---|
| `tools` | `java`, `keytool`, `jarsigner` y `apksigner.jar` | Falta alguna herramienta |
| `check` | Herramientas, `credentials.json`, keystore, contraseña del almacén, contraseña de la clave y huella del keystore | Cualquier punto falla o la huella del keystore no es la esperada |
| `verify-apk [archivo]` | Integridad de la firma (`apksigner verify`) y certificado | Firma inválida, sin firmantes, firmantes adicionales o desconocidos, salida incompleta, certificado Debug o huella diferente |
| `verify-aab [archivo]` | Integridad de la firma (`jarsigner -verify`) y certificado (`keytool -printcert -jarfile`) | Igual que `verify-apk`, más entradas sin firmar |
| `verify-apk --current` / `verify-aab --current` | Todo lo anterior **más** Application ID, Version Name y Version Code contra `app.json` | Además, si la identidad o la versión del artefacto no es la actual |
| `fingerprint <archivo>` | Solo **consulta** la huella de un `.apk` o `.aab` | No hay certificado |

## Modo normal y modo estricto (`--current`)

| | Normal (sin `--current`) | Estricto (`--current`) |
|---|---|---|
| Firma íntegra y huella SHA-256 esperada | Sí | Sí |
| Application ID = `expo.android.package` | No | Sí |
| Version Name = `expo.version` | No | Sí |
| Version Code = `expo.android.versionCode` | No | Sí |
| Uso | Artefactos históricos o descargados de EAS | Lo que se acaba de compilar o se va a instalar |

Un artefacto viejo con firma válida **pasa** el modo normal y **falla** el estricto. Ejemplo real (LISTO configurado en 1.0.2 (3)):

```text
Identidad esperada (app.json): com.tvcenlinea.LISTO 1.0.2 (3)
Identidad del artefacto: com.tvcenlinea.LISTO 1.0.1 (2)
ERROR: Version Name del artefacto (1.0.1) no coincide con app.json (1.0.2).
ERROR: Version Code del artefacto (2) no coincide con app.json (3).
```

La identidad del artefacto se lee con `aapt2 dump badging` (APK, Android SDK) y con `bundletool dump manifest` (AAB). Se exige exactamente una línea `package:` o un elemento `<manifest>` con los tres valores; si falta o se repite alguno, la validación falla.

## Reglas de validación de firmantes

Un código de salida 0 de la herramienta externa **no basta**. Cualquier salida incompleta, ambigua o inesperada hace fallar la validación:

- **apksigner**: se exige `Verifies`, ninguna línea `ERROR`, al menos un esquema verificado, exactamente una línea `Number of signers` y, por cada bloque de firmante (`V2 Signer`, `V3 Signer #2`…), exactamente un DN y una huella SHA-256. Si hay más certificados distintos que firmantes declarados, falla.
- **jarsigner**: `-verify` devuelve 0 con un archivo sin firmar (`jar is unsigned.`). Se exige exactamente un `jar verified.`, sin entradas sin firmar y sin excepciones (`SecurityException`, `jarsigner error`).
- **keytool -printcert -jarfile**: cada `Signer #n` debe traer su `Certificate #1` con un `Owner` y un `SHA256`. Solo `Certificate #1` es el firmante: los `Certificate #2…` son **intermedios** y los de `Timestamp:` son de la autoridad de sellado; ninguno se compara con la huella esperada.
- **keytool -list -v** (`check`): solo `Certificate[1]` identifica la clave; los demás son intermedios.
- **Un solo firmante**: dos o más firmantes fallan aunque uno sea el esperado. Todo firmante (y todo certificado Source Stamp) debe coincidir con la huella esperada.
- Se rechaza el certificado `CN=Android Debug`.

No se usa `jarsigner -strict`: los AAB generados por Gradle producen advertencias normales (certificado autofirmado, sin sello de tiempo, entradas leídas de forma distinta por `JarInputStream`) que harían fallar archivos correctos.

Códigos de salida: `0` válido, `1` validación fallida, `2` uso incorrecto.

## Comandos

| Comando npm | Qué hace |
|---|---|
| `npm run signing:check` | `check` |
| `npm run signing:verify:apk` | `verify-apk` sobre `android/app/build/outputs/apk/release/app-release.apk` |
| `npm run signing:verify:aab` | `verify-aab` sobre `android/app/build/outputs/bundle/release/app-release.aab` |
| `npm run signing:verify:apk:current` | `verify-apk --current` (firma + identidad y versión actuales) |
| `npm run signing:verify:aab:current` | `verify-aab --current` (firma + identidad y versión actuales) |
| `npm run signing:fingerprint -- <archivo>` | `fingerprint` |
| `npm run release:preflight` | `version:check` + `signing:check` |
| `npm run test:signing` | Pruebas automáticas (`node:test`, carpetas temporales, datos ficticios) |
| `npm run lint:scripts` | ESLint sobre los tres administradores (`adb-device`, `signing`, `version`) y sus pruebas |

Otro archivo u otra huella (los argumentos van después de `--`; las rutas relativas parten de la raíz del proyecto):

```bash
npm run signing:verify:apk -- artifacts/app-eas.apk
npm run signing:verify:aab -- --expected AA:BB:...
npm run signing:verify:apk -- artifacts/listo-eas-preview-1.0.1.apk   # histórico: solo firma
npm run signing:verify:apk -- --current                               # estricto
npm run signing:verify:aab -- --current --bundletool <ruta>/bundletool.jar
node scripts/signing.cjs tools
```

### Integración en los flujos Release

| Script | Antes | Después |
|---|---|---|
| `build:apk`, `build:apk:online`, `build:apk:universal` | `release:preflight` | `signing:verify:apk:current` (estricto) |
| `build:aab`, `build:aab:online`, `build:aab:production` | `release:preflight` | `signing:verify:aab:current` (estricto) |
| `android:install` | `signing:verify:apk:current` (estricto) | — |
| `android:verify`, `android:verify:aab` | Alias del modo normal `signing:verify:apk` / `signing:verify:aab` | — |

Si un paso falla, la cadena `&&` se detiene y npm devuelve un código distinto de cero. Los scripts `dev:*` (Development) no cambian.

## Herramientas

| Herramienta | Se busca en |
|---|---|
| `java`, `keytool`, `jarsigner` | `JAVA_HOME/bin`, después `PATH` |
| `apksigner` | `APKSIGNER_JAR`, después `ANDROID_HOME` o `ANDROID_SDK_ROOT` (`build-tools` más nueva, `lib/apksigner.jar`) |
| `aapt2` (solo `--current`, APK) | `AAPT2`, después `ANDROID_HOME` o `ANDROID_SDK_ROOT` (`build-tools` más nueva con `aapt2`) |
| `bundletool` (solo `--current`, AAB) | `--bundletool <jar>`, después `BUNDLETOOL_JAR`. No hay ruta por defecto: configúrala una vez, por ejemplo en PowerShell `setx BUNDLETOOL_JAR "C:\ruta\bundletool.jar"` (abre una terminal nueva después) |

`tools` y `check` muestran `aapt2` y `bundletool` marcadas `[solo --current]` y avisan si faltan, sin fallar. `verify-aab --current` sí falla si no encuentra `bundletool`, por lo que `build:aab*` la necesita configurada.

`apksigner.jar` se ejecuta con `java -jar`, así no depende de `apksigner.bat` ni de una versión fija de build-tools. Las salidas del JDK se fuerzan a inglés (`-J-Duser.language=en`) para poder interpretarlas en un sistema en español.

## Credenciales locales

`credentials.json` usa el formato de credenciales locales de EAS:

```json
{
  "android": {
    "keystore": {
      "keystorePath": "credentials/android/keystore.jks",
      "keystorePassword": "VALOR-FICTICIO",
      "keyAlias": "alias-ficticio",
      "keyPassword": "VALOR-FICTICIO"
    }
  }
}
```

- `keystorePath` es relativo a la raíz del proyecto (o absoluto).
- Las contraseñas se pasan a `keytool` por variables de entorno del proceso hijo (`-storepass:env`, `-keypass:env`), **nunca** como argumentos visibles en la lista de procesos.
- La contraseña de la clave se comprueba con `keytool -certreq`, que genera una solicitud en memoria y la descarta; el keystore no se modifica.
- Los mensajes nunca muestran contraseñas, alias, la ruta del keystore ni el contenido de `credentials.json`. Toda línea que imprime el administrador pasa por un filtro que reemplaza esos valores por `***` (sin distinguir mayúsculas y con `\` o `/`), incluidas las líneas de error de `keytool`.
- Si una herramienta no se puede ejecutar, solo se muestra un código (`ENOENT`, `ETIMEDOUT`…), nunca el mensaje completo de Node, que puede incluir rutas locales.
- Un error inesperado se relanza con el mensaje y la pila ya filtrados.

## Huella esperada

Se busca, por prioridad, en:

1. `--expected <sha256>`
2. Variable de entorno `SIGNING_EXPECTED_SHA256`
3. `signing.expected.json`:

```json
{
  "android": {
    "release": {
      "sha256": "AA:BB:CC:..."
    }
  }
}
```

La huella es **pública** (no es un secreto) y el archivo se versiona en Git para que cualquier cambio de certificado quede revisado.

**Nunca** copies la huella del mismo artefacto que vas a verificar: obtenla de una fuente independiente y contrástala con otra:

- `npm run signing:check` muestra la huella del keystore local.
- `npx eas-cli@latest credentials` (Android → credenciales de compilación) muestra la huella del keystore que usa EAS Cloud.
- Google Play Console → Integridad de la app muestra la huella del certificado de subida.

Si no hay huella esperada, `check`, `verify-apk` y `verify-aab` fallan.

## Gradle (`android/app/build.gradle`)

- `credentials.json` solo se lee con `-PuseLocalSigning=true` (scripts `build:*`).
- Con esa propiedad se valida: archivo existente, JSON válido, objeto `android.keystore`, los cuatro campos como texto no vacío y keystore existente. Los errores solo nombran campos.
- Sin la propiedad (Development, EAS Cloud) no se exige ni se lee: EAS inyecta su propia firma.
- Release **nunca** usa `signingConfigs.debug` como alternativa. Sin firma, Gradle genera `app-release-unsigned.apk`.

## Información sensible

Excluidos en `.gitignore` y `.easignore`: `credentials.json`, `credentials/`, `*.jks`, `*.keystore` (salvo `android/app/debug.keystore`), `*.p8`, `*.p12`, `*.pfx`, `*.pem`, `*.key`, `*.pepk`, respaldos `*.jks.bak`/`*.keystore.bak`, `keystore.properties`, `signing.properties`, `*service-account*.json` y `.env` / `.env.*` (salvo `.env.example` en Git). Esta herramienta no escribe archivos temporales.

## Limitaciones

- Las variables de entorno del proceso `keytool` pueden verlas otros procesos del **mismo usuario** del sistema mientras dura la llamada.
- Solo se compara el certificado del firmante (el primero de cada cadena); los certificados de subida de Android son autofirmados.
- Admite una sola huella esperada y un solo firmante. Para una rotación de clave (APK Signature Scheme v3 con linaje), actualiza `signing.expected.json` y revisa esta herramienta en el mismo cambio.
- Sin `--current` no se comprueba la versión: un artefacto viejo bien firmado pasa. Úsalo solo para artefactos históricos o descargados.
- `--current` lee la identidad de `app.json`; si el proyecto pasa a `app.config.js`, hay que adaptar `loadAppIdentity`.
- El análisis depende del formato en inglés de `apksigner`, `jarsigner`, `keytool`, `aapt2` y `bundletool`. Si una versión futura cambia el formato, la validación **falla** (no aprueba por error) y hay que ajustar el analizador.
- El filtro de secretos oculta valores exactos; si una herramienta mostrara un secreto transformado (por ejemplo, codificado), no se reconocería.
- Los APK que distribuye Google Play se firman con la clave de firma de apps de Play, no con la de subida: verifícalos con `--expected` y la huella de Play Console.
