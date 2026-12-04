/*
 * Pruebas del administrador de versiones (scripts/version.cjs).
 *
 * Responsabilidad: validar lectura, validación, incrementos, sincronización,
 * dry-run y escritura segura. Cada prueba trabaja en una carpeta temporal
 * propia con copias mínimas de app.json, package.json y package-lock.json:
 * nunca toca los archivos reales del proyecto.
 * Capa: herramienta de desarrollo. Usa solo `node:test`.
 * Ejecutar: npm run test:version
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const v = require('./version.cjs');

const SCRIPT = path.join(__dirname, 'version.cjs');

// Utilidades -------------------------------------------------------------------

function makeApp(version = '1.0.1', versionCode = 2) {
    return {
        expo: {
            name: 'Demo',
            slug: 'demo',
            version,
            orientation: 'portrait',
            android: {
                versionCode,
                adaptiveIcon: { backgroundColor: '#FFFFFF' },
                package: 'com.example.demo'
            },
            plugins: ['expo-router'],
            extra: { eas: { projectId: '00000000-0000-0000-0000-000000000000' } }
        }
    };
}

function makePackage(version = '1.0.1') {
    return {
        name: 'demo',
        version,
        main: 'expo-router/entry',
        dependencies: { expo: '~58.1.1', react: '19.3.0' },
        devDependencies: { typescript: '~6.0.3' },
        scripts: { start: 'expo start' },
        private: true
    };
}

function makeLock(version = '1.0.1') {
    return {
        name: 'demo',
        version,
        lockfileVersion: 3,
        requires: true,
        packages: {
            '': {
                name: 'demo',
                version,
                dependencies: { expo: '~58.1.1', react: '19.3.0' },
                devDependencies: { typescript: '~6.0.3' }
            },
            'node_modules/expo': { version: '58.1.1', resolved: 'https://example.invalid/expo.tgz' },
            'node_modules/react': { version: '19.3.0', license: 'MIT' }
        }
    };
}

/** Crea un proyecto temporal. `files` permite reemplazar u omitir (null) archivos. */
function makeProject(t, files = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'version-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const defaults = {
        'app.json': makeApp(),
        'package.json': makePackage(),
        'package-lock.json': makeLock()
    };
    for (const [name, content] of Object.entries({ ...defaults, ...files })) {
        if (content === null) {
            continue;
        }
        const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n';
        fs.writeFileSync(path.join(root, name), text);
    }
    return root;
}

function readJson(root, name) {
    return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
}

function snapshot(root) {
    return Object.fromEntries(
        fs.readdirSync(root).sort().map(name => [name, fs.readFileSync(path.join(root, name), 'utf8')])
    );
}

