/*
 * Administrador ADB (V2)
 *
 * Responsabilidad: elegir de forma segura el dispositivo Android físico sobre
 * el que se ejecutan los comandos `adb` del proyecto y reenviarle esos comandos.
 * Capa: herramienta de desarrollo (Node.js, solo módulos nativos). No forma
 * parte de la app y no conoce identificadores de aplicaciones: los recibe por
 * argumentos desde los scripts de `package.json`.
 * Se comunica con: el ejecutable `adb` del PATH y el archivo local
 * `.adb-device.json` (excluido de Git y de EAS).
 *
 * Uso:
 *   node scripts/adb-device.cjs                   Muestra el dispositivo que se usaría
 *   node scripts/adb-device.cjs --select          Elige y guarda un dispositivo
 *   node scripts/adb-device.cjs --current         Muestra la selección guardada
 *   node scripts/adb-device.cjs --reset           Borra la selección guardada
 *   node scripts/adb-device.cjs --diagnose        Diagnóstico de dispositivos y selección
 *   node scripts/adb-device.cjs --app-info <pkg>  Información de una app instalada
 *   node scripts/adb-device.cjs <args de adb>     Ejecuta `adb -s <serial> <args>`
 *
 * Tiempos límite:
 *   - install / install-multiple / install-multi-package: 600 s.
 *   - `logcat` continuo (sin -d, -c, -t, etc.): sin límite, hasta Ctrl+C.
 *   - Cualquier otro comando (incluido `logcat -d`): 30 s.
 *
 * Privacidad: `logcat` (buffers main/system/crash/...) incluye registros de
 * TODAS las apps y servicios del dispositivo, no solo de la app del proyecto.
 * No compartas esas salidas sin revisarlas.
 *
 * Ver scripts/adb-device.md para la guía completa.
 */

const { execFileSync, spawn, spawnSync } = require('node:child_process');
const readline = require('node:readline/promises');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG_FILE = path.resolve(__dirname, '../.adb-device.json');
const CONFIG_NAME = path.basename(CONFIG_FILE);

const ADB = 'adb';

const INSTALL_TIMEOUT_MS = 600000;
const DEFAULT_TIMEOUT_MS = 30000;
const DEVICES_TIMEOUT_MS = 10000;
// Tiempo que se espera a que `adb logcat` termine solo tras Ctrl+C antes de
// forzar su cierre.
const STREAM_GRACE_MS = 2000;
// Código de salida convencional para "interrumpido por el usuario" (128 + SIGINT).
const EXIT_INTERRUPTED = 130;

const CONNECTION_PRIORITY = {
    USB: 1,
    'Wi-Fi': 2,
    Emulator: 3
};

const INSTALL_COMMANDS = new Set([
    'install',
    'install-multiple',
    'install-multi-package'
]);

// Estados que reporta `adb devices`. "no permissions" lleva un espacio, por eso
// se enumeran en lugar de tomar la segunda palabra.
const KNOWN_STATES = [
    'device',
    'offline',
    'unauthorized',
    'authorizing',
    'connecting',
    'no permissions',
    'recovery',
    'rescue',
    'sideload',
    'bootloader',
    'host',
    'detached'
];

const STATE_ADVICE = {
    unauthorized: [
        'Desbloquea el teléfono y acepta el diálogo "¿Permitir la depuración USB?".',
        'Marca "Permitir siempre desde esta computadora" para no repetirlo.',
        'Si el diálogo no aparece: Opciones de desarrollador > Revocar autorizaciones',
        'de depuración USB, desconecta el cable y vuelve a conectarlo.'
    ],
    offline: [
        'El dispositivo está conectado pero ADB no puede comunicarse con él.',
        'USB: desconecta y reconecta el cable (usa un cable de datos y otro puerto).',
        'Wi-Fi: verifica que PC y teléfono estén en la misma red y vuelve a',
        'vincular con "adb pair" / "adb connect".',
        'También puedes probar "adb reconnect offline" (no reinicia el servidor ADB).'
    ],
    authorizing: [
        'ADB está negociando la autorización. Espera unos segundos y vuelve a intentar.'
    ],
    connecting: [
        'ADB está estableciendo la conexión. Espera unos segundos y vuelve a intentar.'
    ],
    'no permissions': [
        'El sistema operativo no permite acceder al dispositivo USB.',
        'En Windows revisa el controlador USB del fabricante; en Linux, las reglas udev.'
    ]
};

