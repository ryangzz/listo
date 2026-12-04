/*
 * Administrador de validación de firma Android
 *
 * Responsabilidad: comprobar, antes y después de compilar, que la firma
 * Release es la correcta: herramientas disponibles, credenciales locales
 * válidas, integridad de la firma de APK/AAB y huella SHA-256 del certificado
 * contra una huella esperada configurada de forma independiente.
 * Capa: herramienta de desarrollo (Node.js, solo módulos nativos). No forma
 * parte de la app y no contiene rutas del equipo ni identificadores del
 * proyecto: todo se lee de la raíz del proyecto y de variables de entorno.
 * Se comunica con:
 *   - `credentials.json` (formato de credenciales locales de EAS) y el keystore
 *     al que apunta. Nunca imprime contraseñas, alias ni rutas de credenciales.
 *   - `signing.expected.json` (huella pública esperada; se versiona en Git).
 *   - `app.json` (solo lectura, modo `--current`): Application ID
 *     (expo.android.package), Version Name (expo.version) y Version Code
 *     (expo.android.versionCode) esperados.
 *   - Herramientas del JDK (`keytool`, `jarsigner`, `java`) vía JAVA_HOME o
 *     PATH; `apksigner.jar` y `aapt2` del Android SDK vía ANDROID_HOME,
 *     ANDROID_SDK_ROOT, APKSIGNER_JAR o AAPT2; `bundletool.jar` vía
 *     BUNDLETOOL_JAR o --bundletool.
 * Las contraseñas se entregan a `keytool` por variables de entorno del proceso
 * hijo (`-storepass:env`), nunca como argumentos visibles. Toda línea que se
 * muestra pasa por `redact` con los valores sensibles conocidos.
 *
 * Uso:
 *   node scripts/signing.cjs tools                           Herramientas disponibles
 *   node scripts/signing.cjs check                           Valida la firma local antes de compilar
 *   node scripts/signing.cjs verify-apk [archivo] [--current] Verifica firma (y versión) de un APK
 *   node scripts/signing.cjs verify-aab [archivo] [--current] Verifica firma (y versión) de un AAB
 *   node scripts/signing.cjs fingerprint <archivo>           Muestra la huella SHA-256 (solo consulta)
 *
 * Sin --current solo se verifica la firma (sirve para artefactos históricos o
 * descargados de EAS). Con --current además se exige que Application ID,
 * Version Name y Version Code coincidan con app.json.
 *
 * Códigos de salida: 0 = válido, 1 = validación fallida, 2 = uso incorrecto.
 *
 * Ver scripts/signing.md para la guía completa.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

const CREDENTIALS_FILE = 'credentials.json';
const EXPECTED_FILE = 'signing.expected.json';
const EXPECTED_ENV = 'SIGNING_EXPECTED_SHA256';
const APP_CONFIG_FILE = 'app.json';
const BUNDLETOOL_ENV = 'BUNDLETOOL_JAR';
const AAPT2_ENV = 'AAPT2';
const DEFAULT_APK = 'android/app/build/outputs/apk/release/app-release.apk';
const DEFAULT_AAB = 'android/app/build/outputs/bundle/release/app-release.aab';
const REQUIRED_FIELDS = ['keystorePath', 'keystorePassword', 'keyAlias', 'keyPassword'];

// Variables de entorno con las que el proceso hijo `keytool` recibe las
// contraseñas. Solo existen en el entorno de ese proceso.
const STORE_PASS_ENV = 'SIGNING_CHECK_STORE_PASSWORD';
const KEY_PASS_ENV = 'SIGNING_CHECK_KEY_PASSWORD';

const TOOL_TIMEOUT_MS = 120000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
// Fuerza la salida en inglés para poder interpretarla en cualquier idioma del sistema.
const JDK_TOOL_LOCALE = ['-J-Duser.language=en', '-J-Duser.country=US'];
const JAVA_LOCALE = ['-Duser.language=en', '-Duser.country=US'];
const DEBUG_CERT_DN = /CN=Android Debug\b/i;

const TOOL_NAMES = ['java', 'keytool', 'jarsigner', 'apksigner'];
// Solo se necesitan en el modo estricto (--current); su ausencia no hace fallar `tools` ni `check`.
const STRICT_TOOL_NAMES = ['aapt2', 'bundletool'];
const TOOL_HINTS = {
    java: 'Configura JAVA_HOME o agrega la carpeta bin del JDK al PATH.',
    keytool: 'Configura JAVA_HOME o agrega la carpeta bin del JDK al PATH.',
    jarsigner: 'Configura JAVA_HOME o agrega la carpeta bin del JDK al PATH.',
    apksigner: 'Configura ANDROID_HOME (SDK con build-tools) o APKSIGNER_JAR.',
    aapt2: `Configura ANDROID_HOME (SDK con build-tools) o ${AAPT2_ENV}.`,
    bundletool: `Configura ${BUNDLETOOL_ENV} con la ruta de bundletool.jar o usa --bundletool <jar>.`
};

const HELP = `Administrador de validación de firma Android

Uso:
  node scripts/signing.cjs <comando> [archivo] [opciones]

Comandos:
  tools                   Muestra las herramientas encontradas (JDK y apksigner)
  check                   Valida herramientas, ${CREDENTIALS_FILE}, keystore, contraseñas
                          y que el certificado del keystore sea el esperado
  verify-apk [archivo]    Verifica la firma del APK y su certificado
                          (por defecto: ${DEFAULT_APK})
  verify-aab [archivo]    Verifica la firma del AAB y su certificado
                          (por defecto: ${DEFAULT_AAB})
  fingerprint <archivo>   Muestra la huella SHA-256 de un .apk o .aab (solo consulta)

Opciones:
  --current               Modo estricto (solo verify-apk y verify-aab): además de la
                          firma exige Application ID, Version Name y Version Code
                          de ${APP_CONFIG_FILE}. Sin esta opción se aceptan artefactos
                          históricos bien firmados.
  --expected <sha256>     Huella esperada (tiene prioridad sobre ${EXPECTED_ENV}
                          y ${EXPECTED_FILE})
  --bundletool <jar>      bundletool.jar para verify-aab --current (tiene prioridad
                          sobre ${BUNDLETOOL_ENV})
  --root <dir>            Raíz del proyecto (por defecto, la carpeta padre de scripts/)
  --help                  Muestra esta ayuda

Las rutas relativas se resuelven desde la raíz del proyecto.
Con npm, los argumentos van después de "--":
  npm run signing:verify:apk -- artifacts/app.apk`;

class SigningError extends Error {}

class UsageError extends Error {}

// Utilidades -------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFile(fsImpl, filePath) {
    try {
        return fsImpl.statSync(filePath).isFile();
    } catch {
        return false;
    }
}

function unique(values) {
    return [...new Set(values)];
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Reemplaza cada secreto por "***" en un texto que se va a mostrar. No
 * distingue mayúsculas (las rutas de Windows pueden aparecer con otra
 * capitalización) y empieza por los secretos más largos, para que una ruta
 * que contiene el alias no quede a medias.
 */
