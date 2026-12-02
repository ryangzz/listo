/**
 * migrations.ts
 *
 * Responsabilidad: convertir datos guardados con un formato VIEJO al formato
 * actual, para que los usuarios no pierdan nada al actualizar la app.
 * Capa: ALMACENAMIENTO (funciones puras, sin AsyncStorage; se prueban con Node).
 * Se comunica con:
 *   - src/storage/todoStorage.ts → la llama cuando encuentra datos en "todo-app:v1".
 *   - src/storage/validation.ts → reutiliza isRecord.
 *   - src/constants/units.ts → DEFAULT_UNIT_ID para las tareas migradas.
 *
 * Historial de formatos:
 *   v1 ("todo-app:v1"): listas { id, name, createdAt, todos },
 *                       tareas { id, text, completed }.
 *   v2 ("todo-app:v2"): listas + useUnits; tareas + quantity y unitId.
 *
 * ¿Por qué funciones puras?
 *   La migración es la parte más delicada: si falla, el usuario pierde sus
 *   datos. Al no tocar el disco aquí, podemos probarla con Node usando datos
 *   v1 reales, sin teléfono. todoStorage.ts se encarga de leer y escribir.
 *
 * Para una futura v3: define los tipos de v2 aquí (copiando los actuales),
 * agrega migrateV2ToV3 y encadénalas: v1 → v2 → v3.
 */

import { DEFAULT_UNIT_ID } from "@/constants/units";
import type { TodoState } from "@/context/todoReducer";
import { isRecord } from "@/storage/validation";

// ---------------------------------------------------------------------------
// Formato v1 (congelado: NO cambiar, describe datos que ya existen en teléfonos)
// ---------------------------------------------------------------------------

type TodoV1 = { id: string; text: string; completed: boolean };
type TodoListV1 = { id: string; name: string; createdAt: string; todos: TodoV1[] };
export type TodoStateV1 = { lists: TodoListV1[] };

function isTodoV1(value: unknown): value is TodoV1 {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.text === "string" &&
    typeof value.completed === "boolean"
  );
}

function isTodoListV1(value: unknown): value is TodoListV1 {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.createdAt === "string" &&
    Array.isArray(value.todos) &&
    value.todos.every(isTodoV1)
  );
}

export function isTodoStateV1(value: unknown): value is TodoStateV1 {
  return (
    isRecord(value) &&
    Array.isArray(value.lists) &&
    value.lists.every(isTodoListV1)
  );
}

// ---------------------------------------------------------------------------
// Migración v1 → v2
// ---------------------------------------------------------------------------

/**
 * Convierte datos v1 al formato v2 agregando valores por defecto:
 *   - cada lista: useUnits = false (unidades apagadas)
 *   - cada tarea: quantity = null (sin cantidad), unitId = "piece" (Piezas)
 * Copia campo por campo (en lugar de usar ...spread) para que en el resultado
 * solo queden los campos del formato nuevo, aunque v1 trajera algo extra.
 */
export function migrateV1ToV2(data: TodoStateV1): TodoState {
  return {
    lists: data.lists.map((list) => ({
      id: list.id,
      name: list.name,
      createdAt: list.createdAt,
      useUnits: false,
      todos: list.todos.map((todo) => ({
        id: todo.id,
        text: todo.text,
        completed: todo.completed,
        quantity: null,
        unitId: DEFAULT_UNIT_ID,
      })),
    })),
  };
}