const GENERIC_ADVICE = [
    'El dispositivo no está en modo "device" (estado: {state}).',
    'Reinícialo en modo normal o reconéctalo.'
];

const NO_DEVICES_ADVICE = [
    'Conecta el teléfono por USB con un cable de datos.',
    'Activa Opciones de desarrollador > Depuración USB.',
    'Si usas Wi-Fi: Depuración inalámbrica y "adb pair" / "adb connect".',
    'Comprueba con: adb devices -l'
];

// Errores ---------------------------------------------------------------------

class ConfigError extends Error {}

// Configuración local -----------------------------------------------------------

/**
 * Valida el contenido (texto) de `.adb-device.json`. Es una función pura:
 * devuelve la configuración o lanza ConfigError con un mensaje comprensible.
 */
function parseSelection(text) {
    const recovery =
        `\nNo se seleccionó ningún otro dispositivo.` +
        `\nPara recuperarte ejecuta:` +
        `\n  npm run android:reset` +
        `\n  npm run android:select`;

    let config;

    try {
        config = JSON.parse(text);
    } catch (error) {
        throw new ConfigError(
            `El archivo ${CONFIG_NAME} está dañado (JSON inválido: ` +
            `${error.message}).${recovery}`
        );
    }

    const problems = [];

    if (
        config === null ||
        typeof config !== 'object' ||
        Array.isArray(config)
    ) {
        problems.push('debe ser un objeto JSON');
    } else {
        if (
            typeof config.physicalSerial !== 'string' ||
            !config.physicalSerial.trim()
        ) {
            problems.push('"physicalSerial" debe ser un texto no vacío');
        }

        if (
            config.model !== undefined &&
            typeof config.model !== 'string'
        ) {
            problems.push('"model" debe ser un texto');
        }

        if (
            config.selectedAt !== undefined &&
            typeof config.selectedAt !== 'string'
        ) {
            problems.push('"selectedAt" debe ser un texto');
        }
    }

    if (problems.length > 0) {
        throw new ConfigError(
            `El archivo ${CONFIG_NAME} tiene una estructura incorrecta: ` +
            `${problems.join('; ')}.${recovery}`
        );
    }

    return {
        ...config,
        model: config.model || 'Unknown'
    };
}

function readSelection() {
    let text;

    try {
        text = fs.readFileSync(CONFIG_FILE, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') {
            return null;
        }

        throw new ConfigError(
            `No se pudo leer ${CONFIG_NAME} (${error.code || error.message}).` +
            `\nPara recuperarte ejecuta: npm run android:reset`
        );
    }

    return parseSelection(text);
}

function saveSelection(group) {
    const config = {
        physicalSerial: group.physicalSerial,
        model: group.model,
        selectedAt: new Date().toISOString()
    };

    fs.writeFileSync(
        CONFIG_FILE,
        JSON.stringify(config, null, 2) + '\n',
        'utf8'
    );
}

function resetSelection() {
    if (fs.existsSync(CONFIG_FILE)) {
        fs.unlinkSync(CONFIG_FILE);
    }

    console.log('Seleccion de dispositivo eliminada.');
}

// Descubrimiento de dispositivos ------------------------------------------------

function getConnectionType(serial) {
    if (serial.startsWith('emulator-')) {
        return 'Emulator';
    }

    if (
        serial.includes(':') ||
        serial.includes('_adb-tls-connect')
    ) {
        return 'Wi-Fi';
    }

    return 'USB';
}

const DEVICE_LINE = new RegExp(
    `^(.+?)\\s+(${KNOWN_STATES.map(s => s.replace(' ', '\\s')).join('|')})` +
    '(?:\\s+(.*))?$'
);

/**
 * Convierte la salida de `adb devices -l` en una lista de entradas con su
 * estado. Función pura (se prueba sin teléfono).
 */
function parseDevices(output) {
    return output
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line =>
            line &&
            !line.startsWith('List of devices') &&
            !line.startsWith('*')
        )
        .map(line => {
            let match = line.match(DEVICE_LINE);

            if (!match) {
                // Estado desconocido: se conserva para el diagnóstico.
                match = line.match(/^(\S+)\s+(\S+)(?:\s+(.*))?$/);
            }

            if (!match) {
                return null;
            }

            const serial = match[1].trim();
            const state = match[2].replace(/\s+/, ' ');
            const details = match[3] || '';

            return {
                serial,
                state,
                model: details.match(/model:(\S+)/)?.[1] || 'Unknown',
                connection: getConnectionType(serial)
            };
        })
        .filter(Boolean);
}