function redact(text, secrets) {
    let output = String(text);
    const list = unique((secrets || []).filter((s) => typeof s === 'string' && s.length > 0))
        .sort((a, b) => b.length - a.length);
    for (const secret of list) {
        output = output.replace(new RegExp(escapeRegExp(secret), 'gi'), '***');
    }
    return output;
}

/** Variantes de una ruta tal como podría repetirla una herramienta (\ y /). */
function pathVariants(value) {
    if (typeof value !== 'string' || value === '') {
        return [];
    }
    return unique([value, value.split('\\').join('/'), value.split('/').join('\\')]);
}

/** Valores de credentials.json que nunca deben mostrarse: contraseñas, alias y rutas del keystore. */
function credentialSecrets(creds) {
    return [
        creds.storePassword,
        creds.keyPassword,
        creds.keyAlias,
        ...pathVariants(creds.keystoreFile),
        ...pathVariants(creds.keystorePathRaw)
    ];
}

/** Ruta para mostrar: relativa a la raíz si está dentro de ella. */
function displayPath(root, filePath) {
    const relative = path.relative(root, filePath);
    return relative && !relative.startsWith('..') && !path.isAbsolute(relative)
        ? relative.split(path.sep).join('/')
        : filePath;
}

// Huellas ----------------------------------------------------------------------

/** Acepta "AA:BB:..." o "aabb..." y devuelve 64 dígitos hex en mayúsculas, o null. */
function normalizeFingerprint(value) {
    if (typeof value !== 'string') {
        return null;
    }
    const hex = value.replace(/[\s:]/g, '').toUpperCase();
    return /^[0-9A-F]{64}$/.test(hex) ? hex : null;
}

function formatFingerprint(hex) {
    return hex.match(/../g).join(':');
}

// Herramientas -----------------------------------------------------------------

function executableName(name, platform) {
    return platform === 'win32' ? `${name}.exe` : name;
}

function findOnPath(name, env, platform, fsImpl) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
    const separator = platform === 'win32' ? ';' : ':';
    const dirs = (key ? env[key] : '').split(separator).filter(Boolean);
    for (const dir of dirs) {
        const candidate = path.join(dir.replace(/^"|"$/g, ''), executableName(name, platform));
        if (isFile(fsImpl, candidate)) {
            return candidate;
        }
    }
    return null;
}

/** Busca una herramienta del JDK: primero JAVA_HOME/bin, después el PATH. */
function findJdkTool(name, env, platform, fsImpl) {
    if (env.JAVA_HOME) {
        const candidate = path.join(env.JAVA_HOME, 'bin', executableName(name, platform));
        if (isFile(fsImpl, candidate)) {
            return { path: candidate, source: 'JAVA_HOME' };
        }
    }
    const fromPath = findOnPath(name, env, platform, fsImpl);
    return fromPath ? { path: fromPath, source: 'PATH' } : null;
}

/** Ordena carpetas de build-tools ("36.0.0", "37.0.0-rc1") de la más nueva a la más vieja. */
function compareBuildToolsDesc(a, b) {
    const pa = a.split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
    const pb = b.split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
        const diff = (pb[i] || 0) - (pa[i] || 0);
        if (diff !== 0) {
            return diff;
        }
    }
    return 0;
}

/**
 * Busca `apksigner.jar` (se ejecuta con `java -jar`, sin depender de
 * `apksigner.bat`): APKSIGNER_JAR, después la versión más nueva de build-tools
 * en ANDROID_HOME o ANDROID_SDK_ROOT.
 */
function findApksigner(env, fsImpl) {
    if (env.APKSIGNER_JAR && isFile(fsImpl, env.APKSIGNER_JAR)) {
        return { path: env.APKSIGNER_JAR, source: 'APKSIGNER_JAR' };
    }
    for (const key of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) {
        const sdk = env[key];
        if (!sdk) {
            continue;
        }
        let versions;
        try {
            versions = fsImpl.readdirSync(path.join(sdk, 'build-tools'));
        } catch {
            continue;
        }
        for (const version of [...versions].sort(compareBuildToolsDesc)) {
            const jar = path.join(sdk, 'build-tools', version, 'lib', 'apksigner.jar');
            if (isFile(fsImpl, jar)) {
                return { path: jar, source: `${key}, build-tools ${version}` };
            }
        }
    }
    return null;
}

/** Busca `aapt2` del Android SDK: AAPT2, después la build-tools más nueva que lo tenga. */
function findAapt2(env, platform, fsImpl) {
    if (env[AAPT2_ENV] && isFile(fsImpl, env[AAPT2_ENV])) {
        return { path: env[AAPT2_ENV], source: AAPT2_ENV };
    }
    for (const key of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) {
        const sdk = env[key];
        if (!sdk) {
            continue;
        }
        let versions;
        try {
            versions = fsImpl.readdirSync(path.join(sdk, 'build-tools'));
        } catch {
            continue;
        }
        for (const version of [...versions].sort(compareBuildToolsDesc)) {
            const exe = path.join(sdk, 'build-tools', version, executableName('aapt2', platform));
            if (isFile(fsImpl, exe)) {
                return { path: exe, source: `${key}, build-tools ${version}` };
            }
        }
    }
    return null;
}

/**
 * Busca `bundletool.jar` por configuración explícita: --bundletool, después
 * BUNDLETOOL_JAR. No hay rutas por defecto del equipo.
 */
function findBundletool(env, fsImpl, cliValue) {
    if (cliValue !== undefined) {
        return isFile(fsImpl, path.resolve(cliValue)) ? { path: path.resolve(cliValue), source: '--bundletool' } : null;
    }
    if (env[BUNDLETOOL_ENV] && isFile(fsImpl, env[BUNDLETOOL_ENV])) {
        return { path: env[BUNDLETOOL_ENV], source: BUNDLETOOL_ENV };
    }
    return null;
}

