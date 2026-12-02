This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Arquitectura del proyecto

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

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