function listDeviceEntries() {
    const output = execFileSync(ADB, ['devices', '-l'], {
        encoding: 'utf8',
        timeout: DEVICES_TIMEOUT_MS,
        stdio: ['ignore', 'pipe', 'pipe']
    });

    return parseDevices(output);
}

function isAvailable(entry) {
    return entry.state === 'device';
}

function queryDeviceSerial(adbSerial) {
    try {
        const serial = execFileSync(
            ADB,
            ['-s', adbSerial, 'shell', 'getprop', 'ro.serialno'],
            {
                encoding: 'utf8',
                timeout: 3000,
                stdio: ['ignore', 'pipe', 'pipe']
            }
        ).trim();

        if (serial && serial.toLowerCase() !== 'unknown') {
            return serial;
        }
    } catch {
        // Se usa el identificador ADB como respaldo.
    }

    return null;
}

/**
 * Serial físico deducible solo a partir del identificador ADB (sin consultar
 * el dispositivo). Devuelve null si hace falta preguntarle al dispositivo.
 */
function staticPhysicalSerial(entry) {
    if (
        entry.connection === 'USB' ||
        entry.connection === 'Emulator'
    ) {
        return entry.serial;
    }

    const mdnsMatch = entry.serial.match(
        /^adb-(.+?)-[a-zA-Z0-9]+(?: \(\d+\))?\._adb-tls-connect\._tcp\.?$/
    );

    return mdnsMatch ? mdnsMatch[1] : null;
}

function getPhysicalSerial(entry, querySerial = queryDeviceSerial) {
    const known = staticPhysicalSerial(entry);

    if (known) {
        return known;
    }

    // Solo se consulta a dispositivos disponibles: uno offline/unauthorized no
    // responde a `adb shell`.
    if (isAvailable(entry)) {
        return querySerial(entry.serial) || entry.serial;
    }

    return entry.serial;
}

/**
 * Agrupa las conexiones disponibles (estado "device") por dispositivo físico
 * y ordena cada grupo con prioridad USB > Wi-Fi > Emulador.
 */
function groupDevices(entries, querySerial = queryDeviceSerial) {
    const groups = new Map();

    for (const entry of entries.filter(isAvailable)) {
        const physicalSerial = getPhysicalSerial(entry, querySerial);

        if (!groups.has(physicalSerial)) {
            groups.set(physicalSerial, {
                physicalSerial,
                model: entry.model,
                connections: []
            });
        }

        const group = groups.get(physicalSerial);

        group.connections.push(entry);

        if (group.model === 'Unknown' && entry.model !== 'Unknown') {
            group.model = entry.model;
        }
    }

    return [...groups.values()]
        .map(group => {
            const connections = [...group.connections].sort(
                (a, b) =>
                    CONNECTION_PRIORITY[a.connection] -
                    CONNECTION_PRIORITY[b.connection]
            );

            return {
                ...group,
                connections,
                preferred: connections[0]
            };
        })
        .sort(
            (a, b) =>
                CONNECTION_PRIORITY[a.preferred.connection] -
                CONNECTION_PRIORITY[b.preferred.connection]
        );
}

/** Entradas no disponibles que parecen corresponder al serial físico dado. */
function findUnavailableFor(entries, physicalSerial) {
    return entries.filter(
        entry =>
            !isAvailable(entry) &&
            staticPhysicalSerial(entry) === physicalSerial
    );
}

function adviceFor(state) {
    return (
        STATE_ADVICE[state] ||
        GENERIC_ADVICE.map(line => line.replace('{state}', state))
    );
}

function formatUnavailable(entries) {
    return entries
        .map(entry => {
            const advice = adviceFor(entry.state)
                .map(line => `    - ${line}`)
                .join('\n');

            return (
                `  ${entry.serial} (${entry.connection}): ${entry.state}\n` +
                advice
            );
        })
        .join('\n');
}

function warnUnavailable(entries) {
    const unavailable = entries.filter(entry => !isAvailable(entry));

    if (unavailable.length === 0) {
        return;
    }

    console.warn(
        '\nAviso: hay conexiones ADB que no se pueden usar:\n' +
        formatUnavailable(unavailable) +
        '\n  Detalles: npm run android:diagnose'
    );
}