function resolveTools({ env, platform, fsImpl, bundletool }) {
    return {
        java: findJdkTool('java', env, platform, fsImpl),
        keytool: findJdkTool('keytool', env, platform, fsImpl),
        jarsigner: findJdkTool('jarsigner', env, platform, fsImpl),
        apksigner: findApksigner(env, fsImpl),
        aapt2: findAapt2(env, platform, fsImpl),
        bundletool: findBundletool(env, fsImpl, bundletool)
    };
}

function requireTools(tools, names) {
    const missing = names.filter((name) => !tools[name]);
    if (missing.length > 0) {
        const hints = unique(missing.map((name) => TOOL_HINTS[name]));
        throw new SigningError(`Herramientas no disponibles: ${missing.join(', ')}. ${hints.join(' ')}`);
    }
}

// Ejecución de procesos --------------------------------------------------------

function defaultRunner(command, args, { env }) {
    const result = spawnSync(command, args, {
        env,
        encoding: 'utf8',
        timeout: TOOL_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
    });
    return {
        status: result.status,
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        error: result.error ? result.error.code || result.error.message : null
    };
}

/** Entorno del proceso hijo: sin contraseñas heredadas, más las indicadas. */
function childEnv(env, extra = {}) {
    const result = { ...env };
    delete result[STORE_PASS_ENV];
    delete result[KEY_PASS_ENV];
    return { ...result, ...extra };
}

function callTool(ctx, tool, args, extraEnv, label) {
    const result = ctx.runner(tool.path, args, { env: childEnv(ctx.env, extraEnv) });
    if (result.error) {
        // Solo se muestra un código (ENOENT, ETIMEDOUT...): el mensaje completo
        // de Node puede incluir la línea de comandos con rutas locales.
        const code = /^[A-Z][A-Z0-9_]{1,40}$/.test(String(result.error)) ? result.error : 'error';
        throw new SigningError(`No se pudo ejecutar ${label} (${code}).`);
    }
    return result;
}

/** Primera línea de error de una herramienta, sin secretos, para orientar al usuario. */
function errorDetail(result, secrets) {
    const lines = `${result.stderr}\n${result.stdout}`.split(/\r?\n/).map((l) => l.trim());
    const line = lines.find((l) => /error|exception|does not verify/i.test(l));
    return line ? ` Detalle: ${redact(line, secrets).slice(0, 200)}` : '';
}

/** Cuenta coincidencias de una expresión global. */
function countMatches(text, regex) {
    return [...text.matchAll(regex)].length;
}

// Configuración ----------------------------------------------------------------

/**
 * Lee y valida credentials.json. Los mensajes de error nunca incluyen valores
 * del archivo: solo nombres de campos.
 */
function loadCredentials(root, fsImpl = fs) {
    const file = path.join(root, CREDENTIALS_FILE);
    let text;
    try {
        text = fsImpl.readFileSync(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'EISDIR') {
            throw new SigningError(`No existe ${CREDENTIALS_FILE} en la raíz del proyecto.`);
        }
        throw new SigningError(`No se pudo leer ${CREDENTIALS_FILE} (${error.code || 'error'}).`);
    }
    let data;
    try {
        data = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
        // El mensaje de JSON.parse incluye fragmentos del archivo: se descarta.
        throw new SigningError(`${CREDENTIALS_FILE} no es un JSON válido.`);
    }
    const keystore = isPlainObject(data) && isPlainObject(data.android) ? data.android.keystore : undefined;
    if (!isPlainObject(keystore)) {
        throw new SigningError(`${CREDENTIALS_FILE} no tiene el objeto android.keystore.`);
    }
    const missing = REQUIRED_FIELDS.filter(
        (field) => typeof keystore[field] !== 'string' || keystore[field].trim() === ''
    );
    if (missing.length > 0) {
        throw new SigningError(
            `Campos requeridos ausentes o vacíos en android.keystore de ${CREDENTIALS_FILE}: ${missing.join(', ')}.`
        );
    }
    const keystoreFile = path.resolve(root, keystore.keystorePath);
    if (!isFile(fsImpl, keystoreFile)) {
        throw new SigningError(`No existe el keystore indicado en android.keystore.keystorePath de ${CREDENTIALS_FILE}.`);
    }
    return {
        keystoreFile,
        keystorePathRaw: keystore.keystorePath,
        storePassword: keystore.keystorePassword,
        keyAlias: keystore.keyAlias,
        keyPassword: keystore.keyPassword
    };
}

/**
 * Huella esperada, por prioridad: --expected, variable SIGNING_EXPECTED_SHA256,
 * archivo signing.expected.json (android.release.sha256). Devuelve null si no
 * hay ninguna. Nunca se toma del artefacto que se verifica.
 */
function loadExpected(root, { cliValue, env, fsImpl = fs }) {
    if (cliValue !== undefined) {
        const sha256 = normalizeFingerprint(cliValue);
        if (!sha256) {
            throw new UsageError('--expected no es una huella SHA-256 válida (64 dígitos hexadecimales).');
        }
        return { sha256, source: '--expected' };
    }
    if (env[EXPECTED_ENV]) {
        const sha256 = normalizeFingerprint(env[EXPECTED_ENV]);
        if (!sha256) {
            throw new SigningError(`${EXPECTED_ENV} no contiene una huella SHA-256 válida.`);
        }
        return { sha256, source: EXPECTED_ENV };
    }
    let text;
    try {
        text = fsImpl.readFileSync(path.join(root, EXPECTED_FILE), 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') {
            return null;
        }
        throw new SigningError(`No se pudo leer ${EXPECTED_FILE} (${error.code || 'error'}).`);
    }
    let data;
    try {
        data = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
        throw new SigningError(`${EXPECTED_FILE} no es un JSON válido.`);
    }
    const value = data?.android?.release?.sha256;
    const sha256 = normalizeFingerprint(value);
    if (!sha256) {
        throw new SigningError(`${EXPECTED_FILE} debe tener android.release.sha256 con una huella SHA-256 válida.`);
    }
    return { sha256, source: EXPECTED_FILE };
}

/**
 * Identidad esperada para el modo estricto, leída de app.json:
 * expo.android.package, expo.version y expo.android.versionCode.
 */
