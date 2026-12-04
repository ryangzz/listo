# LISTO — Índice de documentación

## Propósito del laboratorio

LISTO es una aplicación de laboratorio (listas de tareas con cantidades y unidades) cuyo objetivo **no** es ser un producto, sino preparar, validar y estandarizar el entorno de desarrollo móvil antes de comenzar proyectos comerciales (en particular, la app de movilidad del ecommerce).

Durante las fases 1 a 6 se validaron, sobre Windows y un dispositivo físico Android:

- Compilación local de APK Release, APK Development y AAB Release.
- Compilación de APK en EAS Cloud con la misma firma que las compilaciones locales.
- Instalaciones cruzadas local → EAS → local sin desinstalar.
- Desarrollo con Metro, ADB Reverse y Fast Refresh.
- Tres administradores en Node.js con pruebas automatizadas: ADB, versiones y firma digital.

Esta carpeta documenta **la configuración real** del proyecto y los problemas que se resolvieron. No es documentación genérica de React Native.

> Convención usada en toda la documentación:
> - **Verificado**: comprobado directamente (comando ejecutado o archivo revisado) en la fecha indicada.
> - **Reportado**: resultado informado en fases anteriores; no se volvió a ejecutar en la fase 7.
> - **Hipótesis**: causa probable que no se confirmó.

## Documentos

| # | Documento | Tipo | Contenido |
|---|---|---|---|
| 00 | Este índice | — | Propósito y rutas de lectura |
| 01 | [Instalación del entorno](01-INSTALACION-ENTORNO.md) | Instalación inicial | Node, JDK, Git, VS Code, Claude Code, Expo/EAS CLI, variables, versiones reales |
| 02 | [Configuración del Android SDK](02-CONFIGURACION-ANDROID-SDK.md) | Instalación inicial | Command-line Tools, componentes, NDK, CMake, Ninja, Bundletool, rutas |
| 03 | [Flujo de desarrollo](03-FLUJO-DESARROLLO.md) | Desarrollo cotidiano | Development build, Metro, ADB Reverse, Fast Refresh, logs, cuándo recompilar |
| 04 | [Administrador ADB](04-ADMINISTRADOR-ADB.md) | Desarrollo cotidiano | `scripts/adb-device.cjs` |
| 05 | [Administrador de versiones](05-ADMINISTRADOR-VERSIONES.md) | Distribución | `scripts/version.cjs` |
| 06 | [Firma digital](06-FIRMA-DIGITAL.md) | Distribución | Keystore, huellas, credenciales, `scripts/signing.cjs` |
| 07 | [Compilación local](07-COMPILACION-LOCAL.md) | Distribución | APK Release/Development, AAB, Bundletool |
| 08 | [Compilación EAS Cloud](08-COMPILACION-EAS-CLOUD.md) | Distribución | Perfiles, credenciales remotas, `.easignore`, instalaciones cruzadas |
| 09 | [Optimización de recursos](09-OPTIMIZACION-RECURSOS.md) | Entorno | RAM, WSL 2, Docker, Gradle; pendiente de fase 8 |
| 10 | [Solución de problemas](10-SOLUCION-DE-PROBLEMAS.md) | Solución de problemas | Síntoma → causa → diagnóstico → solución |
| 11 | [Checklist para nuevos proyectos](11-CHECKLIST-NUEVOS-PROYECTOS.md) | Nuevos proyectos | Pasos y matriz de reutilización |
| 12 | [Metodología de desarrollo con IA](12-METODOLOGIA-DESARROLLO-IA.md) | Proceso | ChatGPT, Claude Code y Codex |
| 13 | [Resultados de validación](13-RESULTADOS-VALIDACION.md) | Registro | Métricas, evidencias y limitaciones |

Documentación detallada de cada administrador (referencia técnica, se mantiene junto al código):

- [scripts/adb-device.md](../scripts/adb-device.md)
- [scripts/version.md](../scripts/version.md)
- [scripts/signing.md](../scripts/signing.md)

Instrucciones para agentes de IA: [AGENTS.md](../AGENTS.md) (y [CLAUDE.md](../CLAUDE.md), que lo importa).

## Rutas de lectura recomendadas

### 1. Instalación inicial (equipo nuevo)

1. [01 — Instalación del entorno](01-INSTALACION-ENTORNO.md)
2. [02 — Android SDK](02-CONFIGURACION-ANDROID-SDK.md)
3. [04 — Administrador ADB](04-ADMINISTRADOR-ADB.md) (conectar el teléfono)
4. [03 — Flujo de desarrollo](03-FLUJO-DESARROLLO.md) (primera compilación Development)
5. [10 — Solución de problemas](10-SOLUCION-DE-PROBLEMAS.md) si algo falla

### 2. Desarrollo cotidiano

1. [03 — Flujo de desarrollo](03-FLUJO-DESARROLLO.md)
2. [04 — Administrador ADB](04-ADMINISTRADOR-ADB.md) (logs, información de la app, diagnóstico)

### 3. Distribución (generar una versión instalable)

1. [05 — Versiones](05-ADMINISTRADOR-VERSIONES.md)
2. [06 — Firma digital](06-FIRMA-DIGITAL.md)
3. [07 — Compilación local](07-COMPILACION-LOCAL.md) o [08 — EAS Cloud](08-COMPILACION-EAS-CLOUD.md)
4. [13 — Resultados de validación](13-RESULTADOS-VALIDACION.md) (qué está probado y qué no)

### 4. Solución de problemas

[10 — Solución de problemas](10-SOLUCION-DE-PROBLEMAS.md), y la sección "Diagnóstico" de cada documento.

### 5. Iniciar un proyecto comercial

1. [11 — Checklist para nuevos proyectos](11-CHECKLIST-NUEVOS-PROYECTOS.md)
2. [12 — Metodología con IA](12-METODOLOGIA-DESARROLLO-IA.md)
3. [09 — Recursos](09-OPTIMIZACION-RECURSOS.md) (límites de memoria del equipo)

## Estado de la documentación

- Fase 7 (4 de diciembre de 2026): creación de esta carpeta.
- Pendiente: [09 — Optimización de recursos](09-OPTIMIZACION-RECURSOS.md#pendiente-fase-8) se completará en la fase 8, después de la ampliación de RAM.
