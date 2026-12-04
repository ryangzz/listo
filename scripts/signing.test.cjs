/*
 * Pruebas del administrador de firma (scripts/signing.cjs).
 *
 * Responsabilidad: validar la lectura de credenciales, la huella esperada, la
 * detección de herramientas, la interpretación estricta de apksigner, jarsigner
 * y keytool (firmantes adicionales, intermedios, salidas incompletas), el modo
 * --current (Application ID, Version Name y Version Code contra app.json con
 * aapt2/bundletool simulados), los códigos de salida y que ningún mensaje
 * revele contraseñas, alias, rutas del keystore ni contenido de credentials.json.
 * Capa: herramienta de desarrollo. Usa solo `node:test`.
 * Todo ocurre en carpetas temporales con datos ficticios: nunca lee
 * credentials.json ni el keystore reales del proyecto.
 *   - Pruebas unitarias: simulan las herramientas con un `runner` falso.
 *   - Pruebas de integración: si hay un JDK (JAVA_HOME o PATH), crean un
 *     keystore ficticio con keytool y firman un archivo con jarsigner. Si
 *     también hay apksigner (ANDROID_HOME), lo usan con un APK sin firma.
 * Ejecutar: npm run test:signing
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const s = require('./signing.cjs');

const SCRIPT = path.join(__dirname, 'signing.cjs');

// Valores ficticios, solo para pruebas.
const STORE_PASSWORD = 'Ficticia-Store-9f3a';
const KEY_PASSWORD = 'Ficticia-Key-7c21';
const KEY_ALIAS = 'alias-ficticio';
const FP_A = 'AB'.repeat(32);
const FP_B = 'CD'.repeat(32);
const FP_C = 'EF'.repeat(32);
const APP_ID = 'com.ejemplo.ficticia';

/** app.json ficticio con la versión actual 1.0.2 (3). */
function appJson({ applicationId = APP_ID, versionName = '1.0.2', versionCode = 3 } = {}) {
    return { expo: { name: 'Ficticia', version: versionName, android: { package: applicationId, versionCode } } };
}

// Utilidades -------------------------------------------------------------------

function tempDir(t, prefix = 'signing-test-') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