function loadAppIdentity(root, fsImpl = fs) {
    let text;
    try {
        text = fsImpl.readFileSync(path.join(root, APP_CONFIG_FILE), 'utf8');
    } catch (error) {
        throw new SigningError(`No se pudo leer ${APP_CONFIG_FILE} (${error.code || 'error'}); el modo --current lo necesita.`);
    }
    let data;
    try {
        data = JSON.parse(text.replace(/^﻿/, ''));
    } catch {
        throw new SigningError(`${APP_CONFIG_FILE} no es un JSON válido.`);
    }
    const expo = isPlainObject(data) && isPlainObject(data.expo) ? data.expo : null;
    const android = expo && isPlainObject(expo.android) ? expo.android : null;
    const problems = [];
    const applicationId = android ? android.package : undefined;
    if (typeof applicationId !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(applicationId)) {
        problems.push('expo.android.package');
    }
    const versionName = expo ? expo.version : undefined;
    if (typeof versionName !== 'string' || versionName.trim() === '') {
        problems.push('expo.version');
    }
    const versionCode = android ? android.versionCode : undefined;
    if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
        problems.push('expo.android.versionCode');
    }
    if (problems.length > 0) {
        throw new SigningError(`${APP_CONFIG_FILE} no tiene valores válidos en: ${problems.join(', ')}.`);
    }
    return { applicationId, versionName, versionCode: String(versionCode), source: APP_CONFIG_FILE };
}

const MISSING_EXPECTED_MESSAGE =
    `No hay huella esperada configurada. Agrégala en ${EXPECTED_FILE} (android.release.sha256), ` +
    `en ${EXPECTED_ENV} o con --expected. Obtenla de una fuente independiente del artefacto ` +
    '(por ejemplo, "eas credentials" o el keystore con el comando check).';

// Interpretación de salidas ----------------------------------------------------
//
// Regla general: una salida incompleta, ambigua o inesperada se informa en
// `problems` y hace fallar la validación. Nunca se "adivina" un dato faltante.

const APKSIGNER_CERT_LINE = /^(.*?\bSigner\b[^:\r\n]*?):?[ \t]*certificate (DN|SHA-256 digest):[ \t]*(.*?)[ \t]*$/gm;

/** Salida de `apksigner verify --verbose --print-certs`. */
function parseApksignerOutput(text) {
    const problems = [];
    const schemes = [...text.matchAll(/^Verified using (v[\d.]+) scheme[^:\r\n]*:\s*true\s*$/gim)].map((m) => m[1]);
    const counts = [...text.matchAll(/^Number of signers:\s*(\d+)\s*$/gm)].map((m) => Number(m[1]));
    if (counts.length !== 1) {
        problems.push('apksigner no indicó el número de firmantes de forma única.');
    }
    const signerCount = counts.length === 1 ? counts[0] : 0;

    // Cada esquema (V1, V2, V3...) y cada firmante (#1, #2...) forma un bloque
    // con exactamente un DN y una huella. Los bloques del mismo certificado se agrupan.
    const blocks = new Map();
    for (const match of text.matchAll(APKSIGNER_CERT_LINE)) {
        const prefix = match[1].trim();
        const block = blocks.get(prefix) || { dns: [], fingerprints: [] };
        if (match[2] === 'DN') {
            block.dns.push(match[3]);
        } else {
            block.fingerprints.push(match[3]);
        }
        blocks.set(prefix, block);
    }
    const signerFingerprints = [];
    const stampFingerprints = [];
    const dns = [];
    for (const [prefix, block] of blocks) {
        const fp = block.fingerprints.length === 1 && /^[0-9a-f]{64}$/i.test(block.fingerprints[0])
            ? block.fingerprints[0].toUpperCase()
            : null;
        if (block.dns.length !== 1 || !fp) {
            problems.push(`apksigner devolvió datos incompletos o repetidos para "${prefix}".`);
            continue;
        }
        if (/source\s*stamp/i.test(prefix)) {
            stampFingerprints.push(fp);
        } else {
            signerFingerprints.push(fp);
            dns.push(block.dns[0].trim());
        }
    }
    const fingerprints = unique(signerFingerprints);
    if (counts.length === 1 && fingerprints.length > signerCount) {
        problems.push(`apksigner muestra ${fingerprints.length} certificados de firmante distintos, ` +
            `pero declara ${signerCount} firmante(s).`);
    }
    const errorLines = /^ERROR\b/m.test(text);
    return {
        verifies: /^Verifies\s*$/m.test(text),
        doesNotVerify: /DOES NOT VERIFY/.test(text) || errorLines,
        schemes,
        signerCount,
        fingerprints,
        stampFingerprints: unique(stampFingerprints),
        dns: unique(dns),
        problems
    };
}

/** Salida de `jarsigner -verify` (sin -strict: los AAB generan advertencias normales). */
function parseJarsignerOutput(text) {
    const failure =
        /^jarsigner\b.*\b(error|exception)\b/im.test(text) ||
        /SecurityException|\bdoes not verify\b|\btampered\b/i.test(text);
    const verifiedCount = countMatches(text, /^jar verified\.\s*$/gm);
    return {
        verified: verifiedCount === 1 && !failure,
        unsigned: /jar is unsigned/i.test(text),
        unsignedEntries: /contains unsigned entries/i.test(text),
        ambiguous: verifiedCount > 1 || (verifiedCount === 1 && failure)
    };
}

/** Owner y SHA256 de un solo certificado; null si faltan o se repiten. */
function parseCertificateBlock(block) {
    const owners = [...block.matchAll(/^Owner:[ \t]*(.*?)[ \t]*$/gm)];
    const shas = [...block.matchAll(/^\s*SHA256:\s*(\S+)\s*$/gm)];
    if (owners.length !== 1 || shas.length !== 1) {
        return null;
    }
    const sha256 = normalizeFingerprint(shas[0][1]);
    return sha256 ? { dn: owners[0][1], sha256 } : null;
}

/**
 * Salida de `keytool -printcert -jarfile`. Devuelve un elemento por cada
 * "Signer #n" con su certificado #1 (el del firmante). Los certificados #2 en
 * adelante (intermedios de la cadena) y los de "Timestamp:" (autoridad de
 * sellado de tiempo) no son firmantes y nunca se comparan.
 */
