/**
 * validation.ts
 *
 * Responsabilidad: revisar que los datos leídos del dispositivo tengan la
 * forma ACTUAL (versión 2) antes de meterlos al estado.
 * Capa: ALMACENAMIENTO (funciones puras, sin AsyncStorage; se prueban con Node).
 * Se comunica con:
 *   - src/storage/todoStorage.ts → valida lo leído de "todo-app:v2".
 *   - src/storage/migrations.ts → valida el resultado de migrar desde v1.
 *   - src/constants/units.ts → isUnitId para revisar las unidades.
 *   - src/types/todo.ts y src/context/todoReducer.ts → tipos del formato actual.
 *
 * ¿Por qué validar?
 *   Lo que leemos del disco es solo texto: pudo haberse corrompido o venir de
 *   otra versión. Si metiéramos datos rotos al estado, las pantallas fallarían.
 *
 * Si cambias la forma de Todo o TodoList, actualiza estas funciones (y agrega
 * una migración en migrations.ts).
 */

import { isUnitId } from "@/constants/units";
import type { TodoState } from "@/context/todoReducer";
import type { Todo, TodoList } from "@/types/todo";

// Ayuda: true si `value` es un objeto (y no null). Nos deja leer sus campos.
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Cantidad válida: null (sin cantidad) o un número mayor que 0.
function isValidQuantity(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value > 0)
  );
}

export function isTodo(value: unknown): value is Todo {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.text === "string" &&
    typeof value.completed === "boolean" &&
    isValidQuantity(value.quantity) &&
    isUnitId(value.unitId)
  );
}

export function isTodoList(value: unknown): value is TodoList {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.useUnits === "boolean" &&
    Array.isArray(value.todos) &&
    value.todos.every(isTodo)
  );
}

export function isTodoState(value: unknown): value is TodoState {
  return (
    isRecord(value) &&
    Array.isArray(value.lists) &&
    value.lists.every(isTodoList)
  );
}