// Selección de dispositivo ------------------------------------------------------

async function selectDevice(groups, entries = []) {
    if (groups.length === 0) {
        const unavailable = entries.filter(entry => !isAvailable(entry));

        const detail = unavailable.length > 0
            ? '\nConexiones detectadas que no se pueden usar:\n' +
              formatUnavailable(unavailable)
            : '\n' + NO_DEVICES_ADVICE.map(line => `  - ${line}`).join('\n');

        throw new Error(
            'No hay dispositivos ADB disponibles.' + detail
        );
    }

    if (groups.length === 1) {
        return groups[0];
    }

    console.log('\nDispositivos disponibles:\n');

    groups.forEach((group, index) => {
        console.log(
            `${index + 1}. ${group.model} ` +
            `- ${group.preferred.connection}`
        );

        console.log(
            `   Serial fisico: ${group.physicalSerial}`
        );

        console.log(
            `   Conexiones detectadas: ${group.connections.length}`
        );

        console.log(
            `   ADB: ${group.preferred.serial}\n`
        );
    });

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    try {
        const answer = await rl.question(
            `Selecciona un dispositivo [1-${groups.length}]: `
        );

        const index = Number(answer) - 1;

        if (
            !answer.trim() ||
            !Number.isInteger(index) ||
            index < 0 ||
            index >= groups.length
        ) {
            throw new Error('Seleccion invalida.');
        }

        return groups[index];

    } finally {
        rl.close();
    }
}

function printDevice(group) {
    console.log(`\nDispositivo: ${group.preferred.serial}`);
    console.log(`Modelo: ${group.model}`);
    console.log(`Serial fisico: ${group.physicalSerial}`);
    console.log(`Conexion: ${group.preferred.connection}`);
}

/**
 * Resuelve el grupo sobre el que se debe operar. Nunca cambia a otro
 * dispositivo si el guardado no está disponible.
 */
async function resolveTarget(groups, entries) {
    const saved = readSelection();

    if (!saved) {
        const group = await selectDevice(groups, entries);

        saveSelection(group);
        console.log('Seleccion guardada automaticamente.');

        return group;
    }

    const group = groups.find(
        item => item.physicalSerial === saved.physicalSerial
    );

    if (group) {
        return group;
    }

    const unavailable = findUnavailableFor(entries, saved.physicalSerial);

    const detail = unavailable.length > 0
        ? '\nEstá conectado pero no se puede usar:\n' +
          formatUnavailable(unavailable)
        : '';

    throw new Error(
        `El dispositivo seleccionado (${saved.model}) ` +
        'no esta disponible. Reconectalo o ejecuta ' +
        'npm run android:select.' +
        detail
    );
}

// Política de ejecución (tiempos límite) ----------------------------------------

// Opciones de logcat que hacen que termine solo (consulta puntual).
const LOGCAT_ONE_SHOT_FLAGS = new Set([
    '-d',
    '-c',
    '--clear',
    '-g',
    '--buffer-size',
    '-G',
    '-S',
    '--statistics',
    '-t',
    '-L',
    '--last',
    '-p',
    '--prune',
    '-P',
    '-h',
    '--help'
]);

function isLogcatOneShot(logcatArgs) {
    return logcatArgs.some(arg =>
        LOGCAT_ONE_SHOT_FLAGS.has(arg) ||
        /^-t\d/.test(arg) ||
        /^-G\S/.test(arg) ||
        /^-P\S/.test(arg) ||
        arg.startsWith('--buffer-size=') ||
        arg.startsWith('--prune=')
    );
}

/** Argumentos de logcat si el comando es `logcat ...` o `shell|exec-out logcat ...`. */
function getLogcatArgs(args) {
    if (args[0] === 'logcat') {
        return args.slice(1);
    }

    if (
        (args[0] === 'shell' || args[0] === 'exec-out') &&
        args[1] === 'logcat'
    ) {
        return args.slice(2);
    }

    return null;
}

/**
 * Decide cómo ejecutar un comando adb:
 *   { mode: 'stream' }                  sin límite, hasta Ctrl+C
 *   { mode: 'sync', timeoutMs: n }      con tiempo límite
 */
