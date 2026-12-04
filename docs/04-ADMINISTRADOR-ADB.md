# 04 — Administrador ADB (`scripts/adb-device.cjs`)

Referencia técnica completa: [scripts/adb-device.md](../scripts/adb-device.md). Pruebas: `scripts/adb-device.test.cjs` (20 pruebas, `npm run test:adb`, no requieren teléfono).

## Propósito

Con varios dispositivos o conexiones (USB y Wi-Fi del mismo teléfono), `adb install` sin `-s` falla o, peor, instala en el equipo equivocado. El administrador:

1. Elige **un** dispositivo físico y guarda la elección en `.adb-device.json` (local, excluido de Git y de EAS).
2. Reenvía cualquier comando: `node scripts/adb-device.cjs <args>` ejecuta `adb -s <serial> <args>`.
3. Aplica tiempos límite y mensajes de diagnóstico en español.

Es genérico (solo módulos nativos de Node.js): no contiene Application IDs ni seriales; se los pasan los scripts de `package.json`.

## Selección de dispositivos

```powershell
npm run android:select     # elige (pregunta si hay varios) y guarda
npm run android:current    # muestra la selección y si está disponible
npm run android:reset      # borra la selección
npm run android:devices    # adb devices -l (lista cruda, sin el administrador)
```

`.adb-device.json` guarda el serial **físico**, el modelo y la fecha de selección. No guarda el identificador de conexión, porque cambia (por ejemplo, el puerto de Wi-Fi).

## Identificación física

- **USB**: el identificador ADB ya es el serial físico.
- **Wi-Fi (mDNS)**: se deduce del nombre `adb-<serial>-<id>._adb-tls-connect._tcp`.
- **Wi-Fi (`IP:puerto`)**: se consulta `getprop ro.serialno` al dispositivo (límite de 3 s).

Así, las conexiones USB y Wi-Fi del **mismo** teléfono se agrupan como un solo dispositivo.

## Preferencia USB y conexión inalámbrica

- Prioridad dentro de un dispositivo: **USB > Wi-Fi > emulador**.
- La conexión inalámbrica se admite (Depuración inalámbrica + `adb pair` / `adb connect`), pero el flujo del laboratorio usa USB: es más estable y lo exige `dev:reverse` para Metro.
- Si el dispositivo guardado no está disponible, el comando **falla**; nunca cambia a otro dispositivo por su cuenta.

## Diagnóstico

```powershell
npm run android:diagnose
```

Muestra todas las conexiones con su estado (`device`, `offline`, `unauthorized`, `authorizing`, `connecting`, `no permissions`...), la agrupación por dispositivo físico y la selección guardada. Solo el estado `device` recibe comandos; los demás se muestran con una recomendación concreta (aceptar el diálogo de depuración, reconectar el cable, `adb reconnect offline`...).

## Instalación

| Script | Qué instala | Validación previa |
|---|---|---|
| `npm run dev:install` | `app-debug.apk` (Development) | — |
| `npm run android:install` | `app-release.apk` (Release) | `signing:verify:apk:current` (firma, Application ID y versión actuales) |

Ambos usan `install -r` (reemplaza conservando datos). El administrador **nunca** desinstala.

## Información de aplicaciones

```powershell
npm run android:info       # Release: com.tvcenlinea.LISTO
npm run dev:info           # Development: com.tvcenlinea.LISTO.dev
```

Muestra Version Name, Version Code, SDK mínimo/objetivo, fechas de instalación y actualización, y PID si está en ejecución. Útil para confirmar **qué** quedó instalado después de una instalación cruzada.

## Logs

| Script | Comportamiento |
|---|---|
| `android:logs` | `logcat -v threadtime` continuo, sin tiempo límite, hasta Ctrl+C. Acepta filtros después de `--`. |
| `android:logs:crash` | Lectura puntual del buffer `crash`. |
| `android:logs:clear` | Limpia los buffers `main`, `system`, `crash`, `events` y `radio` **de todo el teléfono**. |

Privacidad: `logcat` incluye registros de todas las apps y servicios (cuentas, URLs, nombres de archivos). Filtra por PID o etiqueta y revisa antes de compartir.

## Manejo de errores y tiempos límite

| Comando | Límite |
|---|---|
| `install`, `install-multiple`, `install-multi-package` | 600 s |
| `logcat` continuo | Sin límite |
| `logcat` puntual (`-d`, `-c`, `-t`...) y cualquier otro | 30 s |
| `adb devices` interno | 10 s |

- Si se supera el límite, el comando falla con un mensaje explícito (ver [10 — ETIMEDOUT](10-SOLUCION-DE-PROBLEMAS.md#etimedout)).
- Ctrl+C: espera hasta 2 s a que `adb` termine; después cierra **solo** ese proceso. Nunca ejecuta `adb kill-server` ni detiene el servidor ADB global. Sale con código 130.
- `.adb-device.json` inválido: falla con instrucciones (`npm run android:reset`); no lo borra automáticamente.

## Reutilización

Copiar `adb-device.cjs`, `adb-device.test.cjs` y `adb-device.md` a `scripts/`; agregar `/.adb-device.json` a `.gitignore` y `.easignore`; adaptar en `package.json` los Application IDs de `android:info`, `dev:info`, `android:launch`, `dev:launch` y `dev:stop`. Ver [11 — Checklist](11-CHECKLIST-NUEVOS-PROYECTOS.md).
