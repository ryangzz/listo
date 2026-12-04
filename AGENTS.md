# Instrucciones para agentes — LISTO

App Expo/React Native de **laboratorio**: sirve para validar el entorno de desarrollo móvil antes de proyectos comerciales. Prioriza patrones móviles, rendimiento y compatibilidad entre plataformas. La documentación humana está en [`docs/`](docs/00-INDICE.md); este archivo resume lo que un agente debe saber y respetar. `CLAUDE.md` importa este archivo: mantén aquí la única copia de las reglas.

## Expo cambia — no confíes en tus datos de entrenamiento

Expo publica cambios incompatibles en cada SDK. Antes de escribir código que use una API de Expo, EAS o React Native:

1. Lee la versión mayor del paquete `expo` en `package.json` (actualmente SDK 58).
2. Consulta la documentación versionada: `https://docs.expo.dev/versions/v<mayor>.0.0/`.
3. Para lo demás, consulta https://docs.expo.dev/llms.txt (índice con correcciones a errores comunes de los LLM) y sigue sus enlaces. Nunca respondas de memoria.

## Navegación y rutas

- Usa **Expo Router**. Las rutas viven en `src/app/`: cada archivo es una pantalla y los `_layout.tsx` definen navegadores. El código que no es ruta (componentes, hooks, utilidades) va fuera de `src/app/`.
- Importa `Link`, `router` y `useLocalSearchParams` desde `expo-router`.
- Documentación: https://docs.expo.dev/router/introduction.md

## Arquitectura de la app (específica de LISTO)

App de listas de tareas. Cada tarea puede llevar una cantidad y una unidad de medida, y cada lista decide si muestra las unidades. El estado se guarda en el dispositivo con AsyncStorage (`@react-native-async-storage/async-storage`), que viene incluido en Expo Go en iOS, Android y web. Se carga al abrir la app y, si hace falta, migra los datos de versiones anteriores.

### Carpetas

| Carpeta | Capa | Contenido |
|---|---|---|
| `src/app/` | Pantallas | Rutas de Expo Router. `index.tsx` = listas (`/`), `list/[id].tsx` = detalle de una lista (`/list/<id>`, con el Switch "Usar unidades de medida"), `_layout.tsx` = `TodoProvider` + navegador `Stack`. |
| `src/components/` | Componentes | Piezas visuales reutilizables. Reciben datos y callbacks por props; **no** usan `useTodos()` ni navegan. `TodoInput` (crear listas), `TodoForm` (crear y editar tareas: texto, cantidad y unidad), `UnitPicker` (selector de unidad con `Modal` + `SectionList`), `TodoItem`, `TodoListItem`, `InlineEditor` (renombrar listas), `Icon`, `IconButton`. |
| `src/constants/` | Constantes | `units.ts`: catálogo de unidades (`UNITS`), categorías, `DEFAULT_UNIT_ID` ("piece") y `UNIT_SECTIONS` para el selector. |
| `src/context/` | Estado | `todoReducer.ts` (función pura: estado + acción → estado nuevo) y `TodoContext.tsx` (`TodoProvider` + hook `useTodos()`). |
| `src/storage/` | Almacenamiento | `todoStorage.ts`: `loadState()` / `saveState()` con AsyncStorage (clave actual `todo-app:v2`); es el único archivo que conoce AsyncStorage. `validation.ts`: valida el formato actual. `migrations.ts`: convierte formatos viejos (v1 → v2). Estos dos últimos son funciones puras que se prueban con Node. |
| `src/types/` | Tipos | `todo.ts` con `Todo` (incluye `quantity` y `unitId`), `TodoDraft` (lo que envía `TodoForm`) y `TodoList` (incluye `createdAt` y `useUnits`). |
| `src/utils/` | Utilidades | Funciones puras de apoyo: `confirmAction` (Alert en móvil, `window.confirm` en web), `formatDateTime` ("1 dic 2026, 14:35:20") y `quantity.ts` (`parseQuantity`, `formatQuantity`, `formatTodoAmount`). |

### Flujo de datos