function write(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

function credentials(overrides = {}) {
    return {
        android: {
            keystore: {
                keystorePath: 'credentials/android/keystore.jks',
                keystorePassword: STORE_PASSWORD,
                keyAlias: KEY_ALIAS,
                keyPassword: KEY_PASSWORD,
                ...overrides
            }
        }
    };
}

/** Proyecto temporal con credenciales, keystore (falso) y huella esperada. */
function makeProject(t, { creds = credentials(), keystore = true, expected = FP_A, app = appJson() } = {}) {
    const root = tempDir(t);
    if (app !== null) {
        write(path.join(root, 'app.json'), app);
    }
    if (creds !== null) {
        write(path.join(root, 'credentials.json'), creds);
    }
    if (keystore) {
        write(path.join(root, 'credentials/android/keystore.jks'), 'keystore ficticio');
    }
    if (expected !== null) {
        write(path.join(root, 'signing.expected.json'), { android: { release: { sha256: expected } } });
    }
    return root;
}

/** JDK y Android SDK falsos (archivos vacíos) para que las herramientas "existan". */
function makeFakeToolchain(t) {
    const dir = tempDir(t, 'signing-tools-');
    const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
    for (const name of ['java', 'keytool', 'jarsigner']) {
        write(path.join(dir, 'jdk', 'bin', exe(name)), '');
    }
    write(path.join(dir, 'sdk', 'build-tools', '36.0.0', 'lib', 'apksigner.jar'), '');
    write(path.join(dir, 'sdk', 'build-tools', '37.0.0', 'lib', 'apksigner.jar'), '');
    write(path.join(dir, 'sdk', 'build-tools', '37.0.0', exe('aapt2')), '');
    write(path.join(dir, 'bundletool', 'bundletool.jar'), '');
    return {
        JAVA_HOME: path.join(dir, 'jdk'),
        ANDROID_HOME: path.join(dir, 'sdk'),
        [s.BUNDLETOOL_ENV]: path.join(dir, 'bundletool', 'bundletool.jar'),
        PATH: ''
    };
}

function apksignerOutput({ fingerprint = FP_A, dn = 'CN=Ficticio, O=Pruebas', verifies = true } = {}) {
    if (!verifies) {
        return 'DOES NOT VERIFY\nERROR: Missing META-INF/MANIFEST.MF\n';
    }
    return [
        'Verifies',
        'Verified using v1 scheme (JAR signing): false',
        'Verified using v2 scheme (APK Signature Scheme v2): true',
        'Verified using v3 scheme (APK Signature Scheme v3): true',
        'Number of signers: 1',
        `V2 Signer: certificate DN: ${dn}`,
        `V2 Signer: certificate SHA-256 digest: ${fingerprint.toLowerCase()}`,
        `V3 Signer: certificate DN: ${dn}`,
        `V3 Signer: certificate SHA-256 digest: ${fingerprint.toLowerCase()}`,
        ''
    ].join('\n');
}

function keytoolCertOutput({ fingerprint = FP_A, dn = 'CN=Ficticio, O=Pruebas', signer = true } = {}) {
    return [
        signer ? 'Signer #1:\n\nCertificate #1:' : `Alias name: ${KEY_ALIAS}\nCertificate[1]:`,
        `Owner: ${dn}`,
        `Issuer: ${dn}`,
        'Certificate fingerprints:',
        `\t SHA1: ${'11:'.repeat(19)}11`,
        `\t SHA256: ${s.formatFingerprint(fingerprint)}`,
        ''
    ].join('\n');
}

/**
 * Runner falso. `handlers` decide la respuesta según la herramienta y los
 * argumentos; `calls` registra cada llamada para revisar argumentos y entorno.
 */
function fakeRunner(handlers) {
    const calls = [];
    const runner = (command, args, opts) => {
        calls.push({ command, args, env: opts.env });
        const tool = path.basename(command).replace(/\.exe$/, '');
        const key = tool === 'java' ? (args.some((a) => /bundletool/i.test(a)) ? 'bundletool' : 'apksigner') : tool === 'keytool' ? `keytool:${args.find((a) => /^-(list|certreq|printcert)$/.test(a))}` : tool;
        const handler = handlers[key];
        assert.ok(handler, `llamada inesperada: ${key}`);
        return { status: 0, stdout: '', stderr: '', error: null, ...handler(args, opts) };
    };
    runner.calls = calls;
    return runner;
}

function runCli(argv, options) {
    const out = [];
    const err = [];
    const code = s.run(argv, {
        stdout: (line) => out.push(line),
        stderr: (line) => err.push(line),
        platform: process.platform,
        ...options
    });
    return { code, stdout: out.join('\n'), stderr: err.join('\n'), all: [...out, ...err].join('\n') };
}

function assertNoSecrets(text) {
    for (const secret of [STORE_PASSWORD, KEY_PASSWORD, KEY_ALIAS]) {
        assert.ok(!text.includes(secret), `la salida revela un valor sensible: ${secret}`);
    }
}

// Huellas ----------------------------------------------------------------------

test('normalizeFingerprint acepta formatos comunes y rechaza inválidos', () => {
    assert.equal(s.normalizeFingerprint(s.formatFingerprint(FP_A)), FP_A);
    assert.equal(s.normalizeFingerprint(FP_A.toLowerCase()), FP_A);
    assert.equal(s.normalizeFingerprint('AB:CD'), null);
    assert.equal(s.normalizeFingerprint('ZZ'.repeat(32)), null);
    assert.equal(s.normalizeFingerprint(undefined), null);
});

test('redact reemplaza secretos', () => {
    assert.equal(s.redact(`clave ${STORE_PASSWORD} fin`, [STORE_PASSWORD, '']), 'clave *** fin');
});

// Credenciales -----------------------------------------------------------------

test('configuración de firma válida', (t) => {
    const root = makeProject(t);
    const creds = s.loadCredentials(root);
    assert.equal(creds.keyAlias, KEY_ALIAS);
    assert.equal(creds.keystoreFile, path.join(root, 'credentials/android/keystore.jks'));
});

test('archivo de credenciales inexistente', (t) => {
    const root = makeProject(t, { creds: null });
    assert.throws(() => s.loadCredentials(root), (e) => e instanceof s.SigningError && /No existe credentials\.json/.test(e.message));
});

test('JSON inválido: el mensaje no incluye el contenido', (t) => {
    const root = makeProject(t, { creds: `{"android":{"keystore":{"keystorePassword":"${STORE_PASSWORD}"` });
    assert.throws(() => s.loadCredentials(root), (e) => {
        assert.match(e.message, /no es un JSON válido/);
        assertNoSecrets(e.message);
        return true;
    });
});

test('campos requeridos ausentes o vacíos', (t) => {
    const creds = credentials({ keyPassword: undefined, keyAlias: '   ' });
    delete creds.android.keystore.keyPassword;
    const root = makeProject(t, { creds });
    assert.throws(() => s.loadCredentials(root), (e) => {
        assert.match(e.message, /keyAlias, keyPassword/);
        assertNoSecrets(e.message);
        return true;
    });
});

test('sin objeto android.keystore', (t) => {
    const root = makeProject(t, { creds: { android: {} } });
    assert.throws(() => s.loadCredentials(root), /android\.keystore/);
});

test('keystore inexistente: el mensaje no revela la ruta', (t) => {
    const root = makeProject(t, { creds: credentials({ keystorePath: 'secreto/ruta-privada.jks' }), keystore: false });
    assert.throws(() => s.loadCredentials(root), (e) => {
        assert.match(e.message, /No existe el keystore/);
        assert.ok(!e.message.includes('ruta-privada'));
        return true;
    });
});

// Huella esperada --------------------------------------------------------------

test('huella esperada: prioridad --expected > variable > archivo', (t) => {
    const root = makeProject(t, { expected: FP_A });
    assert.deepEqual(s.loadExpected(root, { env: {} }), { sha256: FP_A, source: 'signing.expected.json' });
    assert.equal(s.loadExpected(root, { env: { [s.EXPECTED_ENV]: FP_B } }).sha256, FP_B);
    assert.equal(s.loadExpected(root, { env: { [s.EXPECTED_ENV]: FP_B }, cliValue: FP_A }).source, '--expected');
    assert.throws(() => s.loadExpected(root, { env: {}, cliValue: 'xyz' }), s.UsageError);
});

test('huella esperada: archivo ausente devuelve null; inválido falla', (t) => {
    assert.equal(s.loadExpected(makeProject(t, { expected: null }), { env: {} }), null);
    const root = makeProject(t, { expected: 'no-es-una-huella' });
    assert.throws(() => s.loadExpected(root, { env: {} }), s.SigningError);
});

// Herramientas -----------------------------------------------------------------

test('detecta herramientas en JAVA_HOME y la build-tools más nueva', (t) => {
    const env = makeFakeToolchain(t);
    const tools = s.resolveTools({ env, platform: process.platform, fsImpl: fs });
    assert.equal(tools.keytool.source, 'JAVA_HOME');
    assert.match(tools.apksigner.source, /37\.0\.0/);
});

test('herramientas no disponibles: check y verify fallan con código 1', (t) => {
    const root = makeProject(t);
    const env = { PATH: tempDir(t) };
    const runner = () => assert.fail('no debe ejecutar nada');

    const check = runCli(['check', '--root', root], { env, runner });
    assert.equal(check.code, s.EXIT_FAILURE);
    assert.match(check.stdout, /keytool\s+NO DISPONIBLE/);
    assert.match(check.stderr, /JAVA_HOME/);

    write(path.join(root, 'a.apk'), 'x');
    const verify = runCli(['verify-apk', 'a.apk', '--root', root], { env, runner });
    assert.equal(verify.code, s.EXIT_FAILURE);
    assert.match(verify.stderr, /apksigner/);
});

// check ------------------------------------------------------------------------

test('check válido: contraseñas solo en el entorno del proceso hijo', (t) => {
    const root = makeProject(t);
    const env = makeFakeToolchain(t);
    const runner = fakeRunner({
        'keytool:-list': () => ({ stdout: keytoolCertOutput({ signer: false }) }),
        'keytool:-certreq': () => ({ stdout: '-----BEGIN NEW CERTIFICATE REQUEST-----' })
    });
    const result = runCli(['check', '--root', root], { env, runner });
    assert.equal(result.code, s.EXIT_OK, result.all);
    assert.match(result.stdout, /coincide con la huella esperada/);
    assertNoSecrets(result.all);
    for (const call of runner.calls) {
        assert.ok(!call.args.includes(STORE_PASSWORD) && !call.args.includes(KEY_PASSWORD), 'contraseña en argumentos');
        assert.equal(call.env[s.STORE_PASS_ENV], STORE_PASSWORD);
    }
    const certreq = runner.calls.find((c) => c.args.includes('-certreq'));
    assert.equal(certreq.env[s.KEY_PASS_ENV], KEY_PASSWORD);
});

test('check: keystore con certificado diferente al esperado', (t) => {
    const root = makeProject(t, { expected: FP_B });
    const runner = fakeRunner({
        'keytool:-list': () => ({ stdout: keytoolCertOutput({ signer: false }) }),
        'keytool:-certreq': () => ({})
    });
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no coincide con la huella esperada/);
});