function parseJarSigners(text) {
    const signers = [];
    const problems = [];
    if (/Not a signed jar file/i.test(text)) {
        return { signers, problems };
    }
    const parts = text.split(/^Signer #(\d+):[ \t]*$/m);
    if (parts.length < 3) {
        if (/Certificate|Owner:|SHA256:/.test(text)) {
            problems.push('keytool devolvió certificados sin el bloque "Signer #n" esperado.');
        }
        return { signers, problems };
    }
    for (let i = 1; i < parts.length; i += 2) {
        const number = Number(parts[i]);
        if (number !== (i + 1) / 2) {
            problems.push('keytool devolvió los firmantes fuera de orden.');
        }
        const ownSection = parts[i + 1].split(/^Timestamp:/m)[0];
        const certs = ownSection.split(/^Certificate #(\d+):[ \t]*$/m);
        const leaf = certs.length >= 3 && certs[1] === '1' ? parseCertificateBlock(certs[2]) : null;
        if (!leaf) {
            problems.push(`keytool devolvió datos incompletos del firmante #${number}.`);
            continue;
        }
        signers.push({ ...leaf, chainLength: (certs.length - 1) / 2 });
    }
    return { signers, problems };
}

/**
 * Salida de `keytool -list -v -alias <alias>`: certificado Certificate[1]
 * (el de la clave privada). Devuelve null si falta o es ambiguo.
 */
function parseKeystoreEntry(text) {
    const parts = text.split(/^Certificate\[(\d+)\]:[ \t]*$/m);
    if (parts.length < 3 || parts[1] !== '1' || countMatches(text, /^Certificate\[1\]:/gm) !== 1) {
        return null;
    }
    return parseCertificateBlock(parts[2]);
}

/**
 * Compatibilidad: certificados de firmante de una salida de keytool, ya sea
 * `-printcert -jarfile` (uno por firmante) o `-list -v` (Certificate[1]).
 */
function parseKeytoolCertificates(text) {
    if (/^Signer #\d+:/m.test(text)) {
        return parseJarSigners(text).signers.map(({ dn, sha256 }) => ({ dn, sha256 }));
    }
    const entry = parseKeystoreEntry(text);
    return entry ? [entry] : [];
}

/** Lee atributos únicos; marca como null los ausentes o repetidos. */
function uniqueAttributes(text, regex, names) {
    const found = Object.fromEntries(names.map((name) => [name, []]));
    for (const match of text.matchAll(regex)) {
        found[match[1]].push(match[2]);
    }
    return Object.fromEntries(names.map((name) => [name, found[name].length === 1 ? found[name][0] : null]));
}

function decodeXml(value) {
    return value
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/** Salida de `aapt2 dump badging <apk>`: línea "package: name='…' versionCode='…' versionName='…'". */
function parseAaptBadging(text) {
    const lines = [...text.matchAll(/^package:(.*)$/gm)].map((m) => m[1]);
    if (lines.length !== 1) {
        return { identity: null, problem: 'aapt2 no devolvió una única línea "package:".' };
    }
    const attrs = uniqueAttributes(lines[0], /(?:^|\s)(name|versionCode|versionName)='([^']*)'/g,
        ['name', 'versionCode', 'versionName']);
    if (!attrs.name || attrs.versionCode === null || attrs.versionName === null) {
        return { identity: null, problem: 'aapt2 devolvió una identidad incompleta (name, versionCode o versionName).' };
    }
    return { identity: { applicationId: attrs.name, versionName: attrs.versionName, versionCode: attrs.versionCode } };
}

/** Salida de `bundletool dump manifest --bundle <aab>`: atributos de <manifest>. */
function parseBundletoolManifest(text) {
    const tags = [...text.matchAll(/<manifest\b[^>]*>/g)].map((m) => m[0]);
    if (tags.length !== 1) {
        return { identity: null, problem: 'bundletool no devolvió un único elemento <manifest>.' };
    }
    const attrs = uniqueAttributes(tags[0], /\s(package|android:versionCode|android:versionName)="([^"]*)"/g,
        ['package', 'android:versionCode', 'android:versionName']);
    if (!attrs.package || attrs['android:versionCode'] === null || attrs['android:versionName'] === null) {
        return { identity: null, problem: 'bundletool devolvió un manifiesto incompleto (package, versionCode o versionName).' };
    }
    return {
        identity: {
            applicationId: decodeXml(attrs.package),
            versionName: decodeXml(attrs['android:versionName']),
            versionCode: decodeXml(attrs['android:versionCode'])
        }
    };
}

/** Compara la identidad del artefacto con la de app.json. Devuelve la lista de errores. */
function compareIdentity(expected, actual) {
    const fields = [
        ['applicationId', 'Application ID'],
        ['versionName', 'Version Name'],
        ['versionCode', 'Version Code']
    ];
    return fields
        .filter(([key]) => String(actual[key]).trim() !== String(expected[key]).trim())
        .map(([key, label]) =>
            `${label} del artefacto (${actual[key]}) no coincide con ${expected.source} (${expected[key]}).`);
}

/** Reglas comunes a APK y AAB. Devuelve la lista de errores. */
function evaluateSigners({ fingerprints, dns, signerCount, stampFingerprints = [] }, expected) {
    const errors = [];
    if (fingerprints.length === 0) {
        errors.push('No se encontró ningún certificado de firma.');
        return errors;
    }
    const count = Math.max(signerCount || 0, fingerprints.length);
    if (count > 1) {
        errors.push(`El artefacto tiene ${count} firmantes; solo se admite un firmante con el certificado esperado.`);
    }
    if (dns.some((dn) => DEBUG_CERT_DN.test(dn))) {
        errors.push('El artefacto está firmado con el certificado Debug de Android; no es válido para Release.');
    }
    if (!expected) {
        errors.push(MISSING_EXPECTED_MESSAGE);
        return errors;
    }
    const unknown = fingerprints.filter((fp) => fp !== expected.sha256);
    if (unknown.length > 0) {
        errors.push(`El certificado del artefacto no coincide con la huella esperada (${expected.source}); ` +
            `firmantes desconocidos: ${unknown.length}.`);
    }
    if (stampFingerprints.some((fp) => fp !== expected.sha256)) {
        errors.push('El APK incluye un certificado Source Stamp que no coincide con la huella esperada.');
    }
    return errors;
}

// Comandos ---------------------------------------------------------------------

function printTools(ctx) {
    for (const name of TOOL_NAMES) {
        const tool = ctx.tools[name];
        ctx.out(`  ${name.padEnd(10)} ${tool ? `OK (${tool.source})` : 'NO DISPONIBLE'}`);
    }
    for (const name of STRICT_TOOL_NAMES) {
        const tool = ctx.tools[name];
        ctx.out(`  ${name.padEnd(10)} ${tool ? `OK (${tool.source})` : 'NO DISPONIBLE'} [solo --current]`);
    }
}

/** Avisa (sin fallar) si faltan las herramientas del modo estricto. */
function warnStrictTools(ctx) {
    const missing = STRICT_TOOL_NAMES.filter((name) => !ctx.tools[name]);
    if (missing.length > 0) {
        ctx.out(`Aviso: sin ${missing.join(', ')} no se puede usar --current. ` +
            unique(missing.map((n) => TOOL_HINTS[n])).join(' '));
    }
}

