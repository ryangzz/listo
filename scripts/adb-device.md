# Administrador ADB (V2)

`scripts/adb-device.cjs` elige de forma segura el dispositivo Android físico sobre el que se ejecutan los comandos `adb` y les reenvía los argumentos (`adb -s <serial> ...`). Es una herramienta genérica: solo usa módulos nativos de Node.js y no contiene identificadores de apps, números de serie ni rutas del equipo. Los identificadores de la app se pasan desde `package.json`.

Para llevarlo a otro proyecto, copia `adb-device.cjs`, `adb-device.test.cjs` y esta guía, agrega `/.adb-device.json` a `.gitignore` y a `.easignore` y ajusta los scripts de `package.json`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run android:select` | Elige el dispositivo y guarda la selección en `.adb-device.json` |
| `npm run android:current` | Muestra la selección guardada y si está disponible |
| `npm run android:reset` | Borra la selección (también sirve para recuperar un `.adb-device.json` dañado) |
| `npm run android:diagnose` | Diagnóstico: conexiones, estados (`device`, `offline`, `unauthorized`...), agrupación y selección |
| `npm run android:info` | Información de la app **Release** instalada (versión, versionCode, SDK, fechas, PID) |
| `npm run dev:info` | Información de la app **Development** (identificador terminado en `.dev`) |
| `npm run android:logs` | Logs en tiempo real, sin tiempo límite, hasta Ctrl+C |
| `npm run android:logs:crash` | Consulta puntual del buffer `crash` (`logcat -d -b crash`) |
| `npm run android:logs:clear` | Limpia los buffers `main`, `system`, `crash`, `events` y `radio` |
| `npm run test:adb` | Pruebas automáticas (no requieren teléfono) |

Filtros: todo lo que va después de `--` se pasa a `logcat`:

```bash
npm run android:logs -- ReactNativeJS:V AndroidRuntime:E *:S
npm run android:logs -- --pid=<PID que muestra android:info>
```

## Privacidad de los logs

`logcat`, incluido el buffer `crash`, contiene registros de **todas** las apps y servicios del teléfono, no solo de este proyecto. Pueden aparecer cuentas, URLs, nombres de archivos u otros datos personales. Revisa y recorta la salida antes de compartirla. Filtra por PID o etiqueta cuando sea posible.

`android:logs:clear` borra los registros de todo el dispositivo, no solo los de la app. Ninguna prueba lo ejecuta automáticamente.

## Reglas de selección

- Solo las conexiones en estado `device` son destinos válidos. Las que están `offline`, `unauthorized`, etc. se muestran con una recomendación, pero nunca reciben instalaciones ni comandos.
- Las conexiones USB y Wi-Fi del mismo teléfono se agrupan por serial físico. Si hay USB, se usa USB.
- Si el dispositivo guardado no está disponible, el comando falla. **Nunca** se cambia a otro dispositivo.
- Si `.adb-device.json` contiene JSON inválido o una estructura incorrecta, el comando falla con instrucciones (`npm run android:reset`). El archivo no se borra automáticamente.

## Tiempos límite

| Comando | Límite |
|---|---|
| `install`, `install-multiple`, `install-multi-package` | 600 s |
| `logcat` continuo (también `shell logcat` / `exec-out logcat`) | Sin límite (Ctrl+C) |
| `logcat` puntual: `-d`, `-c`/`--clear`, `-t`, `-g`, `-G`, `-S`, `-L`, `-p`, `-P`, `-h` | 30 s |
| Cualquier otro | 30 s |

Al presionar Ctrl+C, el administrador espera hasta 2 s a que `adb` termine por su cuenta. Si no termina, cierra solo ese proceso cliente. Nunca cierra su árbol de procesos ni ejecuta `adb kill-server`, para no detener el servidor ADB global. Al interrumpir sale con el código 130.
