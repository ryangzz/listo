/*
 * Administrador de versiones
 *
 * Responsabilidad: leer, validar, incrementar y sincronizar la versión de una
 * app Expo. `app.json` es la ÚNICA fuente principal (`expo.version` y
 * `expo.android.versionCode`); `package.json` y `package-lock.json` solo
 * reflejan `expo.version`.
 * Capa: herramienta de desarrollo (Node.js, solo módulos nativos). No forma
 * parte de la app y no contiene nombres ni identificadores de un proyecto
 * concreto: todo se lee de los archivos.
 * Se comunica con: `app.json`, `package.json` y `package-lock.json` de la raíz
 * del proyecto (por defecto, la carpeta padre de `scripts/`), y con sus propios
 * archivos auxiliares: `.version.lock` (bloqueo), `.<archivo>.version-backup`
 * (respaldos) y `.<archivo>.version-tmp-*` (temporales). Gradle lee `app.json`
 * por su cuenta; este script no toca `android/` ni `eas.json`.
 *
 * Uso:
 *   node scripts/version.cjs current                 Muestra la versión y la sincronización
 *   node scripts/version.cjs check                   Verifica (código de salida 1 si hay errores)
 *   node scripts/version.cjs patch|minor|major       Incrementa la versión y el versionCode
 *   node scripts/version.cjs set <X.Y.Z> <code>      Establece versión y versionCode
 *   node scripts/version.cjs sync                    Copia la versión de app.json a los demás
 *
 * Opciones:
 *   --dry-run            Muestra los cambios sin escribir archivos.
 *   --require-lockfile   Exige package-lock.json (proyectos npm).
 *   --root <dir>         Raíz del proyecto (por defecto, la carpeta padre de scripts/).
 *   --help               Muestra la ayuda.
 *
 * Nunca ejecuta `npm version`, `npm install`, git ni EAS.
 *
 * Ver scripts/version.md para la guía completa.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Límite de versionCode que acepta Google Play.
const MAX_VERSION_CODE = 2100000000;

// Código de salida para errores de uso (argumentos incorrectos).
const EXIT_USAGE = 2;

const APP_FILE = 'app.json';
const PACKAGE_FILE = 'package.json';
const LOCK_FILE = 'package-lock.json';
const MANAGED_FILES = [APP_FILE, PACKAGE_FILE, LOCK_FILE];

// Archivos auxiliares de esta herramienta (excluidos en .gitignore y .easignore).
const OPERATION_LOCK = '.version.lock';
const BACKUP_SUFFIX = '.version-backup';
const TEMP_MARKER = '.version-tmp-';

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const BUMP_COMMANDS = new Set(['patch', 'minor', 'major']);
const WRITE_COMMANDS = new Set(['patch', 'minor', 'major', 'set', 'sync']);
const COMMANDS = new Set(['current', 'check', ...WRITE_COMMANDS]);

const RETRYABLE_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRIES = 5;
const RENAME_RETRY_DELAY_MS = 100;

const HELP = `Administrador de versiones (fuente principal: app.json)

Uso:
  node scripts/version.cjs <comando> [opciones]

Comandos:
  current                 Muestra nombre, Application ID, versión, versionCode y sincronización
  check                   Verifica formato y sincronización; no modifica archivos
  patch                   1.2.3 (n) -> 1.2.4 (n+1)
  minor                   1.2.3 (n) -> 1.3.0 (n+1)
  major                   1.2.3 (n) -> 2.0.0 (n+1)
  set <X.Y.Z> <code>      Establece versión y versionCode (sin retrocesos)
  sync                    Copia la versión de app.json a package.json y package-lock.json

Opciones:
  --dry-run               Muestra los cambios sin escribir archivos
  --require-lockfile      Exige package-lock.json (proyectos npm)
  --root <dir>            Raíz del proyecto (por defecto, la carpeta padre de scripts/)
  --help                  Muestra esta ayuda

Con npm, las opciones van después de "--":
  npm run version:patch -- --dry-run
  npm run version:set -- 2.0.0 10`;

class VersionError extends Error {}

class UsageError extends Error {}

// Versiones --------------------------------------------------------------------

/** Convierte "X.Y.Z" en { major, minor, patch } o devuelve null si no es válida. */
function parseVersion(value) {
    if (typeof value !== 'string') {
        return null;
    }
    const match = VERSION_PATTERN.exec(value);
    if (!match) {
        return null;
    }
    const parts = match.slice(1).map(Number);
    if (!parts.every(Number.isSafeInteger)) {
        return null;
    }
    const [major, minor, patch] = parts;
    return { major, minor, patch };
}

function isValidVersion(value) {
    return parseVersion(value) !== null;
}

function isValidVersionCode(value) {
    return Number.isInteger(value) && value >= 1 && value <= MAX_VERSION_CODE;
}

/** Devuelve un número negativo, 0 o positivo, como un comparador de sort. */
function compareVersions(a, b) {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (!left || !right) {
        throw new VersionError(`No se pueden comparar las versiones "${a}" y "${b}".`);
    }
    return (
        left.major - right.major ||
        left.minor - right.minor ||
        left.patch - right.patch
    );
}