test('check: contraseña incorrecta se informa sin revelar secretos', (t) => {
    const root = makeProject(t);
    // Simula una herramienta que repite valores sensibles en su error.
    const runner = fakeRunner({
        'keytool:-list': () => ({ status: 1, stdout: `keytool error: password ${STORE_PASSWORD} for ${KEY_ALIAS} was incorrect` })
    });
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no pudo abrir el keystore/);
    assertNoSecrets(result.all);
});

test('check: contraseña de clave incorrecta', (t) => {
    const root = makeProject(t);
    const runner = fakeRunner({
        'keytool:-list': () => ({ stdout: keytoolCertOutput({ signer: false }) }),
        'keytool:-certreq': () => ({ status: 1, stdout: `keytool error: Cannot recover key ${KEY_PASSWORD}` })
    });
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /keyPassword/);
    assertNoSecrets(result.all);
});

test('check: sin huella esperada falla', (t) => {
    const root = makeProject(t, { expected: null });
    const runner = fakeRunner({
        'keytool:-list': () => ({ stdout: keytoolCertOutput({ signer: false }) }),
        'keytool:-certreq': () => ({})
    });
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /No hay huella esperada/);
});

// verify-apk -------------------------------------------------------------------

function apkProject(t, options) {
    const root = makeProject(t, options);
    write(path.join(root, 'android/app/build/outputs/apk/release/app-release.apk'), 'apk ficticio');
    return root;
}

test('verify-apk: certificado esperado coincidente', (t) => {
    const root = apkProject(t);
    const runner = fakeRunner({ apksigner: () => ({ stdout: apksignerOutput() }) });
    const result = runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_OK, result.all);
    assert.match(result.stdout, /v2, v3/);
    assert.match(result.stdout, /Firmantes: 1/);
});

test('verify-apk: certificado diferente al esperado', (t) => {
    const root = apkProject(t);
    const runner = fakeRunner({ apksigner: () => ({ stdout: apksignerOutput({ fingerprint: FP_B }) }) });
    const result = runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no coincide/);
});

test('verify-apk: --expected sustituye al archivo', (t) => {
    const root = apkProject(t, { expected: null });
    const runner = fakeRunner({ apksigner: () => ({ stdout: apksignerOutput({ fingerprint: FP_B }) }) });
    const result = runCli(['verify-apk', '--root', root, '--expected', s.formatFingerprint(FP_B)], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_OK, result.all);
});

test('verify-apk: artefacto sin firma válida', (t) => {
    const root = apkProject(t);
    const runner = fakeRunner({ apksigner: () => ({ status: 1, stdout: apksignerOutput({ verifies: false }) }) });
    const result = runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no pudo verificar/);
});

test('verify-apk: código 0 sin "Verifies" ni firmantes no se acepta', (t) => {
    const root = apkProject(t);
    const runner = fakeRunner({ apksigner: () => ({ status: 0, stdout: '' }) });
    assert.equal(runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner }).code, s.EXIT_FAILURE);

    const noSigners = fakeRunner({ apksigner: () => ({ status: 0, stdout: 'Verifies\nNumber of signers: 0\n' }) });
    assert.equal(runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner: noSigners }).code, s.EXIT_FAILURE);
});

test('verify-apk: certificado Debug se rechaza', (t) => {
    const root = apkProject(t);
    const runner = fakeRunner({ apksigner: () => ({ stdout: apksignerOutput({ dn: 'CN=Android Debug, O=Android, C=US' }) }) });
    const result = runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /certificado Debug/);
});

