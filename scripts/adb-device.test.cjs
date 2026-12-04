/*
 * Pruebas del administrador ADB (scripts/adb-device.cjs).
 *
 * Responsabilidad: validar el análisis de `adb devices`, la agrupación de
 * conexiones, la lectura de la configuración, la política de tiempos límite y
 * la interrupción de procesos continuos, SIN teléfono conectado y sin llamar a
 * adb. Capa: herramienta de desarrollo. Usa solo `node:test`.
 * Ejecutar: npm run test:adb
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const adb = require('./adb-device.cjs');

const NODE = process.execPath;

// Análisis de dispositivos --------------------------------------------------------

const DEVICES_OUTPUT = [
    '* daemon not running; starting now at tcp:5037',
    '* daemon started successfully',
    'List of devices attached',
    'USB123ABC              device usb:1-1 product:a52q model:SM_A525M device:a52q transport_id:1',
    '192.168.1.50:5555      device product:a52q model:SM_A525M device:a52q transport_id:2',
    'adb-USB123ABC-xYz12 (2)._adb-tls-connect._tcp device product:a52q model:SM_A525M device:a52q transport_id:3',
    'UNAUTH999              unauthorized usb:1-2 transport_id:4',
    '10.0.0.7:5555          offline transport_id:5',
    'NOPERM1                no permissions (missing udev rules); see [http://developer.android.com/tools/device.html] usb:1-3',
    'REC1                   recovery usb:1-4 transport_id:6',
    ''
].join('\r\n');

test('parseDevices reconoce estados device, offline, unauthorized y otros', () => {
    const entries = adb.parseDevices(DEVICES_OUTPUT);
    const bySerial = Object.fromEntries(entries.map(e => [e.serial, e]));

    assert.equal(entries.length, 7);
    assert.equal(bySerial.USB123ABC.state, 'device');
    assert.equal(bySerial.USB123ABC.connection, 'USB');
    assert.equal(bySerial.USB123ABC.model, 'SM_A525M');
    assert.equal(bySerial['192.168.1.50:5555'].connection, 'Wi-Fi');
    assert.equal(
        bySerial['adb-USB123ABC-xYz12 (2)._adb-tls-connect._tcp'].state,
        'device'
    );
    assert.equal(bySerial.UNAUTH999.state, 'unauthorized');
    assert.equal(bySerial.UNAUTH999.model, 'Unknown');
    assert.equal(bySerial['10.0.0.7:5555'].state, 'offline');
    assert.equal(bySerial.NOPERM1.state, 'no permissions');
    assert.equal(bySerial.REC1.state, 'recovery');
});

test('parseDevices con salida vacía no devuelve dispositivos', () => {
    assert.deepEqual(adb.parseDevices('List of devices attached\r\n\r\n'), []);
});

test('groupDevices agrupa USB y Wi-Fi del mismo teléfono y prioriza USB', () => {
    const entries = adb.parseDevices(DEVICES_OUTPUT);
    // Simula `getprop ro.serialno` para la conexión ip:puerto.
    const querySerial = serial =>
        serial === '192.168.1.50:5555' ? 'USB123ABC' : null;

    const groups = adb.groupDevices(entries, querySerial);

    assert.equal(groups.length, 1, 'solo participan conexiones "device"');
    assert.equal(groups[0].physicalSerial, 'USB123ABC');
    assert.equal(groups[0].connections.length, 3);
    assert.equal(groups[0].preferred.connection, 'USB');
    assert.equal(groups[0].preferred.serial, 'USB123ABC');
});

test('groupDevices usa Wi-Fi cuando no hay USB y no consulta dispositivos no disponibles', () => {
    const queried = [];
    const entries = adb.parseDevices([
        'List of devices attached',
        '192.168.1.50:5555 device model:Pixel_8',
        '10.0.0.7:5555 offline',
        ''
    ].join('\n'));

    const groups = adb.groupDevices(entries, serial => {
        queried.push(serial);
        return 'PIXEL1';
    });

    assert.deepEqual(queried, ['192.168.1.50:5555']);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].preferred.connection, 'Wi-Fi');
});

test('findUnavailableFor detecta el teléfono guardado en estado unauthorized', () => {
    const entries = adb.parseDevices(DEVICES_OUTPUT);
    const found = adb.findUnavailableFor(entries, 'UNAUTH999');

    assert.equal(found.length, 1);
    assert.equal(found[0].state, 'unauthorized');
});

// Configuración ---------------------------------------------------------------------

test('parseSelection acepta una configuración válida', () => {
    const config = adb.parseSelection(JSON.stringify({
        physicalSerial: 'USB123ABC',
        model: 'SM_A525M',
        selectedAt: '2026-12-01T10:00:00.000Z'
    }));

    assert.equal(config.physicalSerial, 'USB123ABC');
});

test('parseSelection rechaza JSON inválido con instrucciones de recuperación', () => {
    assert.throws(
        () => adb.parseSelection('{"physicalSerial": '),
        error =>
            error instanceof adb.ConfigError &&
            /JSON inválido/.test(error.message) &&
            /npm run android:reset/.test(error.message)
    );
});

test('parseSelection rechaza estructuras incorrectas', () => {
    for (const text of ['[]', 'null', '"texto"', '{}', '{"physicalSerial":"  "}', '{"physicalSerial":"A","model":5}']) {
        assert.throws(
            () => adb.parseSelection(text),
            error =>
                error instanceof adb.ConfigError &&
                /estructura incorrecta/.test(error.message) &&
                /npm run android:reset/.test(error.message),
            `debió rechazar: ${text}`
        );
    }
});

// Política de tiempos límite -------------------------------------------------------

test('install usa 600 s', () => {
    for (const cmd of ['install', 'install-multiple', 'install-multi-package']) {
        assert.deepEqual(
            adb.getExecutionPolicy([cmd, '-r', 'app.apk']),
            { mode: 'sync', timeoutMs: 600000 }
        );
    }
});

test('comandos generales usan 30 s', () => {
    for (const args of [
        ['shell', 'am', 'force-stop', 'com.example'],
        ['reverse', 'tcp:8081', 'tcp:8081'],
        ['shell', 'monkey', '-p', 'com.example', '1']
    ]) {
        assert.deepEqual(adb.getExecutionPolicy(args), { mode: 'sync', timeoutMs: 30000 });
    }
});

test('logcat continuo no tiene tiempo límite', () => {
    for (const args of [
        ['logcat'],
        ['logcat', '-v', 'threadtime'],
        ['logcat', '-b', 'crash'],
        ['logcat', '-T', '100'],
        ['logcat', 'ReactNativeJS:V', '*:S'],
        ['shell', 'logcat'],
        ['exec-out', 'logcat', '-v', 'brief']
    ]) {
        assert.deepEqual(adb.getExecutionPolicy(args), { mode: 'stream' }, args.join(' '));
    }
});

test('logcat de consulta puntual conserva 30 s', () => {
    for (const args of [
        ['logcat', '-d'],
        ['logcat', '-d', '-b', 'crash'],
        ['logcat', '-b', 'main', '-c'],
        ['logcat', '--clear'],
        ['logcat', '-t', '200'],
        ['logcat', '-t200'],
        ['logcat', '-g'],
        ['logcat', '-S'],
        ['logcat', '-L'],
        ['shell', 'logcat', '-d']
    ]) {
        assert.deepEqual(
            adb.getExecutionPolicy(args),
            { mode: 'sync', timeoutMs: 30000 },
            args.join(' ')
        );
    }
});

// Ejecución (con procesos Node reales, sin adb) -------------------------------------

test('runWithTimeout propaga el código de salida', () => {
    const code = adb.runWithTimeout(NODE, ['-e', 'process.exit(7)'], 10000, { stdio: 'ignore' });
    assert.equal(code, 7);
});

test('runWithTimeout corta un proceso que excede el límite', () => {
    const started = Date.now();

    assert.throws(
        () => adb.runWithTimeout(NODE, ['-e', 'setTimeout(() => {}, 20000)'], 300, { stdio: 'ignore' }),
        /tiempo limite/
    );
    assert.ok(Date.now() - started < 10000);
});

test('runStreaming propaga el código de salida cuando el proceso termina solo', async () => {
    const code = await adb.runStreaming(NODE, ['-e', 'process.exit(3)'], {
        signals: new EventEmitter(),
        spawnOptions: { stdio: 'ignore' }
    });

    assert.equal(code, 3);
});

test('runStreaming cierra el proceso hijo tras Ctrl+C y devuelve 130', async () => {
    const signals = new EventEmitter();
    const promise = adb.runStreaming(NODE, ['-e', 'setInterval(() => {}, 1000)'], {
        signals,
        graceMs: 200,
        onInterrupt: () => {},
        spawnOptions: { stdio: 'ignore' }
    });

    // El hijo ignora la señal simulada: debe cerrarse al vencer la espera.
    setTimeout(() => signals.emit('SIGINT'), 200);

    const started = Date.now();
    const code = await promise;

    assert.equal(code, adb.EXIT_INTERRUPTED);
    assert.ok(Date.now() - started < 5000);
    assert.equal(signals.listenerCount('SIGINT'), 0, 'limpia los listeners');
});

test('runStreaming cierra de inmediato con SIGTERM', async () => {
    const signals = new EventEmitter();
    const promise = adb.runStreaming(NODE, ['-e', 'setInterval(() => {}, 1000)'], {
        signals,
        graceMs: 60000,
        spawnOptions: { stdio: 'ignore' }
    });

    setTimeout(() => signals.emit('SIGTERM'), 200);

    assert.equal(await promise, adb.EXIT_INTERRUPTED);
});

// Información de apps ----------------------------------------------------------------

const DUMPSYS = `Activity Resolver Table:
  Non-Data Actions:
Packages:
  Package [com.example.app.dev] (aaa111):
    userId=10300
    versionCode=5 minSdk=24 targetSdk=36
    versionName=2.0.0-dev
    flags=[ DEBUGGABLE HAS_CODE ALLOW_CLEAR_USER_DATA ]
  Package [com.example.app] (bbb222):
    userId=10234
    codePath=/data/app/~~x==/com.example.app-y==
    primaryCpuAbi=arm64-v8a
    versionCode=2 minSdk=24 targetSdk=36
    versionName=1.0.1
    flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ALLOW_BACKUP ]
    timeStamp=2026-12-01 10:00:00
    lastUpdateTime=2026-12-02 11:30:00
    installerPackageName=com.android.shell
    User 0: ceDataInode=1 installed=true hidden=false
      firstInstallTime=2026-12-01 10:00:01

Queries:
  system apps queryable: false
`;

test('parseDumpsysPackage distingue Release de Development (.dev)', () => {
    const release = adb.parseDumpsysPackage(DUMPSYS, 'com.example.app');
    const dev = adb.parseDumpsysPackage(DUMPSYS, 'com.example.app.dev');

    assert.equal(release.versionName, '1.0.1');
    assert.equal(release.versionCode, '2');
    assert.equal(release.targetSdk, '36');
    assert.equal(release.debuggable, false);
    assert.equal(release.installer, 'com.android.shell');
    assert.equal(release.firstInstallTime, '2026-12-01 10:00:01');
    assert.equal(release.lastUpdateTime, '2026-12-02 11:30:00');
    assert.equal(release.primaryCpuAbi, 'arm64-v8a');

    assert.equal(dev.versionName, '2.0.0-dev');
    assert.equal(dev.versionCode, '5');
    assert.equal(dev.debuggable, true);
});

test('parseDumpsysPackage devuelve null si la app no está instalada', () => {
    assert.equal(adb.parseDumpsysPackage(DUMPSYS, 'com.otra.app'), null);
    assert.equal(adb.parseDumpsysPackage('', 'com.example.app'), null);
});

test('isValidPackageName rechaza valores peligrosos o mal formados', () => {
    assert.ok(adb.isValidPackageName('com.example.app'));
    assert.ok(adb.isValidPackageName('com.example.app.dev'));

    for (const bad of [undefined, '', 'app', 'com.example;reboot', 'com.example app', '.com.x', 'com..x']) {
        assert.ok(!adb.isValidPackageName(bad), String(bad));
    }
});