/**
 * Incrementa un componente. La versión resultante se valida: si el componente
 * supera Number.MAX_SAFE_INTEGER se rechaza en lugar de producir una versión
 * que parseVersion no aceptaría.
 */
function bumpVersion(version, part) {
    const parsed = parseVersion(version);
    if (!parsed) {
        throw new VersionError(`La versión "${version}" no tiene el formato X.Y.Z.`);
    }
    const { major, minor, patch } = parsed;
    let next;
    switch (part) {
        case 'major':
            next = `${major + 1}.0.0`;
            break;
        case 'minor':
            next = `${major}.${minor + 1}.0`;
            break;
        case 'patch':
            next = `${major}.${minor}.${patch + 1}`;
            break;
        default:
            throw new VersionError(`Componente de versión desconocido: "${part}".`);
    }
    if (!isValidVersion(next)) {
        throw new VersionError(
            `No se puede incrementar ${part} de ${version}: el resultado supera el ` +
                `límite numérico seguro (${Number.MAX_SAFE_INTEGER}).`
        );
    }
    return next;
}

function nextVersionCode(versionCode) {
    const next = versionCode + 1;
    if (next > MAX_VERSION_CODE) {
        throw new VersionError(
            `versionCode ${versionCode} no se puede incrementar: el máximo permitido ` +
                `por Google Play es ${MAX_VERSION_CODE}.`
        );
    }
    return next;
}

function describeVersionCodeProblem(value) {
    if (value === undefined) {
        return 'no está definido';
    }
    if (typeof value !== 'number') {
        return `debe ser un número entero, no ${JSON.stringify(value)}`;
    }
    if (!Number.isInteger(value)) {
        return `debe ser un número entero, no ${value}`;
    }
    if (value < 1) {
        return `debe ser mayor que 0 (es ${value})`;
    }
    if (value > MAX_VERSION_CODE) {
        return `supera el máximo de Google Play (${MAX_VERSION_CODE}); es ${value}`;
    }
    return null;
}

// Archivos JSON ----------------------------------------------------------------

