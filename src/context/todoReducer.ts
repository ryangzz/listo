/**
 * todoReducer.ts
 *
 * Responsabilidad: decidir CÓMO cambia el estado de la app ante cada acción
 * (crear lista, agregar tarea, etc.). Es una función pura: recibe el estado
 * actual y una acción, y devuelve el estado nuevo. No hace nada más.
 * Capa: ESTADO (lógica).
 * Se comunica con:
 *   - src/types/todo.ts → usa los tipos Todo, TodoList y TodoDraft.
 *   - src/constants/units.ts → usa DEFAULT_UNIT_ID.
 *   - src/context/TodoContext.tsx → el Context lo usa con useReducer y es el
 *     único que le envía acciones (con "dispatch").
 *   - src/storage/ → importa el tipo TodoState para guardar y validar.
 *
 * ¿Qué es una "función pura"?
 *   - Con la misma entrada siempre devuelve la misma salida.
 *   - No tiene efectos secundarios: no lee la hora, no genera números al azar,
 *     no guarda en disco, no llama a internet.
 *   Por eso los ids y las fechas de creación NO se generan aquí: llegan ya
 *   creados dentro de la acción.
 *   Gracias a esto, el reducer se puede probar fácilmente con tests, sin
 *   pantallas ni emuladores: todoReducer(estado, accion) === estadoEsperado.
 *
 * ¿Por qué el estado NUNCA se modifica directamente?
 *   React decide si debe volver a dibujar la pantalla comparando REFERENCIAS:
 *   "¿el objeto de estado nuevo es el mismo objeto que el anterior?".
 *   Si hiciéramos `state.lists.push(nuevaLista)`, el arreglo seguiría siendo el
 *   mismo objeto en memoria, React pensaría que nada cambió y la pantalla NO se
 *   actualizaría. Además, modificar en sitio provoca errores difíciles de
 *   encontrar (otra parte del código podría estar usando ese mismo objeto).
 *   Por eso siempre creamos copias nuevas con:
 *     - [...arreglo, nuevo]  → agregar
 *     - arreglo.map(...)     → cambiar un elemento
 *     - arreglo.filter(...)  → quitar un elemento
 *     - { ...objeto, campo } → copiar un objeto cambiando un campo
 *
 * Reglas de unidades (las aplica el reducer para que se cumplan SIEMPRE,
 * venga la acción de donde venga):
 *   - Si la lista NO usa unidades, una tarea nueva se crea con la unidad por
 *     defecto (Piezas), aunque la acción traiga otra.
 *   - Si la lista NO usa unidades, al editar una tarea se CONSERVA la unidad
 *     que ya tenía (está oculta, pero no se borra).
 */

import { DEFAULT_UNIT_ID } from "@/constants/units";
import type { TodoDraft, TodoList } from "@/types/todo";

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

// Todo el estado global de la app cabe en este objeto.
export type TodoState = {
  lists: TodoList[];
};

// Estado con el que arranca la app. Si hay datos guardados en el dispositivo,
// la acción HYDRATE lo reemplaza en cuanto termina la carga.
export const initialState: TodoState = {
  lists: [],
};

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

// Cada acción es un objeto con un "type" (qué pasó) y un "payload" (los datos
// necesarios). Al ser una unión de tipos, TypeScript sabe exactamente qué datos
// trae cada acción y nos avisa si olvidamos alguno.
export type TodoAction =
  | { type: "HYDRATE"; payload: TodoState }
  | { type: "ADD_LIST"; payload: { id: string; name: string; createdAt: string } }
  | { type: "RENAME_LIST"; payload: { listId: string; name: string } }
  | { type: "DELETE_LIST"; payload: { listId: string } }
  | { type: "SET_LIST_USE_UNITS"; payload: { listId: string; useUnits: boolean } }
  | { type: "ADD_TODO"; payload: { listId: string; todoId: string; draft: TodoDraft } }
  | { type: "EDIT_TODO"; payload: { listId: string; todoId: string; draft: TodoDraft } }
  | { type: "TOGGLE_TODO"; payload: { listId: string; todoId: string } }
  | { type: "DELETE_TODO"; payload: { listId: string; todoId: string } };

// ---------------------------------------------------------------------------
// Funciones auxiliares
// ---------------------------------------------------------------------------