function finish(ctx, errors, successMessage) {
    if (errors.length > 0) {
        ctx.out('');
        for (const error of unique(errors)) {
            ctx.err(`ERROR: ${error}`);
        }
        ctx.err('Resultado: FALLÓ.');
        return EXIT_FAILURE;
    }
    ctx.out('');
    ctx.out(`Resultado: ${successMessage}`);
    return EXIT_OK;
}

function cmdTools(ctx) {
    ctx.out('Herramientas:');
    printTools(ctx);
    warnStrictTools(ctx);
    const missing = TOOL_NAMES.filter((name) => !ctx.tools[name]);
    const errors = missing.length > 0 ? [`Herramientas no disponibles: ${missing.join(', ')}. ${unique(missing.map((n) => TOOL_HINTS[n])).join(' ')}`] : [];
    return finish(ctx, errors, 'todas las herramientas están disponibles.');
}

/** Ejecuta keytool con las contraseñas en el entorno del hijo, nunca en los argumentos. */
function checkKeystore(ctx, creds, errors) {
    const base = ['-keystore', creds.keystoreFile, '-alias', creds.keyAlias, '-storepass:env', STORE_PASS_ENV];

    const list = callTool(ctx, ctx.tools.keytool, [...JDK_TOOL_LOCALE, '-list', '-v', ...base],
        { [STORE_PASS_ENV]: creds.storePassword }, 'keytool');
    // Solo Certificate[1] identifica la clave; Certificate[2..n] son intermedios.
    const cert = list.status === 0 ? parseKeystoreEntry(list.stdout) : null;
    if (!cert) {
        errors.push('keytool no pudo abrir el keystore o leer el certificado del alias (contraseña del almacén ' +
            `incorrecta, alias inexistente, archivo dañado o salida incompleta).${errorDetail(list, ctx.secrets)}`);
        return null;
    }
    ctx.out('Keystore: abierto correctamente; alias encontrado.');

    // -certreq solo genera una solicitud en memoria (descartada): sirve para
    // comprobar la contraseña de la clave sin modificar el keystore.
    const certreq = callTool(ctx, ctx.tools.keytool,
        [...JDK_TOOL_LOCALE, '-certreq', ...base, '-keypass:env', KEY_PASS_ENV],
        { [STORE_PASS_ENV]: creds.storePassword, [KEY_PASS_ENV]: creds.keyPassword }, 'keytool');
    if (certreq.status !== 0) {
        errors.push(`La contraseña de la clave (keyPassword) no es válida para el alias.${errorDetail(certreq, ctx.secrets)}`);
    } else {
        ctx.out('Clave privada: contraseña válida.');
    }

    if (DEBUG_CERT_DN.test(cert.dn || '')) {
        errors.push('El keystore local contiene el certificado Debug de Android; no es válido para Release.');
    }
    ctx.out(`Huella SHA-256 del keystore: ${formatFingerprint(cert.sha256)}`);
    return cert.sha256;
}

function cmdCheck(ctx) {
    const errors = [];
    ctx.out('Herramientas:');
    printTools(ctx);
    warnStrictTools(ctx);
    const missing = TOOL_NAMES.filter((name) => !ctx.tools[name]);
    if (missing.length > 0) {
        errors.push(`Herramientas no disponibles: ${missing.join(', ')}. ${unique(missing.map((n) => TOOL_HINTS[n])).join(' ')}`);
    }
    ctx.out('');

    let creds = null;
    try {
        creds = loadCredentials(ctx.root, ctx.fsImpl);
        // Desde aquí, toda salida oculta contraseñas, alias y rutas del keystore.
        ctx.secrets.push(...credentialSecrets(creds));
        ctx.out(`Credenciales: ${CREDENTIALS_FILE} válido; keystore encontrado.`);
    } catch (error) {
        if (!(error instanceof SigningError)) {
            throw error;
        }
        errors.push(error.message);
    }

    let expected = null;
    let expectedFailed = false;
    try {
        expected = loadExpected(ctx.root, ctx);
    } catch (error) {
        if (!(error instanceof SigningError)) {
            throw error;
        }
        expectedFailed = true;
        errors.push(error.message);
    }

    const keystoreFingerprint = creds && ctx.tools.keytool ? checkKeystore(ctx, creds, errors) : null;

    if (expected) {
        ctx.out(`Huella esperada (${expected.source}): ${formatFingerprint(expected.sha256)}`);
        if (keystoreFingerprint && keystoreFingerprint !== expected.sha256) {
            errors.push('El certificado del keystore local no coincide con la huella esperada.');
        } else if (keystoreFingerprint) {
            ctx.out('El certificado del keystore coincide con la huella esperada.');
        }
    } else if (!expectedFailed) {
        errors.push(MISSING_EXPECTED_MESSAGE);
    }

    return finish(ctx, errors, 'configuración de firma Release válida.');
}

function resolveArtifact(ctx, file, extension) {
    const filePath = path.resolve(ctx.root, file);
    const shown = displayPath(ctx.root, filePath);
    if (path.extname(filePath).toLowerCase() !== extension) {
        throw new UsageError(`Se esperaba un archivo ${extension}: ${shown}`);
    }
    if (!isFile(ctx.fsImpl, filePath)) {
        throw new SigningError(`No existe el artefacto ${shown}. Compílalo primero o indica otra ruta.`);
    }
    return { filePath, shown };
}

function printSigners(ctx, fingerprints, dns) {
    ctx.out(`Firmantes: ${fingerprints.length}`);
    for (const fp of fingerprints) {
        ctx.out(`  SHA-256: ${formatFingerprint(fp)}`);
    }
    for (const dn of dns) {
        ctx.out(`  DN: ${dn}`);
    }
}

function printMode(ctx) {
    ctx.out(ctx.current
        ? `Modo: estricto (--current): firma + Application ID, Version Name y Version Code de ${APP_CONFIG_FILE}.`
        : 'Modo: firma (sin --current): no comprueba la versión; admite artefactos históricos.');
}

function formatIdentity(identity) {
    return `${identity.applicationId} ${identity.versionName} (${identity.versionCode})`;
}

/**
 * Modo estricto: lee la identidad del artefacto con `read` y la compara con
 * app.json. Devuelve la lista de errores.
 */
function checkIdentity(ctx, expectedIdentity, read) {
    const { identity, problem } = read();
    ctx.out(`Identidad esperada (${expectedIdentity.source}): ${formatIdentity(expectedIdentity)}`);
    if (!identity) {
        return [problem];
    }
    ctx.out(`Identidad del artefacto: ${formatIdentity(identity)}`);
    const errors = compareIdentity(expectedIdentity, identity);
    if (errors.length === 0) {
        ctx.out('La identidad y la versión coinciden con la configuración actual.');
    }
    return errors;
}