function getExecutionPolicy(args) {
    if (INSTALL_COMMANDS.has(args[0])) {
        return { mode: 'sync', timeoutMs: INSTALL_TIMEOUT_MS };
    }

    const logcatArgs = getLogcatArgs(args);

    if (logcatArgs && !isLogcatOneShot(logcatArgs)) {
        return { mode: 'stream' };
    }

    return { mode: 'sync', timeoutMs: DEFAULT_TIMEOUT_MS };
}

// Ejecución ---------------------------------------------------------------------

/** Ejecuta un comando con tiempo límite y devuelve su código de salida. */
function runWithTimeout(command, args, timeoutMs, options = {}) {
    const result = spawnSync(command, args, {
        stdio: 'inherit',
        ...options,
        timeout: timeoutMs
    });

    if (result.error) {
        if (result.error.code === 'ETIMEDOUT') {
            throw new Error(
                'ADB excedio el tiempo limite de ejecucion ' +
                `(${Math.round(timeoutMs / 1000)} s).`
            );
        }

        throw result.error;
    }

    return result.status ?? 1;
}

/**
 * Ejecuta un comando continuo (p. ej. `adb logcat`) sin tiempo límite.
 *
 * Ctrl+C llega a todos los procesos de la consola (también a adb). Este
 * proceso no termina antes que el hijo: espera a que adb salga solo y, si no
 * lo hace en `graceMs`, lo cierra con child.kill() (TerminateProcess en
 * Windows). Solo se cierra el PID del cliente adb, nunca su árbol (/T), para
 * no tocar el servidor ADB global.
 *
 * `signals` permite inyectar un EventEmitter en las pruebas.
 */
function runStreaming(command, args, options = {}) {
    const {
        graceMs = STREAM_GRACE_MS,
        signals = process,
        spawnOptions = {},
        onInterrupt = () =>
            console.error('\nDeteniendo el monitoreo...')
    } = options;

    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            stdio: 'inherit',
            ...spawnOptions
        });

        let interrupted = false;
        let graceTimer = null;
        let settled = false;

        const killChild = () => {
            if (child.exitCode === null && child.signalCode === null) {
                child.kill();
            }
        };

        const onSoftSignal = () => {
            if (interrupted) {
                // Segundo Ctrl+C: cierre inmediato.
                killChild();
                return;
            }

            interrupted = true;
            onInterrupt();
            graceTimer = setTimeout(killChild, graceMs);
        };

        const onHardSignal = () => {
            interrupted = true;
            killChild();
        };

        const onProcessExit = () => killChild();

        const softSignals = ['SIGINT'];
        const hardSignals = ['SIGTERM', 'SIGHUP', 'SIGBREAK'];

        softSignals.forEach(sig => signals.on(sig, onSoftSignal));
        hardSignals.forEach(sig => signals.on(sig, onHardSignal));
        process.on('exit', onProcessExit);

        const cleanup = () => {
            clearTimeout(graceTimer);
            softSignals.forEach(sig => signals.off(sig, onSoftSignal));
            hardSignals.forEach(sig => signals.off(sig, onHardSignal));
            process.off('exit', onProcessExit);
        };

        child.once('error', error => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        });

        child.once('exit', code => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(interrupted ? EXIT_INTERRUPTED : (code ?? 1));
        });
    });
}

async function runAdb(serial, args) {
    const policy = getExecutionPolicy(args);
    const adbArgs = ['-s', serial, ...args];

    if (getLogcatArgs(args)) {
        console.warn(
            'Aviso: logcat incluye registros de todas las apps del ' +
            'dispositivo, no solo de este proyecto.'
        );
    }

    if (policy.mode === 'stream') {
        console.log('Monitoreo continuo. Presiona Ctrl+C para detenerlo.\n');

        const code = await runStreaming(ADB, adbArgs);

        if (code === EXIT_INTERRUPTED) {
            console.error('Monitoreo detenido por el usuario.');
        }

        return code;
    }

    return runWithTimeout(ADB, adbArgs, policy.timeoutMs);
}

// Información de aplicaciones -----------------------------------------------------

const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