```
pantalla ──useTodos()──▶ TodoContext ──dispatch(acción)──▶ todoReducer ──▶ estado nuevo
    ▲                        │   ▲                                             │
    │                        │   └──── HYDRATE (una vez, al abrir) ──┐         │
    │                        │                                       │         │
    │                        └── saveState() en cada cambio ──▶ todoStorage ◀──┘
    │                                                           (AsyncStorage)
    └──────────────────────── React vuelve a dibujar ◀─────────────────────────┘
```

1. **Al abrir la app:** `TodoProvider` llama a `loadState()` (que migra datos viejos si hace falta). Mientras tanto muestra un `ActivityIndicator` en lugar de las pantallas. Al terminar, aplica lo guardado con la acción `HYDRATE` y marca `isLoaded = true`.
2. La pantalla llama a una función del hook, p. ej. `addTodo(listId, { text: "Leche", quantity: 2, unitId: "liter" })`.
3. `TodoContext` genera los ids y las fechas, y envía una acción tipada (`ADD_TODO`).
4. `todoReducer` devuelve un estado **nuevo** (nunca modifica el anterior).
5. React vuelve a dibujar las pantallas y un `useEffect` del Context guarda el estado con `saveState()`.

### Reglas para agregar funcionalidades

- **Nuevo cambio de estado:** agrega la acción a la unión `TodoAction` y su `case` en `todoReducer.ts`, después expón una función con nombre claro en `TodoContextValue` y `TodoProvider`. Las pantallas solo usan esa función.
- **El reducer debe seguir siendo puro:** sin `Date.now()`, `new Date()`, `Math.random()`, llamadas de red ni almacenamiento. Los ids, las fechas y los efectos secundarios van en `TodoContext.tsx`.
- **Inmutabilidad:** nunca uses `push`, `splice` ni asignes a `state.x`. Usa spread, `map` y `filter`.
- **Las pantallas no importan el Context ni el reducer:** solo `useTodos()`. El Context no se exporta a propósito.
- **Los componentes son "tontos":** reciben props y avisan con callbacks. La lógica de estado y la navegación quedan en las pantallas.
- **Persistencia:**
  - Nunca guardes antes de que `isLoaded` sea `true`; si lo haces, el estado vacío inicial sobrescribe los datos guardados.
  - El acceso a AsyncStorage solo va en `src/storage/todoStorage.ts`, y sus funciones nunca lanzan errores: avisan con `console.warn`.
- **Unidades de medida:**
  - En el estado se guarda solo el **id** de la unidad (`"kilogram"`), nunca su nombre ni su abreviatura.
  - Apagar "Usar unidades de medida" solo **oculta** las unidades. El reducer aplica las reglas:
    - una tarea nueva en una lista sin unidades usa `DEFAULT_UNIT_ID` (Piezas);
    - al editar una tarea en esa lista se conserva su `unitId`.
  - La cantidad es `number | null` (null = sin cantidad) y siempre es mayor que 0. Para convertir texto en cantidad usa siempre `parseQuantity`, que acepta punto o coma decimal.
- **Agregar una unidad nueva:**
  1. En `src/constants/units.ts`, agrega un objeto a `UNITS` con un `id` nuevo (en inglés, minúsculas y `_`), `name`, `abbreviation` y una `category` existente.
  2. Si la categoría es nueva, agrégala también a `UNIT_CATEGORIES` (el orden de ese arreglo es el orden del selector).
  3. No hace falta migración: los datos guardados siguen siendo válidos.
  - **Nunca cambies ni borres un `id` existente.** Hay tareas guardadas que lo usan; la validación las rechazaría y el usuario empezaría con la app vacía. Cambiar `name` o `abbreviation` sí es seguro.