function readApkIdentity(ctx, filePath) {
    const result = callTool(ctx, ctx.tools.aapt2, ['dump', 'badging', filePath], {}, 'aapt2');
    if (result.status !== 0) {
        return { identity: null, problem: `aapt2 no pudo leer el manifiesto del APK.${errorDetail(result, ctx.secrets)}` };
    }
    return parseAaptBadging(result.stdout);
}

function readAabIdentity(ctx, filePath) {
    const result = callTool(ctx, ctx.tools.java,
        [...JAVA_LOCALE, '-jar', ctx.tools.bundletool.path, 'dump', 'manifest', '--bundle', filePath], {}, 'bundletool');
    if (result.status !== 0) {
        return { identity: null, problem: `bundletool no pudo leer el manifiesto del AAB.${errorDetail(result, ctx.secrets)}` };
    }
    return parseBundletoolManifest(result.stdout);
}

function runApksigner(ctx, filePath) {
    const result = callTool(ctx, ctx.tools.java,
        [...JAVA_LOCALE, '-jar', ctx.tools.apksigner.path, 'verify', '--verbose', '--print-certs', filePath],
        {}, 'apksigner');
    return { result, parsed: parseApksignerOutput(`${result.stdout}\n${result.stderr}`) };
}

function cmdVerifyApk(ctx) {
    const { filePath, shown } = resolveArtifact(ctx, ctx.file || DEFAULT_APK, '.apk');
    requireTools(ctx.tools, ctx.current ? ['java', 'apksigner', 'aapt2'] : ['java', 'apksigner']);
    const expected = loadExpected(ctx.root, ctx);
    const expectedIdentity = ctx.current ? loadAppIdentity(ctx.root, ctx.fsImpl) : null;
    ctx.out(`Artefacto: ${shown}`);
    printMode(ctx);

    const { result, parsed } = runApksigner(ctx, filePath);
    // Un código 0 no basta: se exige "Verifies", un esquema verificado y firmantes.
    if (result.status !== 0 || !parsed.verifies || parsed.doesNotVerify) {
        return finish(ctx, [`apksigner no pudo verificar la firma del APK (sin firma, dañado o modificado).${errorDetail(result, ctx.secrets)}`]);
    }
    if (parsed.schemes.length === 0 || parsed.signerCount < 1) {
        return finish(ctx, ['El APK no tiene ningún esquema de firma verificado ni firmantes.', ...parsed.problems]);
    }
    ctx.out(`apksigner: firma íntegra (esquemas ${parsed.schemes.join(', ')}).`);
    printSigners(ctx, parsed.fingerprints, parsed.dns);
    if (expected) {
        ctx.out(`Huella esperada (${expected.source}): ${formatFingerprint(expected.sha256)}`);
    }
    const errors = [...parsed.problems, ...evaluateSigners(parsed, expected)];
    if (ctx.current) {
        errors.push(...checkIdentity(ctx, expectedIdentity, () => readApkIdentity(ctx, filePath)));
    }
    return finish(ctx, errors, ctx.current
        ? 'APK firmado con el certificado esperado y correspondiente a la versión actual.'
        : 'APK firmado correctamente con el certificado esperado (la versión no se comprobó; usa --current).');
}

/** Firmantes de un JAR/AAB según `keytool -printcert -jarfile`. */
function readJarCertificates(ctx, filePath) {
    const result = callTool(ctx, ctx.tools.keytool, [...JDK_TOOL_LOCALE, '-printcert', '-jarfile', filePath], {}, 'keytool');
    if (result.status !== 0) {
        return { fingerprints: [], dns: [], signerCount: 0,
            problems: [`keytool no pudo leer los certificados del archivo.${errorDetail(result, ctx.secrets)}`] };
    }
    const { signers, problems } = parseJarSigners(result.stdout);
    return {
        fingerprints: unique(signers.map((c) => c.sha256)),
        dns: unique(signers.map((c) => c.dn).filter(Boolean)),
        signerCount: signers.length,
        problems
    };
}

function cmdVerifyAab(ctx) {
    const { filePath, shown } = resolveArtifact(ctx, ctx.file || DEFAULT_AAB, '.aab');
    requireTools(ctx.tools, ctx.current ? ['jarsigner', 'keytool', 'java', 'bundletool'] : ['jarsigner', 'keytool']);
    const expected = loadExpected(ctx.root, ctx);
    const expectedIdentity = ctx.current ? loadAppIdentity(ctx.root, ctx.fsImpl) : null;
    ctx.out(`Artefacto: ${shown}`);
    printMode(ctx);

    const result = callTool(ctx, ctx.tools.jarsigner, [...JDK_TOOL_LOCALE, '-verify', filePath], {}, 'jarsigner');
    const parsed = parseJarsignerOutput(`${result.stdout}\n${result.stderr}`);
    // jarsigner devuelve 0 incluso con un archivo sin firmar ("jar is unsigned").
    if (result.status !== 0 || !parsed.verified || parsed.unsigned || parsed.ambiguous) {
        return finish(ctx, [`jarsigner no pudo verificar la firma del AAB (sin firma, dañado, modificado o salida inesperada).${errorDetail(result, ctx.secrets)}`]);
    }
    if (parsed.unsignedEntries) {
        return finish(ctx, ['El AAB contiene entradas sin firmar.']);
    }
    ctx.out('jarsigner: firma íntegra.');

    const signers = readJarCertificates(ctx, filePath);
    printSigners(ctx, signers.fingerprints, signers.dns);
    if (expected) {
        ctx.out(`Huella esperada (${expected.source}): ${formatFingerprint(expected.sha256)}`);
    }
    const errors = [...signers.problems, ...evaluateSigners(signers, expected)];
    if (ctx.current) {
        errors.push(...checkIdentity(ctx, expectedIdentity, () => readAabIdentity(ctx, filePath)));
    }
    return finish(ctx, errors, ctx.current
        ? 'AAB firmado con el certificado esperado y correspondiente a la versión actual.'
        : 'AAB firmado correctamente con el certificado esperado (la versión no se comprobó; usa --current).');
}