test('verify-apk: sin huella esperada falla aunque la firma sea válida', (t) => {
    const root = apkProject(t, { expected: null });
    const runner = fakeRunner({ apksigner: () => ({ stdout: apksignerOutput() }) });
    const result = runCli(['verify-apk', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /No hay huella esperada/);
});

test('verify-apk / verify-aab: artefacto inexistente', (t) => {
    const root = makeProject(t);
    const runner = () => assert.fail('no debe ejecutar nada');
    const env = makeFakeToolchain(t);
    const apk = runCli(['verify-apk', '--root', root], { env, runner });
    assert.equal(apk.code, s.EXIT_FAILURE);
    assert.match(apk.stderr, /No existe el artefacto/);
    const aab = runCli(['verify-aab', 'otro.aab', '--root', root], { env, runner });
    assert.equal(aab.code, s.EXIT_FAILURE);
    assert.match(aab.stderr, /otro\.aab/);
});

// verify-aab -------------------------------------------------------------------

function aabProject(t, options) {
    const root = makeProject(t, options);
    write(path.join(root, 'android/app/build/outputs/bundle/release/app-release.aab'), 'aab ficticio');
    return root;
}

const JARSIGNER_OK = '\njar verified.\n\nWarning:\nThis jar contains entries whose signer certificate is self-signed.\n';

test('verify-aab: certificado esperado coincidente', (t) => {
    const root = aabProject(t);
    const runner = fakeRunner({
        jarsigner: () => ({ stdout: JARSIGNER_OK }),
        'keytool:-printcert': () => ({ stdout: keytoolCertOutput() })
    });
    const result = runCli(['verify-aab', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_OK, result.all);
});

test('verify-aab: "jar is unsigned" con código 0 se rechaza', (t) => {
    const root = aabProject(t);
    const runner = fakeRunner({ jarsigner: () => ({ status: 0, stdout: '\njar is unsigned.\n' }) });
    const result = runCli(['verify-aab', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no pudo verificar/);
});

test('verify-aab: entradas sin firmar se rechazan', (t) => {
    const root = aabProject(t);
    const runner = fakeRunner({
        jarsigner: () => ({ stdout: `${JARSIGNER_OK}This jar contains unsigned entries which have not been integrity-checked.\n` })
    });
    assert.equal(runCli(['verify-aab', '--root', root], { env: makeFakeToolchain(t), runner }).code, s.EXIT_FAILURE);
});

test('verify-aab: certificado diferente al esperado', (t) => {
    const root = aabProject(t);
    const runner = fakeRunner({
        jarsigner: () => ({ stdout: JARSIGNER_OK }),
        'keytool:-printcert': () => ({ stdout: keytoolCertOutput({ fingerprint: FP_B }) })
    });
    const result = runCli(['verify-aab', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no coincide/);
});

test('verify-aab: herramienta que no se puede ejecutar', (t) => {
    const root = aabProject(t);
    const runner = () => ({ status: null, stdout: '', stderr: '', error: 'ENOENT' });
    const result = runCli(['verify-aab', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /No se pudo ejecutar jarsigner/);
});

// Argumentos y códigos de salida del proceso ----------------------------------

test('parseArgs: errores de uso', () => {
    assert.throws(() => s.parseArgs([]), s.UsageError);
    assert.throws(() => s.parseArgs(['desconocido']), s.UsageError);
    assert.throws(() => s.parseArgs(['check', 'extra']), s.UsageError);
    assert.throws(() => s.parseArgs(['verify-apk', '--expected']), s.UsageError);
    assert.throws(() => s.parseArgs(['check'], { npm_config_expected: 'x' }), /después de "--"/);
    assert.equal(s.parseArgs(['verify-apk', 'a.apk', '--expected=AA']).expected, 'AA');
});

test('propagación de códigos de salida del proceso (0, 1, 2)', (t) => {
    const root = makeProject(t);
    const env = { ...process.env, PATH: process.env.PATH || '' };
    const runNode = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env });
    assert.equal(runNode(['--help']).status, s.EXIT_OK);
    assert.equal(runNode(['comando-falso']).status, s.EXIT_USAGE);
    assert.equal(runNode(['verify-apk', 'no-es-apk.txt', '--root', root]).status, s.EXIT_USAGE);
    const missing = runNode(['verify-apk', 'no-existe.apk', '--root', root]);
    assert.equal(missing.status, s.EXIT_FAILURE);
    assert.match(missing.stderr, /No existe el artefacto/);
});

// Integración con el JDK real (datos ficticios) -------------------------------

const realTools = s.resolveTools({ env: process.env, platform: process.platform, fsImpl: fs });
const hasJdk = Boolean(realTools.keytool && realTools.jarsigner);
const jarTool = realTools.keytool && path.join(path.dirname(realTools.keytool.path), path.basename(realTools.keytool.path).replace('keytool', 'jar'));

test('integración JDK: keystore ficticio, check y verify-aab reales', { skip: !hasJdk && 'JDK no disponible' }, (t) => {
    const root = makeProject(t, { expected: null });
    const keystore = path.join(root, 'credentials/android/keystore.jks');
    fs.rmSync(keystore);
    const secretEnv = { ...process.env, T_STORE: STORE_PASSWORD, T_KEY: KEY_PASSWORD };
    const exec = (tool, args) => {
        const r = spawnSync(tool, args, { encoding: 'utf8', env: secretEnv });
        assert.equal(r.status, 0, `${path.basename(tool)} falló: ${r.stderr}${r.stdout}`);
        return r.stdout;
    };

    exec(realTools.keytool.path, ['-genkeypair', '-storetype', 'JKS', '-keystore', keystore, '-alias', KEY_ALIAS,
        '-keyalg', 'RSA', '-keysize', '2048', '-validity', '2', '-dname', 'CN=Pruebas Ficticias',
        '-storepass:env', 'T_STORE', '-keypass:env', 'T_KEY']);
    // Huella esperada obtenida del keystore de prueba, no del artefacto.
    const listing = exec(realTools.keytool.path, ['-J-Duser.language=en', '-list', '-v', '-keystore', keystore,
        '-alias', KEY_ALIAS, '-storepass:env', 'T_STORE']);
    const expected = s.parseKeytoolCertificates(listing)[0].sha256;
    write(path.join(root, 'signing.expected.json'), { android: { release: { sha256: expected } } });

    const env = { ...process.env, APKSIGNER_JAR: realTools.apksigner ? realTools.apksigner.path : '' };
    if (realTools.apksigner && realTools.java) {
        const check = runCli(['check', '--root', root], { env });
        assert.equal(check.code, s.EXIT_OK, check.all);
        assertNoSecrets(check.all);
    }

    // Contraseña incorrecta: falla sin revelar la contraseña.
    write(path.join(root, 'credentials.json'), credentials({ keystorePassword: 'Otra-Ficticia-0000' }));
    const wrong = runCli(['check', '--root', root], { env });
    assert.equal(wrong.code, s.EXIT_FAILURE);
    assert.ok(!wrong.all.includes('Otra-Ficticia-0000'));
    assertNoSecrets(wrong.all);

    // Archivo firmado con jarsigner (simula un AAB).
    if (!fs.existsSync(jarTool)) {
        t.diagnostic('herramienta jar no disponible: se omite verify-aab real');
        return;
    }
    const content = path.join(root, 'contenido');
    write(path.join(content, 'datos.txt'), 'contenido ficticio');
    const unsigned = path.join(root, 'sin-firma.aab');
    exec(jarTool, ['cf', unsigned, '-C', content, '.']);
    const signed = path.join(root, 'firmado.aab');
    exec(realTools.jarsigner.path, ['-keystore', keystore, '-storepass:env', 'T_STORE', '-keypass:env', 'T_KEY',
        '-signedjar', signed, unsigned, KEY_ALIAS]);

    const ok = runCli(['verify-aab', 'firmado.aab', '--root', root], { env });
    assert.equal(ok.code, s.EXIT_OK, ok.all);

    const other = runCli(['verify-aab', 'firmado.aab', '--root', root, '--expected', FP_B], { env });
    assert.equal(other.code, s.EXIT_FAILURE);

    const noSig = runCli(['verify-aab', 'sin-firma.aab', '--root', root], { env });
    assert.equal(noSig.code, s.EXIT_FAILURE);

    // APK sin firma con apksigner real.
    if (realTools.apksigner && realTools.java) {
        fs.copyFileSync(unsigned, path.join(root, 'sin-firma.apk'));
        const apk = runCli(['verify-apk', 'sin-firma.apk', '--root', root], { env });
        assert.equal(apk.code, s.EXIT_FAILURE);
        assert.match(apk.stderr, /no pudo verificar/);
    }
});

// Modo estricto (--current): identidad y versión -------------------------------

function aaptOutput({ applicationId = APP_ID, versionName = '1.0.2', versionCode = '3' } = {}) {
    return [
        `package: name='${applicationId}' versionCode='${versionCode}' versionName='${versionName}' ` +
            "platformBuildVersionName='17' platformBuildVersionCode='37' compileSdkVersion='37'",
        "minSdkVersion:'24'",
        "targetSdkVersion:'36'",
        ''
    ].join('\n');
}

function bundletoolManifest({ applicationId = APP_ID, versionName = '1.0.2', versionCode = '3' } = {}) {
    return [
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" android:compileSdkVersion="37" ' +
            `android:versionCode="${versionCode}" android:versionName="${versionName}" package="${applicationId}" ` +
            'platformBuildVersionCode="37">',
        '  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>',
        '</manifest>',
        ''
    ].join('\n');
}

/** Runner de un APK bien firmado con la identidad indicada. */
function apkRunner(identity, extra = {}) {
    return fakeRunner({
        apksigner: () => ({ stdout: apksignerOutput() }),
        aapt2: () => ({ stdout: aaptOutput(identity) }),
        ...extra
    });
}

/** Runner de un AAB bien firmado con la identidad indicada. */
function aabRunner(identity, extra = {}) {
    return fakeRunner({
        jarsigner: () => ({ stdout: JARSIGNER_OK }),
        'keytool:-printcert': () => ({ stdout: keytoolCertOutput() }),
        bundletool: () => ({ stdout: bundletoolManifest(identity) }),
        ...extra
    });
}

test('loadAppIdentity: lee app.json y rechaza valores inválidos', (t) => {
    const root = makeProject(t);
    assert.deepEqual(s.loadAppIdentity(root), {
        applicationId: APP_ID, versionName: '1.0.2', versionCode: '3', source: 'app.json'
    });
    const bad = makeProject(t, { app: { expo: { version: '', android: { package: 'sin-puntos', versionCode: 0 } } } });
    assert.throws(() => s.loadAppIdentity(bad),
        /expo\.android\.package, expo\.version, expo\.android\.versionCode/);
    assert.throws(() => s.loadAppIdentity(makeProject(t, { app: null })), s.SigningError);
});

test('parseAaptBadging / parseBundletoolManifest: salidas completas', () => {
    assert.deepEqual(s.parseAaptBadging(aaptOutput()).identity,
        { applicationId: APP_ID, versionName: '1.0.2', versionCode: '3' });
    assert.deepEqual(s.parseBundletoolManifest(bundletoolManifest({ versionName: '1.0.2 &amp; beta' })).identity,
        { applicationId: APP_ID, versionName: '1.0.2 & beta', versionCode: '3' });
});

test('parseAaptBadging / parseBundletoolManifest: salidas incompletas o ambiguas', () => {
    assert.equal(s.parseAaptBadging('').identity, null);
    assert.equal(s.parseAaptBadging(`package: name='${APP_ID}' versionCode='3'\n`).identity, null);
    assert.equal(s.parseAaptBadging(`${aaptOutput()}${aaptOutput()}`).identity, null);
    assert.equal(s.parseAaptBadging(`package: name='${APP_ID}' name='otro' versionCode='3' versionName='1'\n`).identity, null);
    assert.equal(s.parseBundletoolManifest('').identity, null);
    assert.equal(s.parseBundletoolManifest(`<manifest package="${APP_ID}" android:versionCode="3">`).identity, null);
    assert.equal(s.parseBundletoolManifest(`${bundletoolManifest()}${bundletoolManifest()}`).identity, null);
});

test('verify-apk --current: Application ID, Version Name y Version Code correctos', (t) => {
    const root = apkProject(t);
    const runner = apkRunner();
    const result = runCli(['verify-apk', '--current', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_OK, result.all);
    assert.match(result.stdout, /Modo: estricto/);
    assert.match(result.stdout, /Identidad del artefacto: com\.ejemplo\.ficticia 1\.0\.2 \(3\)/);
    assert.ok(runner.calls.some((c) => c.args.includes('badging')), 'debe consultar aapt2');
});

test('verify-apk --current: Application ID incorrecto', (t) => {
    const root = apkProject(t);
    const runner = apkRunner({ applicationId: 'com.otra.app' });
    const result = runCli(['verify-apk', '--current', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /Application ID del artefacto \(com\.otra\.app\) no coincide/);
});

test('verify-apk --current: Version Name incorrecto', (t) => {
    const root = apkProject(t);
    const runner = apkRunner({ versionName: '1.0.1' });
    const result = runCli(['verify-apk', '--current', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /Version Name del artefacto \(1\.0\.1\) no coincide con app\.json \(1\.0\.2\)/);
    assert.doesNotMatch(result.stderr, /Version Code/);
});

test('verify-apk --current: Version Code incorrecto', (t) => {
    const root = apkProject(t);
    const runner = apkRunner({ versionCode: '2' });
    const result = runCli(['verify-apk', '--current', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /Version Code del artefacto \(2\) no coincide con app\.json \(3\)/);
    assert.doesNotMatch(result.stderr, /Version Name/);
});

test('artefacto histórico bien firmado: normal lo acepta, --current lo rechaza (APK)', (t) => {
    const root = apkProject(t);
    const env = makeFakeToolchain(t);
    const historic = { versionName: '1.0.1', versionCode: '2' };

    const normalRunner = apkRunner(historic, { aapt2: () => assert.fail('el modo normal no consulta la versión') });
    const normal = runCli(['verify-apk', '--root', root], { env, runner: normalRunner });
    assert.equal(normal.code, s.EXIT_OK, normal.all);
    assert.match(normal.stdout, /Modo: firma/);
    assert.match(normal.stdout, /la versión no se comprobó/);

    const strict = runCli(['verify-apk', '--current', '--root', root], { env, runner: apkRunner(historic) });
    assert.equal(strict.code, s.EXIT_FAILURE);
    assert.match(strict.stderr, /Version Name/);
    assert.match(strict.stderr, /Version Code/);
});

test('artefacto histórico bien firmado: normal lo acepta, --current lo rechaza (AAB)', (t) => {
    const root = aabProject(t);
    const env = makeFakeToolchain(t);
    const historic = { versionName: '1.0.1', versionCode: '2' };

    const normal = runCli(['verify-aab', '--root', root],
        { env, runner: aabRunner(historic, { bundletool: () => assert.fail('el modo normal no usa bundletool') }) });
    assert.equal(normal.code, s.EXIT_OK, normal.all);

    const strict = runCli(['verify-aab', '--current', '--root', root], { env, runner: aabRunner(historic) });
    assert.equal(strict.code, s.EXIT_FAILURE);
    assert.match(strict.stderr, /Version Code del artefacto \(2\)/);
});

test('verify-aab --current: identidad correcta e incorrecta', (t) => {
    const root = aabProject(t);
    const env = makeFakeToolchain(t);
    const ok = runCli(['verify-aab', '--current', '--root', root], { env, runner: aabRunner() });
    assert.equal(ok.code, s.EXIT_OK, ok.all);

    const wrongId = runCli(['verify-aab', '--current', '--root', root],
        { env, runner: aabRunner({ applicationId: 'com.otra.app' }) });
    assert.equal(wrongId.code, s.EXIT_FAILURE);
    assert.match(wrongId.stderr, /Application ID/);
});

test('--current: una firma inválida falla aunque la versión sea la actual', (t) => {
    const root = apkProject(t);
    const runner = apkRunner({}, { apksigner: () => ({ stdout: apksignerOutput({ fingerprint: FP_B }) }) });
    const result = runCli(['verify-apk', '--current', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /no coincide con la huella esperada/);
});

test('--current: herramientas de identidad ausentes o salida incompleta', (t) => {
    const root = aabProject(t);
    const env = makeFakeToolchain(t);
    const noBundletool = { ...env, [s.BUNDLETOOL_ENV]: '' };
    const missing = runCli(['verify-aab', '--current', '--root', root],
        { env: noBundletool, runner: () => assert.fail('no debe ejecutar nada') });
    assert.equal(missing.code, s.EXIT_FAILURE);
    assert.match(missing.stderr, /bundletool.*BUNDLETOOL_JAR/s);

    // --bundletool (configuración explícita) sustituye a la variable.
    const withOption = runCli(['verify-aab', '--current', '--bundletool', env[s.BUNDLETOOL_ENV], '--root', root],
        { env: noBundletool, runner: aabRunner() });
    assert.equal(withOption.code, s.EXIT_OK, withOption.all);

    const incomplete = runCli(['verify-aab', '--current', '--root', root],
        { env, runner: aabRunner({}, { bundletool: () => ({ stdout: `<manifest package="${APP_ID}">` }) }) });
    assert.equal(incomplete.code, s.EXIT_FAILURE);
    assert.match(incomplete.stderr, /manifiesto incompleto/);

    const apkRoot = apkProject(t);
    const aaptFails = runCli(['verify-apk', '--current', '--root', apkRoot],
        { env, runner: apkRunner({}, { aapt2: () => ({ status: 1, stderr: 'ERROR: dump failed' }) }) });
    assert.equal(aaptFails.code, s.EXIT_FAILURE);
    assert.match(aaptFails.stderr, /aapt2 no pudo leer/);
});

test('parseArgs: --current solo con verify-apk / verify-aab y protegido de npm', () => {
    assert.equal(s.parseArgs(['verify-apk', '--current']).current, true);
    assert.equal(s.parseArgs(['verify-aab']).current, false);
    assert.equal(s.parseArgs(['verify-aab', '--bundletool=b.jar']).bundletool, 'b.jar');
    assert.throws(() => s.parseArgs(['check', '--current']), /--current solo/);
    assert.throws(() => s.parseArgs(['fingerprint', 'a.apk', '--current']), /--current solo/);
    assert.throws(() => s.parseArgs(['verify-apk'], { npm_config_current: 'true' }), /después de "--"/);
    assert.throws(() => s.parseArgs(['verify-aab', '--bundletool']), s.UsageError);
});

// Firmantes adicionales, inesperados y salidas incompletas --------------------

test('apksigner: firmantes adicionales o inconsistentes se rechazan', (t) => {
    const root = apkProject(t);
    const env = makeFakeToolchain(t);
    const verify = (stdout) => runCli(['verify-apk', '--root', root], { env, runner: fakeRunner({ apksigner: () => ({ stdout }) }) });

    // Dos firmantes declarados, aunque uno sea el esperado.
    const two = verify([
        'Verifies', 'Verified using v2 scheme (APK Signature Scheme v2): true', 'Number of signers: 2',
        'V2 Signer #1: certificate DN: CN=Ficticio', `V2 Signer #1: certificate SHA-256 digest: ${FP_A.toLowerCase()}`,
        'V2 Signer #2: certificate DN: CN=Otro', `V2 Signer #2: certificate SHA-256 digest: ${FP_B.toLowerCase()}`, ''
    ].join('\n'));
    assert.equal(two.code, s.EXIT_FAILURE);
    assert.match(two.stderr, /2 firmantes/);
    assert.match(two.stderr, /firmantes desconocidos: 1/);

    // Un firmante declarado pero dos certificados distintos: salida inconsistente.
    const inconsistent = verify(apksignerOutput().replace(
        `V3 Signer: certificate SHA-256 digest: ${FP_A.toLowerCase()}`,
        `V3 Signer: certificate SHA-256 digest: ${FP_C.toLowerCase()}`));
    assert.equal(inconsistent.code, s.EXIT_FAILURE);
    assert.match(inconsistent.stderr, /declara 1 firmante/);

    // Certificado Source Stamp desconocido.
    const stamp = verify(`${apksignerOutput()}Source Stamp Signer: certificate DN: CN=Stamp\n` +
        `Source Stamp Signer: certificate SHA-256 digest: ${FP_B.toLowerCase()}\n`);
    assert.equal(stamp.code, s.EXIT_FAILURE);
    assert.match(stamp.stderr, /Source Stamp/);
});

test('apksigner: salidas incompletas o ambiguas se rechazan', (t) => {
    const root = apkProject(t);
    const env = makeFakeToolchain(t);
    const verify = (stdout) => runCli(['verify-apk', '--root', root], { env, runner: fakeRunner({ apksigner: () => ({ stdout }) }) });

    const noDigest = verify(apksignerOutput().split('\n').filter((l) => !l.startsWith('V3 Signer: certificate SHA-256')).join('\n'));
    assert.equal(noDigest.code, s.EXIT_FAILURE);
    assert.match(noDigest.stderr, /incompletos o repetidos para "V3 Signer"/);

    const noCount = verify(apksignerOutput().replace('Number of signers: 1\n', ''));
    assert.equal(noCount.code, s.EXIT_FAILURE);

    const twoCounts = verify(apksignerOutput().replace('Number of signers: 1\n', 'Number of signers: 1\nNumber of signers: 1\n'));
    assert.equal(twoCounts.code, s.EXIT_FAILURE);
    assert.match(twoCounts.stderr, /número de firmantes/);

    const noCerts = verify('Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\nNumber of signers: 1\n');
    assert.equal(noCerts.code, s.EXIT_FAILURE);
    assert.match(noCerts.stderr, /ningún certificado/);

    const withError = verify(`${apksignerOutput()}ERROR: JAR signer CERT.RSA: digest mismatch\n`);
    assert.equal(withError.code, s.EXIT_FAILURE);
});

test('keytool -printcert: intermedios y sello de tiempo no se confunden con firmantes', () => {
    const chain = [
        'Signer #1:', '', 'Certificate #1:', 'Owner: CN=Firmante', 'Issuer: CN=Intermedio',
        'Certificate fingerprints:', `\t SHA256: ${s.formatFingerprint(FP_A)}`, '',
        'Certificate #2:', 'Owner: CN=Intermedio', 'Issuer: CN=Raiz',
        'Certificate fingerprints:', `\t SHA256: ${s.formatFingerprint(FP_B)}`, '',
        'Timestamp:', '', 'Certificate #1:', 'Owner: CN=TSA', 'Issuer: CN=TSA',
        'Certificate fingerprints:', `\t SHA256: ${s.formatFingerprint(FP_C)}`, ''
    ].join('\n');
    const parsed = s.parseJarSigners(chain);
    assert.deepEqual(parsed.problems, []);
    assert.equal(parsed.signers.length, 1);
    assert.equal(parsed.signers[0].sha256, FP_A);
    assert.equal(parsed.signers[0].chainLength, 2);

    // Un intermedio con la huella esperada no hace válido a un firmante desconocido.
    const leafUnknown = chain.replace(s.formatFingerprint(FP_A), s.formatFingerprint(FP_C))
        .replace(`\t SHA256: ${s.formatFingerprint(FP_B)}`, `\t SHA256: ${s.formatFingerprint(FP_A)}`);
    const errors = s.evaluateSigners({ fingerprints: [s.parseJarSigners(leafUnknown).signers[0].sha256], dns: [], signerCount: 1 },
        { sha256: FP_A, source: 'prueba' });
    assert.match(errors.join('\n'), /no coincide/);

    // Keystore: Certificate[1] es la clave; Certificate[2] es un intermedio.
    const entry = [
        `Alias name: ${KEY_ALIAS}`, 'Entry type: PrivateKeyEntry', 'Certificate chain length: 2', 'Certificate[1]:',
        'Owner: CN=Clave', `\t SHA256: ${s.formatFingerprint(FP_A)}`, 'Certificate[2]:', 'Owner: CN=CA',
        `\t SHA256: ${s.formatFingerprint(FP_B)}`, ''
    ].join('\n');
    assert.equal(s.parseKeystoreEntry(entry).sha256, FP_A);
    assert.equal(s.parseKeystoreEntry(entry.replace('Certificate[1]:', '')), null);
});

test('verify-aab: firmantes adicionales, sin firma o salidas incompletas se rechazan', (t) => {
    const root = aabProject(t);
    const env = makeFakeToolchain(t);
    const verify = (printcert, jarsigner = JARSIGNER_OK) => runCli(['verify-aab', '--root', root], {
        env,
        runner: fakeRunner({ jarsigner: () => ({ stdout: jarsigner }), 'keytool:-printcert': () => ({ stdout: printcert }) })
    });

    const second = keytoolCertOutput().replace('Signer #1:', 'Signer #2:');
    const extra = verify(`${keytoolCertOutput()}\n${second}`);
    assert.equal(extra.code, s.EXIT_FAILURE);
    assert.match(extra.stderr, /2 firmantes/);

    const extraUnknown = verify(`${keytoolCertOutput()}\n${keytoolCertOutput({ fingerprint: FP_B }).replace('Signer #1:', 'Signer #2:')}`);
    assert.equal(extraUnknown.code, s.EXIT_FAILURE);
    assert.match(extraUnknown.stderr, /firmantes desconocidos: 1/);

    const notSigned = verify('Not a signed jar file\n');
    assert.equal(notSigned.code, s.EXIT_FAILURE);
    assert.match(notSigned.stderr, /ningún certificado/);

    const noSha = verify(keytoolCertOutput().split('\n').filter((l) => !l.includes('SHA256')).join('\n'));
    assert.equal(noSha.code, s.EXIT_FAILURE);
    assert.match(noSha.stderr, /datos incompletos del firmante #1/);

    const noHeader = verify(keytoolCertOutput().replace('Signer #1:', ''));
    assert.equal(noHeader.code, s.EXIT_FAILURE);
    assert.match(noHeader.stderr, /sin el bloque "Signer #n"/);

    const exception = verify(keytoolCertOutput(), `${JARSIGNER_OK}jarsigner: java.lang.SecurityException: invalid SHA-256 signature file digest\n`);
    assert.equal(exception.code, s.EXIT_FAILURE);
    assert.match(exception.stderr, /no pudo verificar/);

    const twice = verify(keytoolCertOutput(), `${JARSIGNER_OK}${JARSIGNER_OK}`);
    assert.equal(twice.code, s.EXIT_FAILURE);
});

// Protección de información sensible -------------------------------------------

test('check: errores externos no revelan la ruta del keystore (ni con otra capitalización o /)', (t) => {
    const root = makeProject(t, { creds: credentials({ keystorePath: 'credentials/android/ruta-privada.jks' }), keystore: false });
    write(path.join(root, 'credentials/android/ruta-privada.jks'), 'keystore ficticio');
    const absolute = path.join(root, 'credentials/android/ruta-privada.jks');
    const runner = fakeRunner({
        'keytool:-list': () => ({
            status: 1,
            stderr: `keytool error: java.io.IOException: Invalid keystore format in ${absolute.toUpperCase().split('\\').join('/')} ` +
                `(credentials/android/ruta-privada.jks, ${KEY_ALIAS})`
        })
    });
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /Detalle: keytool error/);
    assert.ok(!/ruta-privada/i.test(result.all), result.all);
    assertNoSecrets(result.all);
});

test('errores inesperados y de ejecución no revelan secretos ni rutas', (t) => {
    const root = makeProject(t);
    const env = makeFakeToolchain(t);
    // Una excepción inesperada con la contraseña en el mensaje se relanza sin ella.
    const throwing = () => {
        throw new Error(`fallo con ${STORE_PASSWORD} y ${KEY_ALIAS}`);
    };
    assert.throws(() => runCli(['check', '--root', root], { env, runner: throwing }), (error) => {
        assertNoSecrets(`${error.message}\n${error.stack}`);
        assert.match(error.message, /fallo con \*\*\*/);
        return true;
    });

    // El mensaje de Node al no poder ejecutar incluye rutas: solo se muestra un código.
    const spawnFail = () => ({ status: null, stdout: '', stderr: '', error: `spawnSync ${root} EACCES` });
    const result = runCli(['check', '--root', root], { env, runner: spawnFail });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /No se pudo ejecutar keytool \(error\)/);
    assert.ok(!result.all.includes(root));
});

test('credentials.json: ningún mensaje reproduce su contenido', (t) => {
    const content = { android: { keystore: { keystorePath: 'credentials/x.jks', keystorePassword: STORE_PASSWORD, keyAlias: KEY_ALIAS } } };
    const root = makeProject(t, { creds: content, keystore: false });
    const runner = () => assert.fail('no debe ejecutar nada');
    const result = runCli(['check', '--root', root], { env: makeFakeToolchain(t), runner });
    assert.equal(result.code, s.EXIT_FAILURE);
    assert.match(result.stderr, /keyPassword/);
    assertNoSecrets(result.all);
    assert.ok(!result.all.includes('credentials/x.jks'));
    assert.equal(s.redact('RUTA C:\\A\\B.JKS y c:/a/b.jks', s.credentialSecrets({ keystoreFile: 'C:\\a\\b.jks' })), 'RUTA *** y ***');
});
