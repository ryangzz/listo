# 06 — Firma digital Android

Referencia técnica completa del validador: [scripts/signing.md](../scripts/signing.md). Pruebas: `scripts/signing.test.cjs` (53 pruebas, `npm run test:signing`, con datos ficticios).

> Este documento **no** contiene contraseñas, alias reales, claves privadas ni el contenido de `credentials.json`. Todos los valores de ejemplo son ficticios.

## Conceptos

| Concepto | Qué es |
|---|---|
| **Keystore** (`.jks`) | Archivo protegido con contraseña que contiene una o más claves privadas con su certificado |
| **Alias** | Nombre de una clave dentro del keystore (tiene su propia contraseña) |
| **Certificado** | Parte pública de la clave. Android lo guarda al instalar la app y exige **el mismo** en cada actualización |
| **Huella SHA-256** | Resumen del certificado (`AA:BB:CC:...`). Es **pública** y sirve para comparar certificados sin exponer la clave |

Regla fundamental de Android: una app instalada solo se puede actualizar con un APK firmado con el **mismo certificado**. Si el certificado cambia, la instalación falla y la única salida es desinstalar (perdiendo los datos).

## Firma Debug y firma Release

| | Debug (Development) | Release |
|---|---|---|
| Keystore | `android/app/debug.keystore` (versionado en Git; su contraseña es la pública de depuración de Android) | Keystore de subida del laboratorio, en `credentials/android/` (excluido de Git y EAS) |
| Certificado | `CN=Android Debug` | Certificado propio de LISTO |
| Application ID | `com.tvcenlinea.LISTO.dev` | `com.tvcenlinea.LISTO` |
| Distribución | Nunca | Instalación directa, EAS, Google Play |

`signing.cjs` **rechaza** cualquier artefacto Release firmado con `CN=Android Debug`. Release nunca usa `signingConfigs.debug` como alternativa: sin firma, Gradle genera un APK sin firmar que no se instala.

## Credenciales locales (`credentials.json`)

Formato de credenciales locales de EAS (valores **ficticios**):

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

- `credentials.json` y `credentials/` están en `.gitignore` y `.easignore`.
- Solo lo leen `signing.cjs` y Gradle (con `useLocalSigning`). Ninguno muestra sus valores: los mensajes de error nombran campos, no valores.

## Configuración Gradle (`useLocalSigning`)

En `android/app/build.gradle` (bloque "Firma Release local"):

- `credentials.json` **solo** se lee si se pasa `-PuseLocalSigning=true` (lo hacen todos los scripts `build:*`).
- Con esa propiedad se valida: archivo existente, JSON válido, objeto `android.keystore`, los cuatro campos no vacíos y keystore existente.
- Sin la propiedad (Development y EAS Cloud) no se lee nada: EAS inyecta su propia configuración de firma.

## Credenciales remotas de EAS

EAS Cloud firma con las credenciales almacenadas en los servidores de Expo para el proyecto. En LISTO, las credenciales remotas usan **el mismo keystore de subida** que las compilaciones locales: la huella del APK de EAS coincide con la del keystore local (reportado en fase 6 y comprobable con `signing:verify:apk` sobre el APK descargado).

Consultar (no modifica nada si solo se navega por los menús de consulta):

```powershell
npx eas-cli@latest credentials     # Android → perfil → credenciales de compilación: muestra la huella SHA-256
```

> Si EAS generara un keystore nuevo en lugar de usar el existente, los APK de EAS **no** podrían instalarse sobre los locales ni viceversa. Antes de la primera compilación EAS de un proyecto nuevo, decide cuál es el keystore definitivo.

## Huella esperada (`signing.expected.json`)

```json
{ "android": { "release": { "sha256": "AA:BB:CC:...:FF" } } }
```

- Contiene la huella **pública** del certificado de subida y se versiona en Git, para que un cambio de certificado sea visible en revisión.
- Prioridad: `--expected <sha256>` > variable `SIGNING_EXPECTED_SHA256` > `signing.expected.json`.
- **Nunca** copies la huella del artefacto que vas a verificar. Contrasta dos fuentes independientes: `npm run signing:check` (keystore local), `eas credentials` (EAS) y, en el futuro, Play Console.

## Administrador `signing.cjs`