- **Migraciones (cambiar la forma de los datos guardados):**
  - Historial: `todo-app:v1` (listas y tareas básicas) → `todo-app:v2` (+ `quantity`, `unitId` y `useUnits`, **actual**).
  - Para una v3:
    1. Cambia los tipos en `src/types/todo.ts` y la validación en `src/storage/validation.ts`.
    2. En `src/storage/migrations.ts`, congela los tipos de v2 (cópialos ahí) y agrega `migrateV2ToV3`.
    3. En `todoStorage.ts`, sube `STORAGE_KEY` a `todo-app:v3`. Al cargar, busca de la versión más nueva a la más vieja y encadena las migraciones (v1 → v2 → v3).
  - Orden obligatorio: guarda la versión nueva y **solo si eso tuvo éxito** borra la vieja. Así un fallo nunca deja al usuario sin datos.
  - Prueba cada migración con Node usando JSON real de la versión anterior.
- **Íconos:** usa `IconButton` (botones) o `Icon` (decorativos), que funcionan con `expo-symbols`: SF Symbols en iOS y Material Symbols en Android y web. Para un ícono nuevo, agrega su nombre en ambas plataformas al mapa `ICONS` de `src/components/Icon.tsx`. No instales otra librería de íconos.
- **Accesibilidad en filas:** no metas botones dentro de otro `Pressable` accesible, porque VoiceOver no deja llegar a los botones internos. Pon el área principal y los botones de ícono como **hermanos**. Cada `IconButton` requiere un `accessibilityLabel` con el nombre del elemento (p. ej. "Eliminar la lista Supermercado") y mide al menos 44x44.
- **Plataforma web:** `Alert.alert` no hace nada en web. Para confirmaciones usa `confirmAction` de `src/utils/confirm.ts`.
- **Comentarios:** en español. Cada archivo empieza con un bloque que dice su responsabilidad, su capa y con qué archivos se comunica.

## Fuentes de configuración

| Dato | Fuente única | Notas |
|---|---|---|
| Version Name y Version Code | `app.json` (`expo.version`, `expo.android.versionCode`) | `package.json` y `package-lock.json` solo la reflejan; Gradle la lee de `app.json`; EAS usa `appVersionSource: local`. Cambiar solo con `npm run version:*` |
| Application ID | `app.json` (`expo.android.package`) **y** `android/app/build.gradle` | Development agrega `.dev` (Gradle) |
| Perfiles de EAS | `eas.json` | `preview` probado; `development` y `production` solo configurados |
| Firma Release local | `credentials.json` + `credentials/` | Solo con `-PuseLocalSigning=true` |
| Huella esperada (pública) | `signing.expected.json` | |
| Gradle (memoria, workers, daemon) | `android/gradle.properties` | Pendiente de revisión en la fase 8 |
| Scripts de trabajo | `package.json` | Usa los scripts existentes en lugar de comandos sueltos |

## Carpeta `android/` mantenida intencionalmente

`android/` **no** es generada en cada compilación: se generó una vez y contiene cambios propios (lectura de versión desde `app.json`, sufijos `.dev`/`-dev` de Development, firma Release local con `useLocalSigning`).

- **Nunca** ejecutes `npx expo prebuild` (y menos `--clean`) sin autorización explícita: borraría esa configuración.
- Los campos nativos de `app.json` (ícono, splash, `scheme`, `package`, plugins) **no** se aplican solos a `android/`; un cambio así debe reflejarse también en `android/` y está fuera del alcance salvo autorización.
- La comprobación `appConfigFieldsNotSyncedCheck` de Expo Doctor está desactivada a propósito.
- No uses `npx expo run:android` ni `npm run android` para el flujo diario: usa los scripts `dev:*` y `build:*`.

## Administradores existentes

| Herramienta | Propósito | Pruebas | Guía |
|---|---|---|---|
| `scripts/adb-device.cjs` | Selección segura del dispositivo y reenvío de comandos `adb` | `npm run test:adb` (20) | `scripts/adb-device.md`, `docs/04-ADMINISTRADOR-ADB.md` |
| `scripts/version.cjs` | Versión sincronizada entre `app.json`, `package.json` y `package-lock.json` | `npm run test:version` (66) | `scripts/version.md`, `docs/05-ADMINISTRADOR-VERSIONES.md` |
| `scripts/signing.cjs` | Validación de credenciales y de la firma de APK/AAB | `npm run test:signing` (53) | `scripts/signing.md`, `docs/06-FIRMA-DIGITAL.md` |

