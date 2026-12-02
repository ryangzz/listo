/**
 * todoStorage.ts
 *
 * Responsabilidad: guardar y leer el estado de la app en el dispositivo, y
 * migrar datos de versiones anteriores. Es el ÚNICO archivo que sabe que
 * usamos AsyncStorage.
 * Capa: ALMACENAMIENTO (persistencia).
 * Se comunica con:
 *   - @react-native-async-storage/async-storage → guarda texto en el
 *     dispositivo (en iOS/Android en el almacenamiento de la app; en web,
 *     en el localStorage del navegador).
 *   - src/storage/validation.ts → revisa que los datos tengan el formato actual.
 *   - src/storage/migrations.ts → convierte datos v1 al formato actual.
 *   - src/context/TodoContext.tsx → lo llama para cargar al iniciar y para
 *     guardar cada vez que cambia el estado.
 *
 * ¿Por qué AsyncStorage y no el kv-store de expo-sqlite?
 *   Según la documentación de Expo SDK 58, AsyncStorage viene incluido en
 *   Expo Go y funciona en iOS, Android y web sin configuración extra, y se
 *   describe como buena opción para guardar "app state". expo-sqlite en web
 *   necesita configurar Metro para archivos .wasm y agregar headers HTTP
 *   especiales (COOP/COEP), algo innecesario para guardar un solo objeto.
 *
 * Claves con versión y migración:
 *   Cada vez que cambia la forma de los datos, cambia la clave:
 *     "todo-app:v1" → listas y tareas básicas.
 *     "todo-app:v2" → + cantidad, unidad y ajuste "usar unidades" (ACTUAL).
 *   Al cargar:
 *     1. Si existe v2, se usa.
 *     2. Si no, se lee v1, se convierte a v2, se guarda como v2 y, SOLO
 *        después de guardarla con éxito, se borra v1. Si guardar falla, v1 se
 *        queda intacta y la migración se reintenta al siguiente arranque.
 *
 * Estas funciones NUNCA lanzan errores hacia afuera: si algo falla, avisan con
 * console.warn y la app sigue funcionando (empezando vacía si no pudo leer).
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import type { TodoState } from "@/context/todoReducer";
import { isTodoStateV1, migrateV1ToV2 } from "@/storage/migrations";
import { isTodoState } from "@/storage/validation";

// Clave actual, bajo la que se guarda todo el estado.
const STORAGE_KEY = "todo-app:v2";
// Clave anterior: solo se lee para migrar.
const LEGACY_KEY_V1 = "todo-app:v1";

/**
 * Lee el estado guardado (migrándolo si viene de v1).
 * Devuelve `null` si no hay nada guardado (primera vez que se abre la app)
 * o si los datos no se pudieron leer o están corruptos.
 */
export async function loadState(): Promise<TodoState | null> {
  try {
    // --- 1. Formato actual ----------------------------------------------------
    const json = await AsyncStorage.getItem(STORAGE_KEY);
    if (json !== null) {
      const data: unknown = JSON.parse(json); // Puede lanzar error si el texto está roto
      if (!isTodoState(data)) {
        console.warn(
          `[todoStorage] Los datos guardados en "${STORAGE_KEY}" no tienen el formato esperado. Se empieza con estado vacío.`
        );
        return null;
      }
      return data;
    }

    // --- 2. No hay v2: ¿hay datos de la versión anterior? ----------------------
    return await migrateFromV1();
  } catch (error) {
    console.warn(
      `[todoStorage] No se pudieron leer los datos guardados. Se empieza con estado vacío.`,
      error
    );
    return null;
  }
}

// Lee "todo-app:v1", la convierte a v2, la guarda y borra la vieja.
async function migrateFromV1(): Promise<TodoState | null> {
  const jsonV1 = await AsyncStorage.getItem(LEGACY_KEY_V1);
  if (jsonV1 === null) return null; // Nunca se ha guardado nada

  const dataV1: unknown = JSON.parse(jsonV1);
  if (!isTodoStateV1(dataV1)) {
    // No borramos v1: quizá una versión futura pueda recuperarla.
    console.warn(
      `[todoStorage] Los datos de "${LEGACY_KEY_V1}" no tienen el formato esperado. No se migraron.`
    );
    return null;
  }

  const migrated = migrateV1ToV2(dataV1);

  try {
    // Primero guardamos v2...
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
  } catch (error) {
    // ...si falla, NO borramos v1 (se reintenta al próximo arranque) y la app
    // igual usa los datos migrados en memoria.
    console.warn("[todoStorage] No se pudo guardar la migración a v2.", error);
    return migrated;
  }

  try {
    // ...y solo con v2 a salvo, borramos v1.
    await AsyncStorage.removeItem(LEGACY_KEY_V1);
  } catch (error) {
    // No es grave: v2 ya existe y tiene prioridad al cargar.
    console.warn(`[todoStorage] No se pudo borrar "${LEGACY_KEY_V1}".`, error);
  }

  return migrated;
}

/** Guarda el estado completo (lo convierte a texto JSON). */
export async function saveState(state: TodoState): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("[todoStorage] No se pudo guardar el estado.", error);
  }
}