/** Ejecuta la herramienta en el mismo proceso y captura la salida. */
function runTool(root, args, { fsImpl, env = {} } = {}) {
    const out = [];
    const err = [];
    const code = v.run([...args, '--root', root], {
        fsImpl,
        env,
        stdout: text => out.push(text),
        stderr: text => err.push(text)
    });
    return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

function versions(root) {
    const app = readJson(root, 'app.json');
    const pkg = readJson(root, 'package.json');
    const lock = readJson(root, 'package-lock.json');
    return {
        app: app.expo.version,
        code: app.expo.android.versionCode,
        pkg: pkg.version,
        lock: lock.version,
        lockRoot: lock.packages[''].version
    };
}

// Funciones puras --------------------------------------------------------------

test('parseVersion acepta solo X.Y.Z estable', () => {
    assert.deepEqual(v.parseVersion('1.0.1'), { major: 1, minor: 0, patch: 1 });
    assert.deepEqual(v.parseVersion('0.0.0'), { major: 0, minor: 0, patch: 0 });
    for (const bad of ['1.0', '1.0.0.0', '01.0.0', '1.00.0', '1.0.0-beta', 'v1.0.0', ' 1.0.0', '1.0.0 ', '', '1..0', 'a.b.c', 1, null, undefined, '99999999999999999.0.0']) {
        assert.equal(v.parseVersion(bad), null, `debería rechazar ${JSON.stringify(bad)}`);
    }
});

test('bumpVersion incrementa patch, minor y major', () => {
    assert.equal(v.bumpVersion('1.0.1', 'patch'), '1.0.2');
    assert.equal(v.bumpVersion('1.0.1', 'minor'), '1.1.0');
    assert.equal(v.bumpVersion('1.0.1', 'major'), '2.0.0');
    assert.equal(v.bumpVersion('1.9.9', 'patch'), '1.9.10');
});

test('compareVersions compara numéricamente, no como texto', () => {
    assert.ok(v.compareVersions('1.10.0', '1.9.0') > 0);
    assert.ok(v.compareVersions('1.0.0', '1.0.1') < 0);
    assert.equal(v.compareVersions('2.0.0', '2.0.0'), 0);
});

test('isValidVersionCode respeta el rango 1..2100000000', () => {
    assert.equal(v.MAX_VERSION_CODE, 2100000000);
    assert.ok(v.isValidVersionCode(1));
    assert.ok(v.isValidVersionCode(2100000000));
    for (const bad of [0, -1, 2100000001, 1.5, '2', NaN, Infinity, null]) {
        assert.equal(v.isValidVersionCode(bad), false, `debería rechazar ${String(bad)}`);
    }
});

test('nextVersionCode rechaza superar el límite de Google Play', () => {
    assert.equal(v.nextVersionCode(2099999999), 2100000000);
    assert.throws(() => v.nextVersionCode(2100000000), v.VersionError);
});

test('detectFormat y serializeJson conservan sangría, CRLF, BOM y salto final', () => {
    const text = '\uFEFF{\r\n    "a": 1,\r\n    "b": [\r\n        2\r\n    ]\r\n}';
    const format = v.detectFormat(text);
    assert.deepEqual(format, { bom: true, eol: '\r\n', indent: '    ', finalNewline: false });
    assert.equal(v.serializeJson(JSON.parse(text.slice(1)), format), text);
});

test('parseArgs valida comandos y argumentos', () => {
    assert.equal(v.parseArgs(['patch', '--dry-run'], {}).dryRun, true);
    assert.deepEqual(v.parseArgs(['set', '2.0.0', '10'], {}).positional, ['2.0.0', '10']);
    assert.throws(() => v.parseArgs([], {}), v.UsageError);
    assert.throws(() => v.parseArgs(['bump'], {}), v.UsageError);
    assert.throws(() => v.parseArgs(['set', '2.0.0'], {}), v.UsageError);
    assert.throws(() => v.parseArgs(['patch', 'extra'], {}), v.UsageError);
    assert.throws(() => v.parseArgs(['patch', '--force'], {}), v.UsageError);
});

test('parseArgs activa dry-run si npm consumió --dry-run (npm_config_dry_run)', () => {
    assert.equal(v.parseArgs(['patch'], { npm_config_dry_run: 'true' }).dryRun, true);
    assert.equal(v.parseArgs(['patch'], { npm_config_dry_run: '' }).dryRun, false);
});

// current / check --------------------------------------------------------------

test('current muestra nombre, Application ID, versión, versionCode y estado', t => {
    const root = makeProject(t);
    const result = runTool(root, ['current']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Aplicación:\s+Demo/);
    assert.match(result.stdout, /Application ID:\s+com\.example\.demo/);
    assert.match(result.stdout, /Version Name:\s+1\.0\.1/);
    assert.match(result.stdout, /Version Code:\s+2/);
    assert.match(result.stdout, /Estado: sincronizado y válido\./);
});

test('check devuelve 0 con versionado sincronizado', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const result = runTool(root, ['check']);
    assert.equal(result.code, 0);
    assert.deepEqual(snapshot(root), before);
});

test('check devuelve 1 con versionado inconsistente y no modifica archivos', t => {
    const lock = makeLock();
    lock.packages[''].version = '1.0.0';
    const root = makeProject(t, { 'package.json': makePackage('1.0.0'), 'package-lock.json': lock });
    const before = snapshot(root);
    const result = runTool(root, ['check']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /package\.json version es 1\.0\.0; debería ser 1\.0\.1/);
    assert.match(result.stderr, /packages\[""\]\.version/);
    assert.match(result.stderr, /version:sync/);
    assert.deepEqual(snapshot(root), before);
});

test('check rechaza version con formato no estable', t => {
    const root = makeProject(t, {
        'app.json': makeApp('1.0.1-beta'),
        'package.json': makePackage('1.0.1-beta'),
        'package-lock.json': makeLock('1.0.1-beta')
    });
    const result = runTool(root, ['check']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /formato estable X\.Y\.Z/);
});

test('check valida los límites de versionCode', t => {
    for (const [code, ok] of [[1, true], [2100000000, true], [0, false], [-5, false], [2100000001, false], [2.5, false], ['2', false]]) {
        const root = makeProject(t, { 'app.json': makeApp('1.0.1', code) });
        assert.equal(runTool(root, ['check']).code, ok ? 0 : 1, `versionCode ${JSON.stringify(code)}`);
    }
});

test('check reporta versionCode ausente', t => {
    const app = makeApp();
    delete app.expo.android.versionCode;
    const root = makeProject(t, { 'app.json': app });
    const result = runTool(root, ['check']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /versionCode no está definido/);
});

// Incrementos ------------------------------------------------------------------

for (const [command, expected] of [['patch', '1.0.2'], ['minor', '1.1.0'], ['major', '2.0.0']]) {
    test(`${command}: 1.0.1 (2) -> ${expected} (3) en todos los archivos`, t => {
        const root = makeProject(t);
        const result = runTool(root, [command]);
        assert.equal(result.code, 0, result.stderr);
        assert.deepEqual(versions(root), { app: expected, code: 3, pkg: expected, lock: expected, lockRoot: expected });
        assert.match(result.stdout, /1\.0\.1 \(2\) -> .* \(3\)/);
        assert.equal(runTool(root, ['check']).code, 0);
    });
}