Son genéricos (solo módulos nativos de Node.js, sin identificadores del proyecto). No los modifiques sin autorización; si lo haces, actualiza sus pruebas y su guía en el mismo cambio.

## Comandos

```bash
npm run lint                # ESLint de la app (expo lint)
npm run lint:scripts        # ESLint de los administradores
npx tsc --noEmit            # TypeScript
npm run test:adb            # pruebas de los administradores (no requieren teléfono)
npm run test:version
npm run test:signing
npm run version:check       # versiones sincronizadas
npm run doctor              # expo-doctor
npx expo start              # Metro (para la Development build: npm run dev:start)
```

Ejecuta lint, `lint:scripts` (si tocaste `scripts/`) y TypeScript antes de dar una tarea por terminada.

## Dependencias

- Instala paquetes solo con `npx expo install <paquete>` (resuelve versiones compatibles con el SDK), y **solo con autorización explícita**.
- **Prohibido** actualizar dependencias automáticamente: nada de `npx expo install --fix`, `npm update`, `npm audit fix` ni cambios de versión del Expo SDK sin autorización.
- El proyecto usa npm (`package-lock.json`). No uses yarn, pnpm ni bun.
- Una librería con código nativo exige recompilar la Development build (`npm run dev:setup`).
- Prefiere los módulos recomendados de Expo sobre librerías de terceros. Documentación: https://docs.expo.dev/versions/latest/index.md

## EAS

- EAS CLI: `eas <comando>` (instalada globalmente, ≥ 28.0.0) o `npx eas-cli@latest <comando>`.
- No lances `eas build`, `eas submit` ni `eas update` sin autorización: consumen cuota y suben el código.
- `.easignore` reemplaza a `.gitignore` para EAS: toda exclusión nueva va en **ambos** archivos.
- Documentación: https://docs.expo.dev/eas/index.md

## Protección de credenciales

- **Nunca** leas, imprimas, copies ni modifiques `credentials.json`, `credentials/`, keystores (`*.jks`, `*.keystore`), `.env*` ni contraseñas. Para diagnosticar usa `npm run signing:check`, que filtra los secretos.
- No muestres la salida de `npm run android:signing` (signingReport): incluye ruta del keystore y alias.
- `android/app/debug.keystore` es público y se versiona; el keystore Release no.
- En ejemplos usa valores ficticios (`VALOR-FICTICIO`, `AA:BB:...`).
- `logcat` contiene datos de todo el teléfono: no lo pegues completo en informes.

## Restricciones de cambios (por defecto)

Salvo que el usuario lo autorice explícitamente en la tarea actual, **no**:

- Modifiques `android/`, `app.json`, `eas.json`, `package.json`, `package-lock.json` ni los administradores de `scripts/`.
- Incrementes versiones.
- Compiles APK/AAB, lances compilaciones EAS, instales o desinstales apps, ni limpies logs del dispositivo.
- Ejecutes `expo prebuild`.
- Hagas commits, tags ni push.
- Modifiques configuraciones globales (variables de entorno, registro de Windows, `.wslconfig`, Docker, `%USERPROFILE%\.gradle`).
- Toques otros repositorios.

Haz cambios mínimos dentro del alcance. Lo que quede fuera, propónlo en el informe.

## Metodología de pruebas y documentación

- Toda herramienta nueva o modificada lleva pruebas `node:test` sin teléfono ni credenciales reales (datos ficticios, carpetas temporales).
- No declares exitosa una prueba que no ejecutaste; informa conteos y códigos de salida reales. Distingue resultados **verificados** (ejecutados por ti) de **reportados** (informados por otros).
- Distingue causas comprobadas de hipótesis.
- Si cambias un flujo, actualiza el documento correspondiente de `docs/` y la guía del administrador en el mismo cambio. Registra resultados reales en `docs/13-RESULTADOS-VALIDACION.md`.
- Comentarios y documentación en español.
- Metodología completa: `docs/12-METODOLOGIA-DESARROLLO-IA.md`.