// Devuelve un arreglo nuevo de listas donde SOLO la lista con `listId` se
// reemplaza por el resultado de `update`. Las demás listas quedan intactas.
// La usamos en todas las acciones de tareas para no repetir el mismo .map().
function updateList(
  lists: TodoList[],
  listId: string,
  update: (list: TodoList) => TodoList
): TodoList[] {
  return lists.map((list) => (list.id === listId ? update(list) : list));
}

// La cantidad es válida si está vacía (null) o es un número mayor que 0.
// La interfaz ya lo revisa, pero el reducer lo vuelve a comprobar para que
// nunca entre una cantidad inválida al estado (y de ahí al almacenamiento).
function isValidQuantity(quantity: number | null): boolean {
  return quantity === null || (Number.isFinite(quantity) && quantity > 0);
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export function todoReducer(state: TodoState, action: TodoAction): TodoState {
  switch (action.type) {
    // --- Carga --------------------------------------------------------------

    // Reemplaza TODO el estado con el que se leyó del dispositivo.
    // Se usa una sola vez, al abrir la app. El payload ya viene validado (y
    // migrado si hacía falta) por src/storage/todoStorage.ts.
    case "HYDRATE": {
      return action.payload;
    }

    // --- Listas -------------------------------------------------------------

    case "ADD_LIST": {
      const name = action.payload.name.trim();
      if (name === "") return state; // Ignoramos nombres vacíos
      const newList: TodoList = {
        id: action.payload.id,
        name,
        createdAt: action.payload.createdAt,
        useUnits: false, // Por defecto, las listas no usan unidades
        todos: [],
      };
      return { ...state, lists: [...state.lists, newList] };
    }

    case "RENAME_LIST": {
      const name = action.payload.name.trim();
      if (name === "") return state;
      return {
        ...state,
        lists: updateList(state.lists, action.payload.listId, (list) => ({
          ...list,
          name,
        })),
      };
    }

    case "DELETE_LIST": {
      return {
        ...state,
        lists: state.lists.filter((list) => list.id !== action.payload.listId),
      };
    }

    // Enciende o apaga "Usar unidades de medida" en una lista.
    // Solo cambia el ajuste: NO toca las unidades de las tareas, así al volver
    // a encenderlo reaparecen tal como estaban.
    case "SET_LIST_USE_UNITS": {
      return {
        ...state,
        lists: updateList(state.lists, action.payload.listId, (list) => ({
          ...list,
          useUnits: action.payload.useUnits,
        })),
      };
    }

    // --- Tareas -------------------------------------------------------------

    case "ADD_TODO": {
      const { listId, todoId, draft } = action.payload;
      const text = draft.text.trim();
      if (text === "" || !isValidQuantity(draft.quantity)) return state;
      return {
        ...state,
        lists: updateList(state.lists, listId, (list) => ({
          ...list,
          todos: [
            ...list.todos,
            {
              id: todoId,
              text,
              completed: false,
              quantity: draft.quantity,
              // Sin unidades en la lista → siempre Piezas.
              unitId: list.useUnits ? draft.unitId : DEFAULT_UNIT_ID,
            },
          ],
        })),
      };
    }

    case "EDIT_TODO": {
      const { listId, todoId, draft } = action.payload;
      const text = draft.text.trim();
      // No se permite guardar texto vacío ni una cantidad inválida.
      if (text === "" || !isValidQuantity(draft.quantity)) return state;
      return {
        ...state,
        lists: updateList(state.lists, listId, (list) => ({
          ...list,
          todos: list.todos.map((todo) =>
            todo.id === todoId
              ? {
                  ...todo,
                  text,
                  quantity: draft.quantity,
                  // Sin unidades en la lista → conservamos la unidad oculta.
                  unitId: list.useUnits ? draft.unitId : todo.unitId,
                }
              : todo
          ),
        })),
      };
    }

    case "TOGGLE_TODO": {
      return {
        ...state,
        lists: updateList(state.lists, action.payload.listId, (list) => ({
          ...list,
          todos: list.todos.map((todo) =>
            todo.id === action.payload.todoId
              ? { ...todo, completed: !todo.completed }
              : todo
          ),
        })),
      };
    }

    case "DELETE_TODO": {
      return {
        ...state,
        lists: updateList(state.lists, action.payload.listId, (list) => ({
          ...list,
          todos: list.todos.filter((todo) => todo.id !== action.payload.todoId),
        })),
      };
    }

    // Si llega una acción desconocida, devolvemos el estado sin cambios.
    default:
      return state;
  }
}