test('patch conserva dependencias, propiedades ajenas y formato', t => {
    const root = makeProject(t);
    runTool(root, ['patch']);

    const app = makeApp('1.0.2', 3);
    const pkg = makePackage('1.0.2');
    const lock = makeLock('1.0.2');
    lock.packages['node_modules/expo'].version = '58.1.1';
    lock.packages['node_modules/react'].version = '19.3.0';

    // Contenido idéntico byte a byte salvo los campos de versión.
    assert.equal(fs.readFileSync(path.join(root, 'app.json'), 'utf8'), JSON.stringify(app, null, 2) + '\n');
    assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), JSON.stringify(pkg, null, 2) + '\n');
    assert.equal(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'), JSON.stringify(lock, null, 2) + '\n');
});

test('patch conserva CRLF y sangría de 4 espacios', t => {
    const crlf = obj => JSON.stringify(obj, null, 4).replace(/\n/g, '\r\n') + '\r\n';
    const root = makeProject(t, {
        'app.json': crlf(makeApp()),
        'package.json': crlf(makePackage()),
        'package-lock.json': crlf(makeLock())
    });
    assert.equal(runTool(root, ['patch']).code, 0);
    assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), crlf(makePackage('1.0.2')));
});

test('los incrementos se rechazan si hay inconsistencias previas', t => {
    const root = makeProject(t, { 'package.json': makePackage('1.0.0') });
    const before = snapshot(root);
    for (const command of ['patch', 'minor', 'major']) {
        const result = runTool(root, [command]);
        assert.equal(result.code, 1);
        assert.match(result.stderr, /version:sync/);
    }
    assert.deepEqual(snapshot(root), before);
});

test('patch se rechaza si versionCode está en el máximo', t => {
    const root = makeProject(t, { 'app.json': makeApp('1.0.1', 2100000000) });
    const before = snapshot(root);
    const result = runTool(root, ['patch']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /2100000000/);
    assert.deepEqual(snapshot(root), before);
});

// set --------------------------------------------------------------------------

test('set establece versión y versionCode', t => {
    const root = makeProject(t);
    const result = runTool(root, ['set', '2.0.0', '10']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(versions(root), { app: '2.0.0', code: 10, pkg: '2.0.0', lock: '2.0.0', lockRoot: '2.0.0' });
});

test('set permite subir solo versionCode (reconstrucción)', t => {
    const root = makeProject(t);
    assert.equal(runTool(root, ['set', '1.0.1', '3']).code, 0);
    assert.deepEqual(versions(root), { app: '1.0.1', code: 3, pkg: '1.0.1', lock: '1.0.1', lockRoot: '1.0.1' });
});

test('set con los mismos valores no escribe nada', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const result = runTool(root, ['set', '1.0.1', '2']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Sin cambios/);
    assert.deepEqual(snapshot(root), before);
});

test('set rechaza versiones inválidas', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    for (const bad of ['2.0', '2.0.0-rc.1', 'v2.0.0', '02.0.0', 'abc']) {
        const result = runTool(root, ['set', bad, '10']);
        assert.equal(result.code, 1, bad);
        assert.match(result.stderr, /Versión inválida/);
    }
    assert.deepEqual(snapshot(root), before);
});

test('set rechaza versionCode inválido, inferior, igual o fuera de límite', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const cases = [
        ['2.0.0', 'abc', /versionCode inválido/],
        ['2.0.0', '0', /versionCode inválido/],
        ['2.0.0', '-3', /versionCode inválido/],
        ['2.0.0', '3.5', /versionCode inválido/],
        ['2.0.0', '2100000001', /versionCode inválido/],
        ['2.0.0', '1', /debe ser mayor que el actual/],
        ['2.0.0', '2', /debe ser mayor que el actual/]
    ];
    for (const [version, code, message] of cases) {
        const result = runTool(root, ['set', version, code]);
        assert.equal(result.code, 1, `${version} ${code}`);
        assert.match(result.stderr, message);
    }
    assert.deepEqual(snapshot(root), before);
});

test('set acepta el versionCode máximo', t => {
    const root = makeProject(t);
    assert.equal(runTool(root, ['set', '1.0.1', '2100000000']).code, 0);
    assert.equal(versions(root).code, 2100000000);
});

test('set rechaza retrocesos de versión semántica', t => {
    const root = makeProject(t, {
        'app.json': makeApp('1.10.0', 5),
        'package.json': makePackage('1.10.0'),
        'package-lock.json': makeLock('1.10.0')
    });
    const result = runTool(root, ['set', '1.9.0', '6']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /anterior a la actual/);
    assert.equal(versions(root).app, '1.10.0');
});

test('set con argumentos incompletos devuelve error de uso', t => {
    const root = makeProject(t);
    assert.equal(runTool(root, ['set', '2.0.0']).code, v.EXIT_USAGE);
});

// sync -------------------------------------------------------------------------