| Comando npm | Valida |
|---|---|
| `signing:check` | Herramientas, `credentials.json`, keystore, ambas contraseñas y huella del keystore |
| `signing:verify:apk` | Firma íntegra (`apksigner verify`) y huella del APK Release |
| `signing:verify:aab` | Firma íntegra (`jarsigner -verify`, sin entradas sin firmar) y huella del AAB |
| `signing:verify:apk:current` / `:aab:current` | Lo anterior **+** Application ID, Version Name y Version Code contra `app.json` |
| `signing:fingerprint -- <archivo>` | Solo consulta la huella |
| `release:preflight` | `version:check` + `signing:check` |

Detalles relevantes de seguridad:

- Las contraseñas se pasan a `keytool` por variables de entorno del proceso hijo, nunca como argumentos visibles.
- Toda la salida pasa por un filtro que reemplaza contraseñas, alias y ruta del keystore por `***`.
- Se exige **exactamente un firmante**, y cualquier salida incompleta o ambigua de las herramientas hace fallar la validación (nunca aprueba por error).

### Verificación normal y estricta

| | Normal | Estricta (`--current`) |
|---|---|---|
| Firma íntegra y huella esperada | Sí | Sí |
| Application ID, Version Name y Version Code = `app.json` | No | Sí |
| Uso | Artefactos históricos o descargados de EAS | Lo que se acaba de compilar o se va a instalar |

### Protección contra instalaciones desactualizadas

Problema real: después de subir la versión en `app.json`, quedaba en `android/app/build/outputs/` un APK viejo bien firmado que podía instalarse por error. La verificación estricta lo impide:

```text
Identidad esperada (app.json): com.tvcenlinea.LISTO 1.0.2 (3)
Identidad del artefacto: com.tvcenlinea.LISTO 1.0.1 (2)
ERROR: Version Name del artefacto (1.0.1) no coincide con app.json (1.0.2).
```

`build:apk*` y `build:aab*` verifican en modo estricto al terminar, y `android:install` verifica en modo estricto antes de instalar.

## Exclusiones de archivos sensibles

En `.gitignore` y `.easignore`: `credentials.json`, `credentials/`, `*.jks`, `*.keystore` (excepto `android/app/debug.keystore`), `*.p8`, `*.p12`, `*.pfx`, `*.pem`, `*.key`, `*.pepk`, `*.jks.bak`, `*.keystore.bak`, `keystore.properties`, `signing.properties`, `*service-account*.json`, `.env` y `.env.*` (`.env.example` sí se versiona en Git).

Comprobar que un archivo sensible está excluido (no imprime su contenido):

```powershell
git check-ignore -v credentials.json credentials/android
```

## Respaldo seguro de credenciales

- Respaldar **juntos** el keystore y sus datos de acceso (contraseñas y alias), en al menos **dos** ubicaciones independientes y cifradas (por ejemplo, un gestor de contraseñas corporativo con adjuntos y un medio externo cifrado).
- Nunca en Git, EAS (como archivo del proyecto), correo, chats, tickets ni herramientas de IA.
- Registrar la huella SHA-256 junto al respaldo para poder identificarlo sin abrirlo.
- Probar la restauración: en una carpeta temporal, restaurar el respaldo y ejecutar `npm run signing:check` contra él.
- Perder el keystore de una app publicada **sin** Firma de apps de Google Play significa no poder publicar más actualizaciones de esa app.

## Clave de subida y clave de firma de Google Play

Con **Firma de apps de Google Play** (Play App Signing):

| Clave | Quién la tiene | Para qué |
|---|---|---|
| **Clave de subida** (upload key) | Nosotros (lo que hoy es el keystore de LISTO) | Firmar el AAB que se sube a Play Console |
| **Clave de firma de apps** (app signing key) | Google | Firmar los APK que Play entrega a los usuarios |

Consecuencias para proyectos comerciales:

- Los APK descargados desde Google Play tienen **otra huella** (la de Google). Verifícalos con `--expected <huella de Play Console>`.
- Un APK instalado desde Play **no** se puede actualizar con un APK firmado localmente (y viceversa): certificados distintos. Para pruebas internas usa otro Application ID o las pistas de prueba de Play.
- Si se pierde la clave de subida, Play Console permite solicitar su restablecimiento; la clave de firma de Google no se pierde.
- LISTO **no** se ha publicado en Google Play; esta sección es una guía para el proyecto comercial.

## Nunca reutilizar

El keystore, `credentials.json`, la huella esperada y las credenciales remotas de EAS de LISTO **no** deben usarse en ninguna app comercial. Cada app tiene su propio keystore. Ver [11 — Checklist](11-CHECKLIST-NUEVOS-PROYECTOS.md#7-firma-digital).
