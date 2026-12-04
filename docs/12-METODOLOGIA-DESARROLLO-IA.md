# 12 — Metodología de desarrollo con IA

Cómo trabajamos con **ChatGPT**, **Claude Code** y **Codex** en LISTO. El objetivo es aprovechar los agentes sin perder control sobre el alcance, la seguridad ni la veracidad de los resultados.

## Roles habituales

| Herramienta | Uso principal |
|---|---|
| ChatGPT | Análisis, planificación por fases y redacción de prompts detallados |
| Claude Code / Codex | Agentes que leen el repositorio, implementan cambios acotados, ejecutan pruebas y redactan el informe técnico |
| Persona responsable | Define el alcance, revisa el código, valida en el dispositivo y decide el cierre |

La IA propone e implementa; **la persona decide y valida**.

## Proceso (10 pasos)

1. **Recepción de contexto.** Estado actual, resultados de fases anteriores, restricciones y objetivo. El contexto se entrega por escrito (prompt), no se asume.
2. **Análisis del proyecto.** El agente lee los archivos relevantes (`AGENTS.md`, `package.json`, configuración, documentación) antes de proponer cambios. Para Expo, consulta la documentación versionada del SDK (ver [AGENTS.md](../AGENTS.md)).
3. **Definición del alcance.** Qué se hace y, sobre todo, qué **no** se toca (lista explícita de restricciones: archivos, dependencias, versiones, compilaciones, credenciales, Git).
4. **Preparación del prompt.** Estructura usada en LISTO: Contexto → Resultados confirmados → Objetivo → Tareas numeradas → Validaciones → Restricciones → Entregable.
5. **Implementación acotada.** Cambios mínimos dentro del alcance. Cualquier cambio fuera de él se **propone** en el informe, no se aplica.
6. **Pruebas automatizadas.** Las herramientas nuevas se entregan con pruebas `node:test` que no requieren teléfono ni credenciales reales (datos ficticios, carpetas temporales). Se ejecutan junto con lint y TypeScript.
7. **Informe técnico.** Cambios realizados, archivos modificados, resultados de validaciones con su salida, limitaciones y pendientes.
8. **Revisión del código.** La persona (o un segundo agente, de forma independiente) revisa el diff completo antes de aceptarlo.
9. **Validación manual.** Lo que no se puede automatizar se comprueba en el dispositivo físico: instalación, firma, ejecución sin Metro, Fast Refresh, persistencia.
10. **Documentación y cierre.** Se actualiza `docs/` y la referencia del administrador correspondiente; se registran resultados en [13](13-RESULTADOS-VALIDACION.md). El commit lo hace la persona.

## Resultados reportados frente a resultados verificados

| Tipo | Definición | Cómo se registra |
|---|---|---|
| **Reportado** | Lo que un agente o una persona informa que ocurrió | "Reportado en fase N" |
| **Verificado** | Comprobado directamente: comando ejecutado con su salida, archivo revisado, prueba en el dispositivo | "Verificado el <fecha>" + comando |

Reglas:

- Un agente **no** declara exitosa una prueba que no ejecutó. Si un paso se omite, se dice.
- Un resumen de un agente no sustituye la salida del comando: el informe incluye conteos (`tests 66, pass 66, fail 0`) o códigos de salida.
- Los resultados de un agente que se pasan a otro (por ejemplo, de Claude Code a ChatGPT) se etiquetan como **reportados** hasta volver a comprobarlos.
- No se inventan tiempos ni métricas: si no se midió, se registra "no medido".

## Restricciones de cambios (por defecto en cada actividad)

Salvo autorización explícita en el prompt, el agente **no**:

- Actualiza ni instala dependencias (`npm install <x>`, `npx expo install --fix`).
- Ejecuta `npx expo prebuild` (y nunca `--clean`).
- Modifica `android/`, `app.json`, `eas.json`, `package.json` o los administradores.
- Incrementa versiones.
- Compila APK/AAB ni lanza compilaciones EAS (consumen cuota y tiempo).
- Instala o desinstala apps en el dispositivo.
- Hace commits, tags ni push.
- Modifica configuraciones globales (Windows, WSL, Docker, `%USERPROFILE%\.gradle`).
- Toca otros repositorios.

## Manejo de credenciales con IA

- El agente **nunca** lee ni imprime `credentials.json`, keystores, `.env` ni contraseñas. Para comprobar firma usa `npm run signing:check`, que ya filtra los secretos.
- Nunca pegar contraseñas, claves ni contenido de credenciales en un prompt, aunque sea "para probar".
- Las pruebas usan valores ficticios (`VALOR-FICTICIO`, `AA:BB:...`).
- Revisar que los informes y logs generados no contengan rutas de keystore, alias ni datos personales (por ejemplo, salidas de `logcat` o de `signingReport`).
- La huella SHA-256 es pública y se puede compartir.

## Buenas prácticas observadas en LISTO

- Prompts largos y explícitos dan mejores resultados que instrucciones breves: incluir restricciones y entregable.
- Pedir al agente que distinga causas comprobadas de hipótesis.
- Las herramientas genéricas (sin identificadores del proyecto) son reutilizables; la identidad va en `package.json`.
- Validar con fuentes independientes: una huella se contrasta con dos orígenes; un artefacto se verifica con la herramienta, no con lo que dice el nombre del archivo.
- Cerrar cada fase con un registro de resultados y pendientes.