test('sync copia la versión de app.json sin incrementarla', t => {
    const lock = makeLock('0.9.0');
    lock.packages[''].version = '0.8.0';
    const root = makeProject(t, { 'package.json': makePackage('1.0.0'), 'package-lock.json': lock });
    const result = runTool(root, ['sync']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(versions(root), { app: '1.0.1', code: 2, pkg: '1.0.1', lock: '1.0.1', lockRoot: '1.0.1' });
    assert.equal(readJson(root, 'package-lock.json').packages['node_modules/expo'].version, '58.1.1');
});

test('sync agrega "version" después de "name" si falta', t => {
    const pkg = makePackage();
    delete pkg.version;
    const root = makeProject(t, { 'package.json': pkg });
    assert.equal(runTool(root, ['sync']).code, 0);
    assert.deepEqual(Object.keys(readJson(root, 'package.json')).slice(0, 3), ['name', 'version', 'main']);
});

test('sync sin diferencias no escribe nada', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const result = runTool(root, ['sync']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Sin cambios/);
    assert.deepEqual(snapshot(root), before);
});

test('sync se rechaza si app.json no es válido', t => {
    const root = makeProject(t, { 'app.json': makeApp('1.0', 2), 'package.json': makePackage('1.0.0') });
    const before = snapshot(root);
    assert.equal(runTool(root, ['sync']).code, 1);
    assert.deepEqual(snapshot(root), before);
});

// Archivos faltantes o dañados -------------------------------------------------

test('JSON dañado: ningún comando modifica archivos', t => {
    for (const broken of ['app.json', 'package.json', 'package-lock.json']) {
        const root = makeProject(t, { [broken]: '{ "name": "demo", ' });
        const before = snapshot(root);
        for (const args of [['current'], ['check'], ['patch'], ['sync'], ['set', '2.0.0', '10']]) {
            const result = runTool(root, args);
            assert.equal(result.code, 1, `${broken} ${args.join(' ')}`);
            assert.match(result.stderr, new RegExp(`${broken.replace('.', '\\.')} contiene JSON inválido`));
        }
        assert.deepEqual(snapshot(root), before);
    }
});

test('JSON que no es un objeto se rechaza', t => {
    const root = makeProject(t, { 'package.json': '[]\n' });
    assert.equal(runTool(root, ['check']).code, 1);
});

test('app.json y package.json faltantes producen error', t => {
    for (const missing of ['app.json', 'package.json']) {
        const root = makeProject(t, { [missing]: null });
        const result = runTool(root, ['check']);
        assert.equal(result.code, 1);
        assert.match(result.stderr, new RegExp(`No se encontró ${missing.replace('.', '\\.')}`));
        assert.equal(runTool(root, ['patch']).code, 1);
    }
});

test('package-lock.json faltante se omite (proyectos con otro gestor)', t => {
    const root = makeProject(t, { 'package-lock.json': null });
    const current = runTool(root, ['current']);
    assert.equal(current.code, 0);
    assert.match(current.stdout, /package-lock\.json\s+no existe; se omite/);
    assert.equal(runTool(root, ['patch']).code, 0);
    assert.equal(readJson(root, 'package.json').version, '1.0.2');
    assert.equal(fs.existsSync(path.join(root, 'package-lock.json')), false);
});

test('package-lock.json sin packages[""] se rechaza', t => {
    const lock = makeLock();
    delete lock.packages[''];
    const root = makeProject(t, { 'package-lock.json': lock });
    const result = runTool(root, ['check']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /packages\[""\]/);
});

// dry-run ----------------------------------------------------------------------

test('--dry-run muestra los cambios sin escribir archivos', t => {
    const root = makeProject(t, { 'package.json': makePackage('1.0.0') });
    const before = snapshot(root);

    const sync = runTool(root, ['sync', '--dry-run']);
    assert.equal(sync.code, 0);
    assert.match(sync.stdout, /package\.json {2}version: 1\.0\.0 -> 1\.0\.1/);
    assert.deepEqual(snapshot(root), before);

    const root2 = makeProject(t);
    const before2 = snapshot(root2);
    for (const args of [['patch', '--dry-run'], ['minor', '--dry-run'], ['major', '--dry-run'], ['set', '3.0.0', '20', '--dry-run']]) {
        const result = runTool(root2, args);
        assert.equal(result.code, 0, args.join(' '));
        assert.match(result.stdout, /\[dry-run\]/);
        assert.match(result.stdout, /No se escribió ningún archivo/);
    }
    assert.match(runTool(root2, ['patch', '--dry-run']).stdout, /app\.json {2}expo\.android\.versionCode: 2 -> 3/);
    assert.deepEqual(snapshot(root2), before2);
});

test('npm_config_dry_run=true también evita escribir', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const result = runTool(root, ['patch'], { env: { npm_config_dry_run: 'true' } });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /\[dry-run\]/);
    assert.deepEqual(snapshot(root), before);
});

// Escritura segura -------------------------------------------------------------

/** fs real con fallos inyectados. */
function failingFs(overrides) {
    return { ...fs, ...overrides };
}