/** Detecta sangría, saltos de línea, BOM y salto final para reescribir igual. */
function detectFormat(text) {
    const bom = text.startsWith('\uFEFF');
    const body = bom ? text.slice(1) : text;
    const indentMatch = /^[ \t]+(?=")/m.exec(body);
    return {
        bom,
        eol: body.includes('\r\n') ? '\r\n' : '\n',
        indent: indentMatch ? indentMatch[0] : '  ',
        finalNewline: /\r?\n$/.test(body)
    };
}

function serializeJson(data, format) {
    let text = JSON.stringify(data, null, format.indent);
    if (format.eol !== '\n') {
        text = text.replace(/\n/g, format.eol);
    }
    if (format.finalNewline) {
        text += format.eol;
    }
    return (format.bom ? '\uFEFF' : '') + text;
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Lee y analiza un archivo JSON. Devuelve null si no existe y no es obligatorio.
 * Lanza VersionError si falta uno obligatorio o si su contenido no es válido.
 */
function readJsonFile(root, name, { required, fsImpl = fs }) {
    const filePath = path.join(root, name);
    let raw;
    try {
        raw = fsImpl.readFileSync(filePath, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') {
            if (required) {
                throw new VersionError(`No se encontró ${name} en ${root}.`);
            }
            return null;
        }
        throw new VersionError(`No se pudo leer ${name}: ${error.message}`);
    }
    const format = detectFormat(raw);
    let data;
    try {
        data = JSON.parse(format.bom ? raw.slice(1) : raw);
    } catch (error) {
        throw new VersionError(
            `${name} contiene JSON inválido (${error.message}). Corrígelo a mano; ` +
                'no se modificó ningún archivo.'
        );
    }
    if (!isPlainObject(data)) {
        throw new VersionError(`${name} debe contener un objeto JSON.`);
    }
    return { name, path: filePath, raw, format, data };
}

/**
 * Asigna `obj[key] = value` conservando el orden de las propiedades. Si la
 * propiedad no existe, la inserta justo después de `afterKey` (o al final).
 */
function withProperty(obj, key, value, afterKey) {
    if (Object.hasOwn(obj, key) || !Object.hasOwn(obj, afterKey)) {
        return { ...obj, [key]: value };
    }
    const result = {};
    for (const [k, v] of Object.entries(obj)) {
        result[k] = v;
        if (k === afterKey) {
            result[key] = value;
        }
    }
    return result;
}

// Proyecto ---------------------------------------------------------------------

/**
 * Devuelve el objeto de configuración de Expo dentro de app.json. Admite la
 * forma habitual `{ "expo": { ... } }` y la forma sin envoltorio.
 */
function getExpoConfig(appData) {
    if (Object.hasOwn(appData, 'expo')) {
        if (!isPlainObject(appData.expo)) {
            throw new VersionError(`${APP_FILE}: "expo" debe ser un objeto.`);
        }
        return { config: appData.expo, prefix: 'expo.' };
    }
    return { config: appData, prefix: '' };
}

function backupPathFor(filePath) {
    return path.join(path.dirname(filePath), `.${path.basename(filePath)}${BACKUP_SUFFIX}`);
}

function findLeftoverBackups(root, fsImpl = fs) {
    return MANAGED_FILES
        .map(name => backupPathFor(path.join(root, name)))
        .filter(backup => fsImpl.existsSync(backup));
}

/**
 * Lee y valida la estructura de los archivos, sin revisar respaldos. La usa la
 * verificación posterior a la escritura, cuando los respaldos propios todavía
 * existen.
 */
function readProjectFiles(root, { fsImpl = fs, requireLockfile = false } = {}) {
    const app = readJsonFile(root, APP_FILE, { required: true, fsImpl });
    const pkg = readJsonFile(root, PACKAGE_FILE, { required: true, fsImpl });
    // package-lock.json es opcional salvo en modo estricto: los proyectos con
    // otro gestor de paquetes no lo tienen.
    const lock = readJsonFile(root, LOCK_FILE, { required: false, fsImpl });
    if (!lock && requireLockfile) {
        throw new VersionError(
            `No se encontró ${LOCK_FILE} en ${root} y este proyecto lo exige ` +
                '(--require-lockfile). Genera el lockfile con tu flujo habitual de npm.'
        );
    }

    const expo = getExpoConfig(app.data);
    const android = expo.config.android;
    if (android !== undefined && !isPlainObject(android)) {
        throw new VersionError(`${APP_FILE}: "${expo.prefix}android" debe ser un objeto.`);
    }

    if (lock && lock.data.packages !== undefined) {
        if (!isPlainObject(lock.data.packages) || !isPlainObject(lock.data.packages[''])) {
            throw new VersionError(
                `${LOCK_FILE}: falta la entrada packages[""] del proyecto raíz. ` +
                    'Revisa el archivo; no se modificó ningún archivo.'
            );
        }
    }

    return {
        root,
        app,
        pkg,
        lock,
        expoPrefix: expo.prefix,
        name: expo.config.name,
        androidPackage: android ? android.package : undefined,
        version: expo.config.version,
        versionCode: android ? android.versionCode : undefined
    };
}

/**
 * Lee el proyecto para operar. Rechaza respaldos sueltos: si existen al
 * empezar (con el bloqueo ya adquirido), una operación anterior se interrumpió.
 */
function loadProject(root, options = {}) {
    const fsImpl = options.fsImpl ?? fs;
    const leftovers = findLeftoverBackups(root, fsImpl);
    if (leftovers.length > 0) {
        throw new VersionError(
            'Se encontraron respaldos de una operación anterior que no terminó:\n' +
                leftovers.map(file => `  - ${file}`).join('\n') +
                '\nCompara cada respaldo con su archivo original, conserva el correcto y ' +
                'borra el respaldo antes de volver a ejecutar este comando ' +
                '(ver "Recuperación" en scripts/version.md).'
        );
    }
    return readProjectFiles(root, { ...options, fsImpl });
}

/** Errores de la fuente principal (app.json). Lista vacía = válida. */
function validateSource(project) {
    const errors = [];
    const prefix = project.expoPrefix;
    if (project.version === undefined) {
        errors.push(`${APP_FILE}: ${prefix}version no está definido.`);
    } else if (!isValidVersion(project.version)) {
        errors.push(
            `${APP_FILE}: ${prefix}version "${project.version}" no tiene el formato ` +
                'estable X.Y.Z (solo números, sin ceros a la izquierda ni sufijos).'
        );
    }
    const codeProblem = describeVersionCodeProblem(project.versionCode);
    if (codeProblem) {
        errors.push(`${APP_FILE}: ${prefix}android.versionCode ${codeProblem}.`);
    }
    return errors;
}

/**
 * Compara cada archivo secundario con la versión de app.json.
 * Devuelve [{ file, field, value, ok }].
 */
function getSyncStatus(project) {
    const expected = project.version;
    const entries = [
        { file: PACKAGE_FILE, field: 'version', value: project.pkg.data.version }
    ];
    if (project.lock) {
        entries.push({ file: LOCK_FILE, field: 'version', value: project.lock.data.version });
        if (project.lock.data.packages) {
            entries.push({
                file: LOCK_FILE,
                field: 'packages[""].version',
                value: project.lock.data.packages[''].version
            });
        }
    }
    return entries.map(entry => ({ ...entry, ok: entry.value === expected }));
}

function isSynced(project) {
    return getSyncStatus(project).every(entry => entry.ok);
}

// Plan de cambios --------------------------------------------------------------

/**
 * Calcula el contenido nuevo de cada archivo para llegar a `target`
 * ({ version, versionCode }). Solo toca los campos de versión, y un archivo
 * solo se reescribe si alguno de sus campos de versión cambia.
 * Devuelve {
 *   changes: [{ file, field, from, to }],
 *   writes: [{ name, path, content, original, normalizes }]
 * }.
 */
function planChanges(project, target) {
    const changes = [];
    const writes = [];
    const prefix = project.expoPrefix;

    // app.json
    {
        const data = structuredClone(project.app.data);
        const config = prefix ? data.expo : data;
        const fileChanges = [];
        if (config.version !== target.version) {
            fileChanges.push({ file: APP_FILE, field: `${prefix}version`, from: config.version, to: target.version });
            config.version = target.version;
        }
        const android = config.android ?? {};
        if (android.versionCode !== target.versionCode) {
            fileChanges.push({
                file: APP_FILE,
                field: `${prefix}android.versionCode`,
                from: android.versionCode,
                to: target.versionCode
            });
            android.versionCode = target.versionCode;
            config.android = android;
        }
        addWrite(changes, writes, fileChanges, project.app, data);
    }

    // package.json
    {
        let data = structuredClone(project.pkg.data);
        const fileChanges = [];
        if (data.version !== target.version) {
            fileChanges.push({ file: PACKAGE_FILE, field: 'version', from: data.version, to: target.version });
            data = withProperty(data, 'version', target.version, 'name');
        }
        addWrite(changes, writes, fileChanges, project.pkg, data);
    }

    // package-lock.json (opcional). Las dependencias no se tocan.
    if (project.lock) {
        let data = structuredClone(project.lock.data);
        const fileChanges = [];
        if (data.version !== target.version) {
            fileChanges.push({ file: LOCK_FILE, field: 'version', from: data.version, to: target.version });
            data = withProperty(data, 'version', target.version, 'name');
        }
        if (data.packages) {
            const rootPackage = data.packages[''];
            if (rootPackage.version !== target.version) {
                fileChanges.push({
                    file: LOCK_FILE,
                    field: 'packages[""].version',
                    from: rootPackage.version,
                    to: target.version
                });
                data.packages = {
                    ...data.packages,
                    '': withProperty(rootPackage, 'version', target.version, 'name')
                };
            }
        }
        addWrite(changes, writes, fileChanges, project.lock, data);
    }

    return { changes, writes };
}

/**
 * Registra la escritura de un archivo SOLO si cambia algún campo de versión.
 * Un archivo sin cambios nunca se reescribe, aunque su formato difiera del
 * que produce el serializador.
 */
function addWrite(changes, writes, fileChanges, file, data) {
    if (fileChanges.length === 0) {
        return;
    }
    changes.push(...fileChanges);
    writes.push({
        name: file.name,
        path: file.path,
        content: serializeJson(data, file.format),
        original: file.raw,
        // true si el formato original no se puede reproducir exactamente
        // (espacios, sangría mixta, escapes...): se avisa antes de escribir.
        normalizes: serializeJson(file.data, file.format) !== file.raw
    });
}

/** Calcula { version, versionCode } de destino según el comando. */
function computeTarget(command, project, positional) {
    const sourceErrors = validateSource(project);
    if (sourceErrors.length > 0) {
        throw new VersionError(
            `La fuente principal no es válida:\n${sourceErrors.map(e => `  - ${e}`).join('\n')}\n` +
                `Corrige ${APP_FILE} a mano.`
        );
    }

    if (command === 'sync') {
        return { version: project.version, versionCode: project.versionCode };
    }

    if (!isSynced(project)) {
        throw new VersionError(
            'Las versiones no están sincronizadas con app.json. Ejecuta primero ' +
                '"npm run version:sync" (o "node scripts/version.cjs sync") y revisa el resultado.'
        );
    }

    if (BUMP_COMMANDS.has(command)) {
        return {
            version: bumpVersion(project.version, command),
            versionCode: nextVersionCode(project.versionCode)
        };
    }

    // set
    const [version, codeText] = positional;
    if (!isValidVersion(version)) {
        throw new VersionError(
            `Versión inválida: "${version}". Usa el formato estable X.Y.Z (por ejemplo 2.0.0).`
        );
    }
    const versionCode = /^\d+$/.test(codeText) ? Number(codeText) : NaN;
    if (!isValidVersionCode(versionCode)) {
        throw new VersionError(
            `versionCode inválido: "${codeText}". Debe ser un entero entre 1 y ${MAX_VERSION_CODE}.`
        );
    }
    if (compareVersions(version, project.version) < 0) {
        throw new VersionError(
            `La versión ${version} es anterior a la actual (${project.version}). ` +
                'No se permiten retrocesos.'
        );
    }
    if (version === project.version && versionCode === project.versionCode) {
        return { version, versionCode };
    }
    if (versionCode <= project.versionCode) {
        throw new VersionError(
            `El versionCode ${versionCode} debe ser mayor que el actual (${project.versionCode}). ` +
                'Google Play rechaza versionCode repetidos o menores.'
        );
    }
    return { version, versionCode };
}

/** Última barrera antes de escribir: el destino debe ser válido. */
function assertValidTarget(target) {
    if (!isValidVersion(target.version)) {
        throw new VersionError(`La versión calculada "${target.version}" no es válida; no se escribió nada.`);
    }
    if (!isValidVersionCode(target.versionCode)) {
        throw new VersionError(`El versionCode calculado "${target.versionCode}" no es válido; no se escribió nada.`);
    }
}

// Bloqueo de operaciones -------------------------------------------------------

function lockPathFor(root) {
    return path.join(root, OPERATION_LOCK);
}

function describeProcess(pid) {
    if (!Number.isInteger(pid) || pid <= 0) {
        return 'desconocido';
    }
    try {
        process.kill(pid, 0);
        return 'parece seguir en ejecución';
    } catch (error) {
        return error.code === 'EPERM' ? 'parece seguir en ejecución' : 'ya no está en ejecución';
    }
}

function describeExistingLock(lockPath, fsImpl) {
    let info = null;
    try {
        info = JSON.parse(fsImpl.readFileSync(lockPath, 'utf8'));
    } catch {
        // Contenido ilegible: se informa sin detalles.
    }
    if (!isPlainObject(info)) {
        return '  (contenido del bloqueo ilegible)';
    }
    return [
        `  PID:      ${info.pid} (${describeProcess(info.pid)}; dato informativo, el PID pudo reutilizarse)`,
        `  Comando:  ${info.command ?? '(desconocido)'}`,
        `  Creado:   ${info.createdAt ?? '(desconocido)'}`
    ].join('\n');
}

/**
 * Crea `.version.lock` con apertura exclusiva ('wx'). Si ya existe, lanza
 * VersionError con instrucciones. Nunca borra un bloqueo ajeno.
 */
function acquireOperationLock(root, command, fsImpl = fs) {
    const lockPath = lockPathFor(root);
    let fd;
    try {
        fd = fsImpl.openSync(lockPath, 'wx');
    } catch (error) {
        if (error.code === 'EEXIST') {
            throw new VersionError(
                'Otra operación de versiones está en curso o terminó de forma abrupta.\n' +
                    `Bloqueo: ${lockPath}\n${describeExistingLock(lockPath, fsImpl)}\n` +
                    'Si estás seguro de que no se está ejecutando ninguna otra operación:\n' +
                    '  1. Ejecuta "npm run version:check" y revisa los archivos.\n' +
                    '  2. Si existen archivos .version-backup, sigue "Recuperación" en scripts/version.md.\n' +
                    `  3. Borra ${OPERATION_LOCK} a mano y vuelve a intentarlo.`
            );
        }
        throw new VersionError(`No se pudo crear el bloqueo ${lockPath}: ${error.message}`);
    }
    let failure = null;
    try {
        const info = { pid: process.pid, command, createdAt: new Date().toISOString() };
        fsImpl.writeFileSync(fd, JSON.stringify(info, null, 2) + '\n', 'utf8');
    } catch (error) {
        failure = error;
    }
    try {
        fsImpl.closeSync(fd);
    } catch (error) {
        failure ??= error;
    }
    if (failure) {
        // El archivo lo creó este proceso: es seguro borrarlo.
        tryUnlink(fsImpl, lockPath);
        throw new VersionError(`No se pudo escribir el bloqueo ${lockPath}: ${failure.message}`);
    }
    return { path: lockPath };
}

/** Devuelve true si el bloqueo propio se borró. */
function releaseOperationLock(lock, fsImpl = fs) {
    return tryUnlink(fsImpl, lock.path);
}

// Escritura con respaldos ------------------------------------------------------

function sleepSync(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** rename con reintentos: en Windows un antivirus o editor puede bloquear el archivo un instante. */
function renameWithRetry(fsImpl, from, to) {
    for (let attempt = 1; ; attempt++) {
        try {
            fsImpl.renameSync(from, to);
            return;
        } catch (error) {
            if (!RETRYABLE_FS_CODES.has(error.code) || attempt >= RENAME_RETRIES) {
                throw error;
            }
            sleepSync(RENAME_RETRY_DELAY_MS);
        }
    }
}

function tryUnlink(fsImpl, filePath) {
    try {
        fsImpl.unlinkSync(filePath);
        return true;
    } catch (error) {
        return error.code === 'ENOENT';
    }
}

/**
 * Nombre único del temporal de esta operación. Incluye PID, hora y bytes
 * aleatorios, y se abre con 'wx': si ya existiera (de otro proceso), la
 * apertura falla y ese archivo no se toca.
 */
function tempPathFor(filePath, operationId) {
    return path.join(
        path.dirname(filePath),
        `.${path.basename(filePath)}${TEMP_MARKER}${operationId}`
    );
}

/**
 * Escribe `content` en un temporal nuevo y lo sincroniza con el disco. Si falla
 * después de crearlo (escritura, fsync o cierre), lo borra antes de lanzar el
 * error.
 */
function writeTempFile(fsImpl, filePath, content) {
    const fd = fsImpl.openSync(filePath, 'wx');
    let failure = null;
    try {
        fsImpl.writeFileSync(fd, content, 'utf8');
        fsImpl.fsyncSync(fd);
    } catch (error) {
        failure = error;
    }
    try {
        fsImpl.closeSync(fd);
    } catch (error) {
        failure ??= error;
    }
    if (failure) {
        tryUnlink(fsImpl, filePath);
        throw failure;
    }
}

/**
 * Copia cada respaldo sobre su original y comprueba que el contenido quedó
 * igual al original leído al principio. Devuelve los que no se restauraron.
 */
function restoreOriginals(items, fsImpl) {
    const notRestored = [];
    for (const item of items) {
        try {
            fsImpl.copyFileSync(item.backup, item.path);
            if (fsImpl.readFileSync(item.path, 'utf8') !== item.original) {
                throw new Error('el contenido restaurado no coincide');
            }
        } catch {
            notRestored.push(item);
        }
    }
    return notRestored;
}

/** Borra los respaldos. Devuelve las rutas que no se pudieron borrar. */
function removeBackups(items, fsImpl) {
    return items.filter(item => !tryUnlink(fsImpl, item.backup)).map(item => item.backup);
}

function restoreFailureMessage(items) {
    return (
        'No se pudieron restaurar todos los archivos y los respaldos se conservaron. ' +
        'Restáuralos a mano (ver "Recuperación" en scripts/version.md):\n' +
        items.map(item => `  - ${item.backup} -> ${item.path}`).join('\n')
    );
}

/**
 * Reemplaza los archivos y DEJA los respaldos en disco para que el llamador
 * verifique el resultado y después llame a `finishWrites` o `rollbackWrites`.
 *   1. Escribe y verifica un temporal por archivo en la misma carpeta.
 *   2. Copia cada original a su respaldo.
 *   3. Renombra cada temporal sobre su original.
 * Si algo falla, deshace lo hecho (temporales propios, respaldos y archivos
 * ya reemplazados) y lanza VersionError.
 *
 * No es una transacción atómica entre varios archivos: si el proceso muere
 * entre dos renombrados, quedan los respaldos en disco para recuperar a mano.
 */
function replaceFiles(writes, fsImpl = fs) {
    const operationId = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const items = writes.map(write => ({
        ...write,
        tmp: tempPathFor(write.path, operationId),
        backup: backupPathFor(write.path)
    }));
    const createdTemps = [];
    const cleanTemps = () => createdTemps.forEach(tmp => tryUnlink(fsImpl, tmp));

    // 1. Temporales
    try {
        for (const item of items) {
            writeTempFile(fsImpl, item.tmp, item.content);
            createdTemps.push(item.tmp);
            const written = fsImpl.readFileSync(item.tmp, 'utf8');
            if (written !== item.content) {
                throw new Error(`el temporal de ${item.name} no coincide con lo esperado`);
            }
        }
    } catch (error) {
        cleanTemps();
        throw new VersionError(
            `No se pudo preparar la escritura (${error.message}). No se modificó ningún archivo.`
        );
    }

    // 2. Respaldos
    const backedUp = [];
    try {
        for (const item of items) {
            fsImpl.copyFileSync(item.path, item.backup, fs.constants.COPYFILE_EXCL);
            backedUp.push(item);
        }
    } catch (error) {
        removeBackups(backedUp, fsImpl);
        cleanTemps();
        throw new VersionError(
            `No se pudo crear un respaldo (${error.message}). No se modificó ningún archivo.`
        );
    }

    // 3. Reemplazo
    const replaced = [];
    try {
        for (const item of items) {
            renameWithRetry(fsImpl, item.tmp, item.path);
            replaced.push(item);
        }
    } catch (error) {
        const failed = items[replaced.length];
        cleanTemps();
        const notRestored = restoreOriginals(replaced, fsImpl);
        if (notRestored.length > 0) {
            throw new VersionError(
                `Error al escribir ${failed.name} (${error.message}).\n${restoreFailureMessage(notRestored)}`
            );
        }
        removeBackups(items, fsImpl);
        throw new VersionError(
            `Error al escribir ${failed.name} (${error.message}). Se restauraron los archivos ` +
                'originales; no quedó ningún cambio aplicado.'
        );
    }

    return { items };
}

/**
 * Comprueba en disco que cada archivo escrito contiene exactamente lo planeado
 * y que el proyecto completo quedó con el destino. Devuelve una lista de
 * problemas (vacía = correcto). No revisa respaldos: los propios aún existen.
 */
function verifyWrites(root, writes, target, { fsImpl = fs, requireLockfile = false } = {}) {
    const problems = [];
    for (const write of writes) {
        try {
            if (fsImpl.readFileSync(write.path, 'utf8') !== write.content) {
                problems.push(`${write.name} no contiene el contenido esperado.`);
            }
        } catch (error) {
            problems.push(`No se pudo leer ${write.name}: ${error.message}`);
        }
    }
    try {
        const project = readProjectFiles(root, { fsImpl, requireLockfile });
        if (project.version !== target.version || project.versionCode !== target.versionCode) {
            problems.push(
                `app.json quedó en ${project.version} (${project.versionCode}); ` +
                    `se esperaba ${target.version} (${target.versionCode}).`
            );
        }
        for (const entry of getSyncStatus(project).filter(e => !e.ok)) {
            problems.push(`${entry.file} ${entry.field} quedó en ${show(entry.value)}.`);
        }
    } catch (error) {
        problems.push(error.message);
    }
    return problems;
}

// Salida -----------------------------------------------------------------------

function show(value) {
    return value === undefined ? '(no definido)' : String(value);
}

function lockNotice(root, fsImpl) {
    return fsImpl.existsSync(lockPathFor(root))
        ? `Aviso: existe ${OPERATION_LOCK}; puede haber una operación de versiones en curso.`
        : null;
}

function formatStatus(project) {
    const lines = [];
    const prefix = project.expoPrefix;
    const sourceErrors = validateSource(project);
    const sync = getSyncStatus(project);
    const fileWidth = Math.max(...MANAGED_FILES.map(name => name.length));
    const fieldWidth = Math.max(
        `${prefix}android.versionCode`.length,
        ...sync.map(entry => entry.field.length)
    );
    const row = (ok, file, field, value) =>
        `  [${ok ? 'OK' : 'X '}] ${file.padEnd(fileWidth)}  ${field.padEnd(fieldWidth)}  ${show(value)}`;

    lines.push(`Aplicación:      ${show(project.name)}`);
    lines.push(`Application ID:  ${show(project.androidPackage)}`);
    lines.push(`Version Name:    ${show(project.version)}`);
    lines.push(`Version Code:    ${show(project.versionCode)}`);
    lines.push('');
    lines.push('Archivos (fuente principal: app.json):');
    lines.push(row(isValidVersion(project.version), APP_FILE, `${prefix}version`, project.version));
    lines.push(
        row(
            describeVersionCodeProblem(project.versionCode) === null,
            APP_FILE,
            `${prefix}android.versionCode`,
            project.versionCode
        )
    );
    for (const entry of sync) {
        lines.push(row(entry.ok, entry.file, entry.field, entry.value));
    }
    if (!project.lock) {
        lines.push(`  [--] ${LOCK_FILE.padEnd(fileWidth)}  no existe; se omite`);
    }
    lines.push('');
    for (const error of sourceErrors) {
        lines.push(`Error: ${error}`);
    }
    const unsynced = sync.filter(entry => !entry.ok);
    if (unsynced.length > 0) {
        for (const entry of unsynced) {
            lines.push(
                `Error: ${entry.file} ${entry.field} es ${show(entry.value)}; ` +
                    `debería ser ${show(project.version)}.`
            );
        }
        if (sourceErrors.length === 0) {
            lines.push('Ejecuta "npm run version:sync" para sincronizar.');
        }
    }
    const ok = sourceErrors.length === 0 && unsynced.length === 0;
    lines.push(ok ? 'Estado: sincronizado y válido.' : 'Estado: con inconsistencias.');
    return { text: lines.join('\n'), ok };
}

function formatChanges(changes) {
    return changes
        .map(change => `  ${change.file}  ${change.field}: ${show(change.from)} -> ${show(change.to)}`)
        .join('\n');
}

function formatNormalizationNotices(writes) {
    return writes
        .filter(write => write.normalizes)
        .map(
            write =>
                `Aviso: el formato de ${write.name} no se puede conservar exactamente; al ` +
                'escribirlo se normalizarán espacios y sangría (el contenido no cambia salvo la versión).'
        );
}

// Línea de comandos ------------------------------------------------------------

function parseArgs(argv, env = process.env) {
    const options = {
        command: null,
        positional: [],
        dryRun: false,
        requireLockfile: false,
        root: null,
        help: false
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--dry-run') {
            options.dryRun = true;
        } else if (arg === '--require-lockfile') {
            options.requireLockfile = true;
        } else if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else if (arg === '--root') {
            if (i + 1 >= argv.length) {
                throw new UsageError('Falta la carpeta después de --root.');
            }
            options.root = argv[++i];
        } else if (arg.startsWith('--root=')) {
            options.root = arg.slice('--root='.length);
        } else if (arg.startsWith('-') && !/^-\d/.test(arg)) {
            throw new UsageError(`Opción desconocida: ${arg}`);
        } else if (options.command === null) {
            options.command = arg;
        } else {
            options.positional.push(arg);
        }
    }
    // `npm run x --dry-run` (sin "--") consume la opción y la deja en esta
    // variable. Se respeta para no escribir por error.
    if (env.npm_config_dry_run === 'true') {
        options.dryRun = true;
    }
    if (options.help) {
        return options;
    }
    if (options.command === null) {
        throw new UsageError('Falta el comando.');
    }
    if (!COMMANDS.has(options.command)) {
        throw new UsageError(`Comando desconocido: ${options.command}`);
    }
    const expected = options.command === 'set' ? 2 : 0;
    if (options.positional.length !== expected) {
        throw new UsageError(
            options.command === 'set'
                ? 'Uso: set <X.Y.Z> <versionCode>   (ejemplo: npm run version:set -- 2.0.0 10)'
                : `El comando ${options.command} no recibe argumentos: ${options.positional.join(' ')}`
        );
    }
    return options;
}

/** current / check / dry-run: solo leen; no crean bloqueo ni archivos. */
function runReadOnly(options, root, io) {
    const { fsImpl, stdout, stderr } = io;
    const readOptions = { fsImpl, requireLockfile: options.requireLockfile };
    const notice = lockNotice(root, fsImpl);
    if (notice) {
        stderr(notice);
    }
    const project = loadProject(root, readOptions);

    if (options.command === 'current' || options.command === 'check') {
        const status = formatStatus(project);
        if (options.command === 'check') {
            (status.ok ? stdout : stderr)(status.text);
            return status.ok ? 0 : 1;
        }
        stdout(status.text);
        return 0;
    }

    const { target, changes, writes } = prepare(options, project);
    const summary = `${project.version} (${project.versionCode}) -> ${target.version} (${target.versionCode})`;
    if (writes.length === 0) {
        stdout(`Sin cambios: la versión ya es ${target.version} (${target.versionCode}) y los archivos están sincronizados.`);
        return 0;
    }
    const notices = formatNormalizationNotices(writes);
    stdout(
        `[dry-run] ${summary}\nSe modificarían:\n${formatChanges(changes)}\n` +
            (notices.length > 0 ? `${notices.join('\n')}\n` : '') +
            'No se escribió ningún archivo.'
    );
    return 0;
}

/** Calcula y valida el destino y el plan, sin escribir. */
function prepare(options, project) {
    const target = computeTarget(options.command, project, options.positional);
    assertValidTarget(target);
    const { changes, writes } = planChanges(project, target);
    if (options.command === 'sync' && writes.some(write => write.name === APP_FILE)) {
        // No debería ocurrir: sync usa los valores de app.json como destino.
        throw new VersionError('sync intentó modificar app.json; operación cancelada.');
    }
    return { target, changes, writes };
}

/**
 * Comandos que escriben. Todo ocurre con el bloqueo adquirido: lectura,
 * cálculo, escritura, verificación y, si hace falta, restauración.
 */
function runWrite(options, root, io) {
    const { fsImpl, stdout, stderr } = io;
    const readOptions = { fsImpl, requireLockfile: options.requireLockfile };
    const lock = acquireOperationLock(root, options.command, fsImpl);
    try {
        const project = loadProject(root, readOptions);
        const { target, changes, writes } = prepare(options, project);
        const summary = `${project.version} (${project.versionCode}) -> ${target.version} (${target.versionCode})`;

        if (writes.length === 0) {
            stdout(`Sin cambios: la versión ya es ${target.version} (${target.versionCode}) y los archivos están sincronizados.`);
            return 0;
        }
        for (const notice of formatNormalizationNotices(writes)) {
            stderr(notice);
        }

        const { items } = replaceFiles(writes, fsImpl);

        // Verificación con los respaldos todavía en disco.
        const problems = verifyWrites(root, writes, target, readOptions);
        if (problems.length > 0) {
            const notRestored = restoreOriginals(items, fsImpl);
            const detail = problems.map(problem => `  - ${problem}`).join('\n');
            if (notRestored.length > 0) {
                throw new VersionError(
                    `ESCRITURA FALLIDA: la verificación posterior falló:\n${detail}\n` +
                        restoreFailureMessage(notRestored)
                );
            }
            const remaining = removeBackups(items, fsImpl);
            throw new VersionError(
                `ESCRITURA FALLIDA: la verificación posterior falló:\n${detail}\n` +
                    'Se restauraron los archivos originales.' +
                    (remaining.length > 0
                        ? `\nBorra a mano estos respaldos (ya no se necesitan):\n${remaining.map(r => `  - ${r}`).join('\n')}`
                        : '')
            );
        }

        // Solo después de verificar se borran los respaldos.
        const remaining = removeBackups(items, fsImpl);
        stdout(
            `Versión actualizada: ${summary}\n${formatChanges(changes)}\n` +
                'No se hizo commit, tag ni push. Revisa los cambios con "git diff".'
        );
        if (remaining.length > 0) {
            stderr(
                'Aviso de limpieza: la escritura y la verificación fueron CORRECTAS, pero no se ' +
                    'pudieron borrar estos respaldos. Bórralos a mano; mientras existan, los ' +
                    `próximos comandos se negarán a continuar:\n${remaining.map(r => `  - ${r}`).join('\n')}`
            );
        }
        return 0;
    } finally {
        if (!releaseOperationLock(lock, fsImpl)) {
            stderr(`Aviso de limpieza: no se pudo borrar el bloqueo ${lock.path}; bórralo a mano.`);
        }
    }
}

/**
 * Ejecuta la herramienta y devuelve el código de salida. No llama a
 * process.exit, para poder probarla sin lanzar procesos.
 */
function run(argv, { root: defaultRoot, fsImpl = fs, stdout = console.log, stderr = console.error, env = process.env } = {}) {
    let options;
    try {
        options = parseArgs(argv, env);
    } catch (error) {
        if (error instanceof UsageError) {
            stderr(`Error: ${error.message}\n\n${HELP}`);
            return EXIT_USAGE;
        }
        throw error;
    }
    if (options.help) {
        stdout(HELP);
        return 0;
    }

    const root = path.resolve(options.root ?? defaultRoot ?? path.resolve(__dirname, '..'));
    const io = { fsImpl, stdout, stderr };

    try {
        const writes = WRITE_COMMANDS.has(options.command) && !options.dryRun;
        return writes ? runWrite(options, root, io) : runReadOnly(options, root, io);
    } catch (error) {
        if (error instanceof VersionError) {
            stderr(`Error: ${error.message}`);
            return 1;
        }
        throw error;
    }
}

if (require.main === module) {
    try {
        process.exitCode = run(process.argv.slice(2));
    } catch (error) {
        console.error('Error inesperado:', error.message);
        process.exitCode = 1;
    }
}

module.exports = {
    BACKUP_SUFFIX,
    EXIT_USAGE,
    MAX_VERSION_CODE,
    OPERATION_LOCK,
    TEMP_MARKER,
    UsageError,
    VersionError,
    acquireOperationLock,
    backupPathFor,
    bumpVersion,
    compareVersions,
    computeTarget,
    detectFormat,
    getSyncStatus,
    isValidVersion,
    isValidVersionCode,
    loadProject,
    nextVersionCode,
    parseArgs,
    parseVersion,
    planChanges,
    readProjectFiles,
    releaseOperationLock,
    replaceFiles,
    run,
    serializeJson,
    validateSource,
    verifyWrites
};