function isValidPackageName(name) {
    return typeof name === 'string' && PACKAGE_NAME.test(name);
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extrae los datos principales de `dumpsys package <pkg>`. Función pura;
 * devuelve null si el paquete no aparece (no instalado).
 */
function parseDumpsysPackage(output, packageName) {
    const lines = output.split(/\r?\n/);
    const header = new RegExp(
        `^(\\s*)Package \\[${escapeRegExp(packageName)}\\]`
    );

    const start = lines.findIndex(line => header.test(line));

    if (start === -1) {
        return null;
    }

    const indent = lines[start].match(header)[1].length;
    const block = [];

    for (let i = start + 1; i < lines.length; i++) {
        const line = lines[i];

        if (!line.trim()) {
            continue;
        }

        const lineIndent = line.match(/^\s*/)[0].length;

        if (lineIndent <= indent) {
            break;
        }

        block.push(line);
    }

    const text = block.join('\n');
    const pick = regex => text.match(regex)?.[1]?.trim() || null;
    const flags = pick(/^\s*flags=\[([^\]]*)\]/m) || '';

    return {
        packageName,
        versionName: pick(/versionName=(.+)$/m),
        versionCode: pick(/versionCode=(\d+)/),
        minSdk: pick(/minSdk=(\d+)/),
        targetSdk: pick(/targetSdk=(\d+)/),
        firstInstallTime: pick(/firstInstallTime=(.+)$/m),
        lastUpdateTime: pick(/lastUpdateTime=(.+)$/m),
        installer: pick(/installerPackageName=(\S+)/),
        primaryCpuAbi: pick(/primaryCpuAbi=(\S+)/),
        debuggable: /\bDEBUGGABLE\b/.test(flags)
    };
}

function adbCapture(serial, args, timeoutMs = DEFAULT_TIMEOUT_MS) {
    return execFileSync(ADB, ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe']
    });
}

function printAppInfo(serial, packageName) {
    const output = adbCapture(serial, [
        'shell',
        'dumpsys',
        'package',
        packageName
    ]);

    const info = parseDumpsysPackage(output, packageName);

    console.log(`\nAplicacion: ${packageName}`);

    if (!info) {
        console.log('Estado: No instalada en este dispositivo');
        return 1;
    }

    let pid = null;

    try {
        pid = adbCapture(serial, ['shell', 'pidof', packageName]).trim() || null;
    } catch {
        // pidof devuelve código 1 cuando la app no está en ejecución.
    }

    const show = (label, value) =>
        console.log(`${label}: ${value ?? 'No disponible'}`);

    console.log('Estado: Instalada');
    show('Version', info.versionName);
    show('Version code', info.versionCode);
    show('Depurable', info.debuggable ? 'Si (build de desarrollo)' : 'No');
    show('SDK minimo / objetivo', `${info.minSdk ?? '?'} / ${info.targetSdk ?? '?'}`);
    show('ABI', info.primaryCpuAbi);
    show('Primera instalacion', info.firstInstallTime);
    show('Ultima actualizacion', info.lastUpdateTime);
    show(
        'Instalada por',
        !info.installer || info.installer === 'null'
            ? 'Sin instalador registrado (adb install)'
            : info.installer
    );
    show('Proceso', pid ? `En ejecucion (PID ${pid})` : 'Detenido');

    return 0;
}

// Diagnóstico ---------------------------------------------------------------------