test('fallo al reemplazar el segundo archivo: se restauran los originales', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const fsImpl = failingFs({
        renameSync(from, to) {
            if (path.basename(to) === 'package.json') {
                const error = new Error('disco lleno simulado');
                error.code = 'ENOSPC';
                throw error;
            }
            return fs.renameSync(from, to);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Se restauraron los archivos originales/);
    // Mismo contenido y sin temporales ni respaldos sueltos.
    assert.deepEqual(snapshot(root), before);
});

test('fallo al escribir un temporal: no se modifica ningún archivo', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    // Falla al crear el temporal del segundo archivo (package.json).
    const fsImpl = failingFs({
        openSync(file, flags) {
            if (path.basename(file).startsWith(`.package.json${v.TEMP_MARKER}`)) {
                const error = new Error('permiso denegado simulado');
                error.code = 'EACCES';
                throw error;
            }
            return fs.openSync(file, flags);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /No se modificó ningún archivo/);
    assert.deepEqual(snapshot(root), before);
});

test('bloqueo momentáneo (EBUSY) se reintenta y la escritura termina', t => {
    const root = makeProject(t);
    let failures = 0;
    const fsImpl = failingFs({
        renameSync(from, to) {
            if (path.basename(to) === 'app.json' && failures < 2) {
                failures++;
                const error = new Error('archivo ocupado simulado');
                error.code = 'EBUSY';
                throw error;
            }
            return fs.renameSync(from, to);
        }
    });
    assert.equal(runTool(root, ['patch'], { fsImpl }).code, 0);
    assert.equal(failures, 2);
    assert.equal(versions(root).app, '1.0.2');
    assert.deepEqual(fs.readdirSync(root).sort(), ['app.json', 'package-lock.json', 'package.json']);
});

test('si la restauración falla, se conservan los respaldos y se indica dónde están', t => {
    const root = makeProject(t);
    const fsImpl = failingFs({
        renameSync(from, to) {
            if (path.basename(to) === 'package-lock.json') {
                const error = new Error('fallo simulado');
                error.code = 'EIO';
                throw error;
            }
            return fs.renameSync(from, to);
        },
        copyFileSync(from, to, mode) {
            if (from.endsWith(v.BACKUP_SUFFIX)) {
                throw new Error('restauración imposible simulada');
            }
            return fs.copyFileSync(from, to, mode);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Restáuralos a mano/);
    assert.ok(fs.existsSync(v.backupPathFor(path.join(root, 'app.json'))));
});

test('respaldos de una operación interrumpida bloquean nuevas escrituras', t => {
    const root = makeProject(t);
    fs.writeFileSync(v.backupPathFor(path.join(root, 'app.json')), '{}');
    const before = snapshot(root);
    const result = runTool(root, ['patch']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /operación anterior que no terminó/);
    assert.deepEqual(snapshot(root), before);
});

// Línea de comandos real -------------------------------------------------------

test('CLI: códigos de salida reales con node', t => {
    const root = makeProject(t);
    const env = { ...process.env, npm_config_dry_run: '' };
    const runCli = args => spawnSync(process.execPath, [SCRIPT, ...args, '--root', root], { encoding: 'utf8', env });

    const ok = runCli(['check']);
    assert.equal(ok.status, 0, ok.stderr);

    const usage = runCli(['desconocido']);
    assert.equal(usage.status, v.EXIT_USAGE);
    assert.match(usage.stderr, /Comando desconocido/);

    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(makePackage('0.1.0'), null, 2) + '\n');
    const bad = runCli(['check']);
    assert.equal(bad.status, 1);

    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /version:set -- 2\.0\.0 10/);
});

// Refinamientos: incrementos fuera de rango ------------------------------------

test('bumpVersion rechaza superar el límite numérico seguro', () => {
    const max = Number.MAX_SAFE_INTEGER;
    assert.throws(() => v.bumpVersion(`${max}.0.0`, 'major'), /límite numérico seguro/);
    assert.throws(() => v.bumpVersion(`1.${max}.0`, 'minor'), /límite numérico seguro/);
    assert.throws(() => v.bumpVersion(`1.0.${max}`, 'patch'), /límite numérico seguro/);
    // Los demás componentes siguen funcionando con valores grandes.
    assert.equal(v.bumpVersion(`1.0.${max}`, 'minor'), '1.1.0');
    assert.equal(v.bumpVersion(`${max - 1}.5.5`, 'major'), `${max}.0.0`);
});

test('patch fuera del rango seguro se rechaza antes de escribir', t => {
    const big = `1.0.${Number.MAX_SAFE_INTEGER}`;
    const root = makeProject(t, {
        'app.json': makeApp(big, 2),
        'package.json': makePackage(big),
        'package-lock.json': makeLock(big)
    });
    const before = snapshot(root);
    const result = runTool(root, ['patch']);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /límite numérico seguro/);
    assert.deepEqual(snapshot(root), before);
});

// Refinamientos: bloqueo de operaciones ----------------------------------------

const lockFile = root => path.join(root, v.OPERATION_LOCK);
const FILES = ['app.json', 'package-lock.json', 'package.json'];

test('un bloqueo existente rechaza la escritura, no se borra y se puede recuperar', t => {
    const root = makeProject(t);
    const foreign = JSON.stringify({ pid: 999999, command: 'patch', createdAt: '2026-01-01T00:00:00.000Z' });
    fs.writeFileSync(lockFile(root), foreign);
    const before = snapshot(root);

    for (const args of [['patch'], ['minor'], ['major'], ['sync'], ['set', '2.0.0', '10']]) {
        const result = runTool(root, args);
        assert.equal(result.code, 1, args.join(' '));
        assert.match(result.stderr, /Otra operación de versiones está en curso/);
        assert.match(result.stderr, /PID: +999999/);
        assert.match(result.stderr, /Borra \.version\.lock a mano/);
    }
    assert.deepEqual(snapshot(root), before);
    assert.equal(fs.readFileSync(lockFile(root), 'utf8'), foreign);

    // Recuperación manual: se borra el bloqueo abandonado y la operación funciona.
    fs.unlinkSync(lockFile(root));
    assert.equal(runTool(root, ['patch']).code, 0);
    assert.equal(versions(root).app, '1.0.2');
    assert.deepEqual(fs.readdirSync(root).sort(), FILES);
});

test('consultas y dry-run no crean bloqueo y funcionan aunque exista uno', t => {
    const root = makeProject(t);
    for (const args of [['current'], ['check'], ['patch', '--dry-run'], ['sync', '--dry-run']]) {
        assert.equal(runTool(root, args).code, 0);
        assert.deepEqual(fs.readdirSync(root).sort(), FILES, args.join(' '));
    }
    fs.writeFileSync(lockFile(root), '{}');
    const before = snapshot(root);
    const result = runTool(root, ['patch', '--dry-run']);
    assert.equal(result.code, 0);
    assert.match(result.stderr, /existe \.version\.lock/);
    assert.deepEqual(snapshot(root), before);
});

test('el bloqueo se adquiere antes de leer y se mantiene durante la escritura', t => {
    const root = makeProject(t);
    const seen = { read: [], rename: [] };
    const fsImpl = failingFs({
        readFileSync(file, ...rest) {
            if (path.basename(file) === 'app.json') {
                seen.read.push(fs.existsSync(lockFile(root)));
            }
            return fs.readFileSync(file, ...rest);
        },
        renameSync(from, to) {
            seen.rename.push(fs.existsSync(lockFile(root)));
            return fs.renameSync(from, to);
        }
    });
    assert.equal(runTool(root, ['patch'], { fsImpl }).code, 0);
    assert.ok(seen.read.length >= 2 && seen.read.every(Boolean), 'lectura y verificación con bloqueo');
    assert.ok(seen.rename.length === 3 && seen.rename.every(Boolean), 'reemplazos con bloqueo');
    assert.equal(fs.existsSync(lockFile(root)), false);
});

test('el bloqueo se libera ante errores de validación, escritura y verificación', t => {
    // Validación: inconsistencia previa.
    const r1 = makeProject(t, { 'package.json': makePackage('1.0.0') });
    assert.equal(runTool(r1, ['patch']).code, 1);
    assert.equal(fs.existsSync(lockFile(r1)), false);

    // Escritura: fallo al reemplazar.
    const r2 = makeProject(t);
    const renameFails = failingFs({
        renameSync() {
            const error = new Error('fallo simulado');
            error.code = 'EIO';
            throw error;
        }
    });
    assert.equal(runTool(r2, ['patch'], { fsImpl: renameFails }).code, 1);
    assert.deepEqual(fs.readdirSync(r2).sort(), FILES);

    // Error inesperado (no VersionError): finally también libera el bloqueo.
    const r3 = makeProject(t);
    const explodes = failingFs({
        existsSync(file) {
            if (String(file).endsWith(v.BACKUP_SUFFIX)) {
                throw new TypeError('fallo inesperado simulado');
            }
            return fs.existsSync(file);
        }
    });
    assert.throws(() => runTool(r3, ['patch'], { fsImpl: explodes }), TypeError);
    assert.equal(fs.existsSync(lockFile(r3)), false);
});

test('operaciones simultáneas: el bloqueo las serializa y el resultado es coherente', async t => {
    const { spawn } = require('node:child_process');
    const root = makeProject(t);
    const env = { ...process.env, npm_config_dry_run: '' };
    const N = 6;
    const results = await Promise.all(
        Array.from({ length: N }, () => new Promise(resolve => {
            const child = spawn(process.execPath, [SCRIPT, 'patch', '--root', root], { env });
            let stderr = '';
            child.stderr.on('data', chunk => (stderr += chunk));
            child.stdout.resume();
            child.on('close', code => resolve({ code, stderr }));
        }))
    );
    const ok = results.filter(r => r.code === 0).length;
    assert.ok(ok >= 1, 'al menos una operación termina');
    for (const r of results.filter(r => r.code !== 0)) {
        assert.equal(r.code, 1);
        assert.match(r.stderr, /bloqueo/i);
    }
    const expected = `1.0.${1 + ok}`;
    assert.deepEqual(versions(root), { app: expected, code: 2 + ok, pkg: expected, lock: expected, lockRoot: expected });
    assert.deepEqual(fs.readdirSync(root).sort(), FILES);
});

// Refinamientos: verificación y respaldos --------------------------------------

test('la verificación ocurre con los respaldos en disco y luego se borran', t => {
    const root = makeProject(t);
    let renamed = 0;
    const backupsDuringVerify = [];
    const fsImpl = failingFs({
        renameSync(from, to) {
            fs.renameSync(from, to);
            renamed++;
        },
        readFileSync(file, ...rest) {
            if (renamed === 3 && path.basename(file) === 'app.json') {
                backupsDuringVerify.push(FILES.every(name => fs.existsSync(v.backupPathFor(path.join(root, name)))));
            }
            return fs.readFileSync(file, ...rest);
        }
    });
    assert.equal(runTool(root, ['patch'], { fsImpl }).code, 0);
    assert.ok(backupsDuringVerify.length > 0 && backupsDuringVerify.every(Boolean));
    assert.deepEqual(fs.readdirSync(root).sort(), FILES);
});

test('fallo en la verificación posterior: se restauran los originales', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const fsImpl = failingFs({
        renameSync(from, to) {
            fs.renameSync(from, to);
            if (path.basename(to) === 'package.json') {
                // Simula un archivo que queda con otro contenido tras el reemplazo.
                fs.writeFileSync(to, JSON.stringify(makePackage('9.9.9'), null, 2) + '\n');
            }
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /ESCRITURA FALLIDA/);
    assert.match(result.stderr, /package\.json no contiene el contenido esperado/);
    assert.match(result.stderr, /Se restauraron los archivos originales/);
    assert.deepEqual(snapshot(root), before);
});

test('fallo de verificación sin poder restaurar: se conservan los respaldos', t => {
    const root = makeProject(t);
    const fsImpl = failingFs({
        renameSync(from, to) {
            fs.renameSync(from, to);
            if (path.basename(to) === 'app.json') {
                fs.writeFileSync(to, '{}');
            }
        },
        copyFileSync(from, to, mode) {
            if (from.endsWith(v.BACKUP_SUFFIX)) {
                throw new Error('restauración imposible simulada');
            }
            return fs.copyFileSync(from, to, mode);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /ESCRITURA FALLIDA/);
    assert.match(result.stderr, /Restáuralos a mano/);
    for (const name of FILES) {
        assert.ok(fs.existsSync(v.backupPathFor(path.join(root, name))), name);
    }
    assert.equal(fs.existsSync(lockFile(root)), false);
});

test('escritura correcta con fallo de limpieza: código 0, aviso claro y recuperación', t => {
    const root = makeProject(t);
    const fsImpl = failingFs({
        unlinkSync(file) {
            if (String(file).endsWith(v.BACKUP_SUFFIX)) {
                const error = new Error('bloqueado simulado');
                error.code = 'EPERM';
                throw error;
            }
            return fs.unlinkSync(file);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Versión actualizada/);
    assert.match(result.stderr, /Aviso de limpieza: la escritura y la verificación fueron CORRECTAS/);
    assert.equal(versions(root).app, '1.0.2');

    // Los respaldos sueltos bloquean la siguiente operación hasta borrarlos.
    const blocked = runTool(root, ['patch']);
    assert.equal(blocked.code, 1);
    assert.match(blocked.stderr, /operación anterior que no terminó/);
    for (const name of FILES) {
        fs.unlinkSync(v.backupPathFor(path.join(root, name)));
    }
    assert.equal(runTool(root, ['patch']).code, 0);
    assert.equal(versions(root).app, '1.0.3');
});

test('respaldo restaurado a mano: tras borrarlo, las operaciones continúan', t => {
    const root = makeProject(t);
    const appPath = path.join(root, 'app.json');
    fs.copyFileSync(appPath, v.backupPathFor(appPath));
    assert.equal(runTool(root, ['check']).code, 1);
    fs.unlinkSync(v.backupPathFor(appPath));
    assert.equal(runTool(root, ['check']).code, 0);
});

// Refinamientos: temporales ----------------------------------------------------

function tempFiles(root) {
    return fs.readdirSync(root).filter(name => name.includes(v.TEMP_MARKER));
}

test('fallo de writeFileSync en un temporal: se limpia y no se modifica nada', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    let calls = 0;
    const fsImpl = failingFs({
        writeFileSync(target, ...rest) {
            // El bloqueo es la primera escritura por descriptor; la tercera es
            // el temporal de package.json.
            if (typeof target === 'number' && ++calls === 3) {
                throw new Error('escritura fallida simulada');
            }
            return fs.writeFileSync(target, ...rest);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /No se modificó ningún archivo/);
    assert.deepEqual(tempFiles(root), []);
    assert.deepEqual(snapshot(root), before);
});

test('fallo de fsync: se limpia el temporal y no se modifica nada', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const fsImpl = failingFs({
        fsyncSync() {
            throw new Error('fsync fallido simulado');
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /fsync fallido simulado/);
    assert.deepEqual(snapshot(root), before);
});

test('temporal con contenido distinto: se limpian todos los temporales propios', t => {
    const root = makeProject(t);
    const before = snapshot(root);
    const fsImpl = failingFs({
        readFileSync(file, ...rest) {
            if (path.basename(String(file)).startsWith(`.package-lock.json${v.TEMP_MARKER}`)) {
                return 'contenido dañado';
            }
            return fs.readFileSync(file, ...rest);
        }
    });
    const result = runTool(root, ['patch'], { fsImpl });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /temporal de package-lock\.json no coincide/);
    assert.deepEqual(snapshot(root), before);
});

test('no se borran temporales de otros procesos', t => {
    const root = makeProject(t);
    const foreign = path.join(root, `.app.json${v.TEMP_MARKER}424242-1-deadbeef`);
    fs.writeFileSync(foreign, 'de otro proceso');
    const fsImpl = failingFs({
        fsyncSync() {
            throw new Error('fsync fallido simulado');
        }
    });
    assert.equal(runTool(root, ['patch'], { fsImpl }).code, 1);
    assert.equal(fs.readFileSync(foreign, 'utf8'), 'de otro proceso');
    assert.equal(runTool(root, ['patch']).code, 0);
    assert.equal(fs.readFileSync(foreign, 'utf8'), 'de otro proceso');
    assert.deepEqual(tempFiles(root), [path.basename(foreign)]);
});

// Refinamientos: lockfile y conservación de archivos ---------------------------

test('--require-lockfile exige package-lock.json', t => {
    const root = makeProject(t, { 'package-lock.json': null });
    const before = snapshot(root);
    for (const args of [['current'], ['check'], ['patch'], ['sync'], ['patch', '--dry-run']]) {
        const result = runTool(root, [...args, '--require-lockfile']);
        assert.equal(result.code, 1, args.join(' '));
        assert.match(result.stderr, /No se encontró package-lock\.json.*--require-lockfile/s);
    }
    assert.deepEqual(snapshot(root), before);

    const withLock = makeProject(t);
    assert.equal(runTool(withLock, ['check', '--require-lockfile']).code, 0);
    assert.equal(runTool(withLock, ['patch', '--require-lockfile']).code, 0);
});

test('archivos con formato distinto que no cambian no se reescriben', t => {
    const compactApp = JSON.stringify(makeApp()); // una sola línea, sin salto final
    const oddLock = JSON.stringify(makeLock(), null, '\t').replace('"lockfileVersion": 3', '"lockfileVersion" :   3');
    const root = makeProject(t, {
        'app.json': compactApp,
        'package.json': makePackage('1.0.0'),
        'package-lock.json': oddLock
    });
    const renamed = [];
    const fsImpl = failingFs({
        renameSync(from, to) {
            renamed.push(path.basename(to));
            return fs.renameSync(from, to);
        }
    });
    const result = runTool(root, ['sync'], { fsImpl });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(renamed, ['package.json']);
    assert.equal(fs.readFileSync(path.join(root, 'app.json'), 'utf8'), compactApp);
    assert.equal(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'), oddLock);
    assert.equal(readJson(root, 'package.json').version, '1.0.1');

    // Sin diferencias: ningún archivo se toca aunque ninguno tenga el formato del serializador.
    const before = snapshot(root);
    assert.match(runTool(root, ['sync']).stdout, /Sin cambios/);
    assert.match(runTool(root, ['set', '1.0.1', '2']).stdout, /Sin cambios/);
    assert.deepEqual(snapshot(root), before);
});

test('sync nunca modifica app.json', t => {
    const lock = makeLock('0.1.0');
    lock.packages[''].version = '0.2.0';
    const root = makeProject(t, { 'package.json': makePackage('0.3.0'), 'package-lock.json': lock });
    const appBefore = fs.readFileSync(path.join(root, 'app.json'), 'utf8');
    const renamed = [];
    const fsImpl = failingFs({
        renameSync(from, to) {
            renamed.push(path.basename(to));
            return fs.renameSync(from, to);
        }
    });
    assert.equal(runTool(root, ['sync'], { fsImpl }).code, 0);
    assert.deepEqual(renamed.sort(), ['package-lock.json', 'package.json']);
    assert.equal(fs.readFileSync(path.join(root, 'app.json'), 'utf8'), appBefore);
});

test('se avisa si un archivo que sí cambia tiene un formato no reproducible', t => {
    const root = makeProject(t, { 'app.json': JSON.stringify(makeApp()) });
    const result = runTool(root, ['patch', '--dry-run']);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /el formato de app\.json no se puede conservar exactamente/);
    assert.doesNotMatch(result.stdout, /formato de package\.json/);
});