function cmdFingerprint(ctx) {
    if (!ctx.file) {
        throw new UsageError('fingerprint requiere un archivo .apk o .aab.');
    }
    const extension = path.extname(ctx.file).toLowerCase();
    if (extension !== '.apk' && extension !== '.aab') {
        throw new UsageError('fingerprint solo acepta archivos .apk o .aab.');
    }
    const { filePath, shown } = resolveArtifact(ctx, ctx.file, extension);
    ctx.out(`Artefacto: ${shown}`);
    let signers;
    if (extension === '.apk') {
        requireTools(ctx.tools, ['java', 'apksigner']);
        signers = runApksigner(ctx, filePath).parsed;
    } else {
        requireTools(ctx.tools, ['keytool']);
        signers = readJarCertificates(ctx, filePath);
    }
    if (signers.fingerprints.length === 0) {
        return finish(ctx, ['No se encontró ningún certificado de firma.']);
    }
    printSigners(ctx, signers.fingerprints, signers.dns);
    ctx.out('');
    ctx.out('Solo consulta: no valida la integridad ni compara con la huella esperada.');
    ctx.out('No uses esta huella como "esperada" sin confirmarla en una fuente independiente.');
    return EXIT_OK;
}

const COMMANDS = {
    tools: cmdTools,
    check: cmdCheck,
    'verify-apk': cmdVerifyApk,
    'verify-aab': cmdVerifyAab,
    fingerprint: cmdFingerprint
};

// CLI --------------------------------------------------------------------------

const VALUE_OPTIONS = ['expected', 'root', 'bundletool'];

function parseArgs(argv, env = {}) {
    const options = {
        help: false, command: null, file: undefined, expected: undefined, root: undefined,
        bundletool: undefined, current: false
    };
    const positional = [];
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        const name = arg.startsWith('--') ? arg.slice(2).split('=')[0] : null;
        if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if (arg === '--current') {
            options.current = true;
        } else if (VALUE_OPTIONS.includes(name) && arg === `--${name}`) {
            const value = argv[i + 1];
            if (value === undefined || value.startsWith('--')) {
                throw new UsageError(`${arg} requiere un valor.`);
            }
            options[name] = value;
            i += 1;
        } else if (VALUE_OPTIONS.includes(name)) {
            options[name] = arg.slice(name.length + 3);
        } else if (arg.startsWith('-')) {
            throw new UsageError(`Opción desconocida: ${arg}`);
        } else {
            positional.push(arg);
        }
    }
    // `npm run x --expected y` (sin "--") hace que npm consuma la opción.
    if (options.expected === undefined && env.npm_config_expected !== undefined) {
        throw new UsageError('npm consumió --expected. Escríbelo después de "--": npm run <script> -- --expected <sha256>');
    }
    if (!options.current && env.npm_config_current !== undefined) {
        throw new UsageError('npm consumió --current. Escríbelo después de "--": npm run <script> -- --current');
    }
    if (options.bundletool === undefined && env.npm_config_bundletool !== undefined) {
        throw new UsageError('npm consumió --bundletool. Escríbelo después de "--": npm run <script> -- --bundletool <jar>');
    }
    if (options.help) {
        return options;
    }
    const [command, file, ...extra] = positional;
    if (!command) {
        throw new UsageError('Falta el comando.');
    }
    if (!Object.hasOwn(COMMANDS, command)) {
        throw new UsageError(`Comando desconocido: ${command}`);
    }
    const isVerify = command === 'verify-apk' || command === 'verify-aab';
    const takesFile = isVerify || command === 'fingerprint';
    if (extra.length > 0 || (file !== undefined && !takesFile)) {
        throw new UsageError('Demasiados argumentos.');
    }
    if (options.current && !isVerify) {
        throw new UsageError('--current solo se admite con verify-apk y verify-aab.');
    }
    return { ...options, command, file };
}

/**
 * Punto de entrada testeable: devuelve el código de salida en lugar de llamar
 * a process.exit. `runner` permite simular las herramientas en las pruebas.
 * Toda línea mostrada pasa por `redact` con los secretos conocidos (`ctx.secrets`).
 */
function run(argv, {
    root: defaultRoot = path.resolve(__dirname, '..'),
    env = process.env,
    platform = process.platform,
    fsImpl = fs,
    runner = defaultRunner,
    stdout = console.log,
    stderr = console.error
} = {}) {
    let options;
    try {
        options = parseArgs(argv, env);
    } catch (error) {
        if (error instanceof UsageError) {
            stderr(`ERROR: ${error.message}`);
            stderr('Usa --help para ver la ayuda.');
            return EXIT_USAGE;
        }
        throw error;
    }
    if (options.help) {
        stdout(HELP);
        return EXIT_OK;
    }
    const secrets = [];
    const ctx = {
        root: options.root ? path.resolve(options.root) : defaultRoot,
        file: options.file,
        cliValue: options.expected,
        current: options.current,
        env,
        fsImpl,
        runner,
        tools: resolveTools({ env, platform, fsImpl, bundletool: options.bundletool }),
        secrets,
        out: (line) => stdout(redact(line, secrets)),
        err: (line) => stderr(redact(line, secrets))
    };
    try {
        return COMMANDS[options.command](ctx);
    } catch (error) {
        if (error instanceof UsageError) {
            ctx.err(`ERROR: ${error.message}`);
            return EXIT_USAGE;
        }
        if (error instanceof SigningError) {
            ctx.err(`ERROR: ${error.message}`);
            ctx.err('Resultado: FALLÓ.');
            return EXIT_FAILURE;
        }
        // Error inesperado: se relanza sin secretos en el mensaje ni en la pila.
        const safe = new Error(redact(error && error.message ? error.message : String(error), secrets));
        safe.name = error && error.name ? error.name : 'Error';
        safe.stack = redact(error && error.stack ? error.stack : safe.message, secrets);
        throw safe;
    }
}

if (require.main === module) {
    try {
        process.exitCode = run(process.argv.slice(2));
    } catch (error) {
        console.error(`Error inesperado: ${error && error.message ? error.message : error}`);
        process.exitCode = EXIT_FAILURE;
    }
}

module.exports = {
    EXIT_OK,
    EXIT_FAILURE,
    EXIT_USAGE,
    CREDENTIALS_FILE,
    EXPECTED_FILE,
    EXPECTED_ENV,
    APP_CONFIG_FILE,
    BUNDLETOOL_ENV,
    AAPT2_ENV,
    STORE_PASS_ENV,
    KEY_PASS_ENV,
    SigningError,
    UsageError,
    normalizeFingerprint,
    formatFingerprint,
    redact,
    credentialSecrets,
    resolveTools,
    loadCredentials,
    loadExpected,
    loadAppIdentity,
    parseApksignerOutput,
    parseJarsignerOutput,
    parseJarSigners,
    parseKeystoreEntry,
    parseKeytoolCertificates,
    parseAaptBadging,
    parseBundletoolManifest,
    compareIdentity,
    evaluateSigners,
    parseArgs,
    run
};