function printDiagnosis(entries, groups) {
    try {
        const version = execFileSync(ADB, ['version'], {
            encoding: 'utf8',
            timeout: DEVICES_TIMEOUT_MS,
            stdio: ['ignore', 'pipe', 'pipe']
        })
            .split(/\r?\n/)
            .slice(0, 2)
            .join(' | ');

        console.log(`ADB: ${version}`);
    } catch {
        console.log('ADB: no se pudo obtener la versión');
    }

    console.log(`\nConexiones detectadas: ${entries.length}`);

    if (entries.length === 0) {
        NO_DEVICES_ADVICE.forEach(line => console.log(`  - ${line}`));
    }

    for (const entry of entries) {
        const status = isAvailable(entry) ? 'OK' : 'NO DISPONIBLE';

        console.log(
            `\n  [${status}] ${entry.serial}` +
            `\n    Estado: ${entry.state}` +
            `\n    Conexion: ${entry.connection}` +
            `\n    Modelo: ${entry.model}`
        );

        if (!isAvailable(entry)) {
            adviceFor(entry.state).forEach(line =>
                console.log(`    - ${line}`)
            );
        }
    }

    console.log(`\nDispositivos fisicos disponibles: ${groups.length}`);

    for (const group of groups) {
        const connections = group.connections
            .map(c => `${c.connection} (${c.serial})`)
            .join(', ');

        console.log(
            `  ${group.model} - serial fisico ${group.physicalSerial}` +
            `\n    Conexiones: ${connections}` +
            `\n    Preferida: ${group.preferred.connection}`
        );
    }

    console.log('\nSeleccion guardada:');

    let saved;

    try {
        saved = readSelection();
    } catch (error) {
        console.log(`  ERROR: ${error.message.replace(/\n/g, '\n  ')}`);
        return 1;
    }

    if (!saved) {
        console.log('  Ninguna. Se pedirá (o se elegirá) al ejecutar un comando.');
        console.log('  Para elegir ahora: npm run android:select');
        return 0;
    }

    console.log(`  Modelo: ${saved.model}`);
    console.log(`  Serial fisico: ${saved.physicalSerial}`);

    const group = groups.find(
        item => item.physicalSerial === saved.physicalSerial
    );

    if (group) {
        console.log(
            `  Estado: Disponible via ${group.preferred.connection} ` +
            `(${group.preferred.serial})`
        );
        return 0;
    }

    const unavailable = findUnavailableFor(entries, saved.physicalSerial);

    if (unavailable.length > 0) {
        console.log(
            '  Estado: Conectado pero no utilizable ' +
            `(${unavailable.map(e => e.state).join(', ')})`
        );
    } else {
        console.log('  Estado: Desconectado o no identificado');
    }

    console.log(
        '  Los comandos NO se ejecutarán en otro dispositivo.' +
        '\n  Reconéctalo o elige otro con: npm run android:select'
    );

    return 0;
}

// Ejecución principal -----------------------------------------------------------

function printCurrent(saved, entries, groups) {
    if (!saved) {
        console.log('No hay un dispositivo seleccionado.');
        return;
    }

    console.log(`Modelo guardado: ${saved.model}`);
    console.log(`Serial fisico: ${saved.physicalSerial}`);

    const group = groups.find(
        item => item.physicalSerial === saved.physicalSerial
    );

    if (group) {
        printDevice(group);
        console.log('Estado: Disponible');
        return;
    }

    const unavailable = findUnavailableFor(entries, saved.physicalSerial);

    if (unavailable.length > 0) {
        console.log(
            'Estado: Conectado pero no utilizable\n' +
            formatUnavailable(unavailable)
        );
    } else {
        console.log('Estado: Desconectado o no identificado');
    }
}

async function main(args = process.argv.slice(2)) {
    if (args[0] === '--reset') {
        resetSelection();
        return 0;
    }

    const entries = listDeviceEntries();
    const groups = groupDevices(entries);

    if (args[0] === '--diagnose') {
        return printDiagnosis(entries, groups);
    }

    if (args[0] === '--select') {
        const group = await selectDevice(groups, entries);

        saveSelection(group);
        printDevice(group);

        console.log('\nSeleccion guardada correctamente.');
        return 0;
    }

    if (args[0] === '--current') {
        printCurrent(readSelection(), entries, groups);
        return 0;
    }

    if (args[0] === '--app-info' && !isValidPackageName(args[1])) {
        throw new Error(
            'Uso: --app-info <paquete>, p. ej. --app-info com.empresa.app'
        );
    }

    warnUnavailable(entries);

    const group = await resolveTarget(groups, entries);

    printDevice(group);

    if (args.length === 0) {
        return 0;
    }

    const selected = group.preferred;

    if (args[0] === '--app-info') {
        return printAppInfo(selected.serial, args[1]);
    }

    console.log(
        `Ejecutando: adb -s ${selected.serial} ${args.join(' ')}`
    );

    return runAdb(selected.serial, args);
}

if (require.main === module) {
    main()
        .then(code => {
            process.exitCode = code ?? 0;
        })
        .catch(error => {
            console.error('Error:', error.message);
            process.exitCode = 1;
        });
}

module.exports = {
    ConfigError,
    DEFAULT_TIMEOUT_MS,
    EXIT_INTERRUPTED,
    INSTALL_TIMEOUT_MS,
    findUnavailableFor,
    getConnectionType,
    getExecutionPolicy,
    getPhysicalSerial,
    groupDevices,
    isAvailable,
    isValidPackageName,
    parseDevices,
    parseDumpsysPackage,
    parseSelection,
    runStreaming,
    runWithTimeout
};
