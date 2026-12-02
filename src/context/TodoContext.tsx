/**
 * TodoContext.tsx
 *
 * Responsabilidad: guardar el estado global (todas las listas y sus tareas),
 * compartirlo con cualquier pantalla y sincronizarlo con el almacenamiento
 * del dispositivo (cargar al abrir la app, guardar en cada cambio).
 * Capa: ESTADO (puente entre las pantallas, el reducer y el almacenamiento).
 * Se comunica con:
 *   - src/context/todoReducer.ts → le envía acciones con dispatch().
 *   - src/storage/todoStorage.ts → loadState() al iniciar (ya migra datos
 *     viejos si hace falta) y saveState() al cambiar.
 *   - src/app/_layout.tsx → envuelve toda la app con <TodoProvider>.
 *   - Las pantallas (src/app/...) → usan el hook useTodos() de este archivo.
 *
 * Flujo de datos:
 *   pantalla → useTodos() → Context → dispatch → reducer → estado nuevo
 *                                                              ↓
 *                                         saveState() → AsyncStorage
 *
 * ¿Por qué un hook useTodos() en lugar de usar el Context directamente?
 *   Las pantallas solo conocen funciones con nombres claros (addList,
 *   toggleTodo...). No saben que por dentro hay un Context, un reducer,
 *   acciones ni almacenamiento. Por eso agregar la persistencia NO requirió
 *   cambiar ninguna pantalla.
 *
 * Carga sin perder datos (el error común que evitamos):
 *   El estado arranca VACÍO. Si guardáramos en cuanto la app se abre, ese
 *   estado vacío sobrescribiría los datos guardados ANTES de terminar de
 *   leerlos. Por eso usamos la bandera `isLoaded`:
 *     1. Al iniciar, se lee el disco (loadState) y se aplica con HYDRATE.
 *     2. Solo entonces isLoaded pasa a true.
 *     3. El efecto que guarda no hace nada mientras isLoaded sea false.
 *   Además, mientras carga mostramos un indicador EN LUGAR de las pantallas,
 *   así el usuario no puede crear una lista que luego HYDRATE borraría.
 */

import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useState,
  type ReactNode,
} from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { initialState, todoReducer } from "@/context/todoReducer";
import { loadState, saveState } from "@/storage/todoStorage";
import type { TodoDraft, TodoList } from "@/types/todo";

// Lo que useTodos() le entrega a las pantallas: datos + funciones.
type TodoContextValue = {
  lists: TodoList[];
  getList: (listId: string) => TodoList | undefined;
  addList: (name: string) => void;
  renameList: (listId: string, name: string) => void;
  deleteList: (listId: string) => void;
  setListUseUnits: (listId: string, useUnits: boolean) => void;
  // `draft` trae texto, cantidad y unidad (lo que el usuario escribió en TodoForm).
  addTodo: (listId: string, draft: TodoDraft) => void;
  editTodo: (listId: string, todoId: string, draft: TodoDraft) => void;
  toggleTodo: (listId: string, todoId: string) => void;
  deleteTodo: (listId: string, todoId: string) => void;
};

// El Context empieza en `null`: así detectamos si alguien usa useTodos()
// fuera del <TodoProvider> (ver el error más abajo).
// Nota: NO lo exportamos, para obligar a usar siempre el hook useTodos().
const TodoContext = createContext<TodoContextValue | null>(null);

// Genera un id único y sencillo (hora actual + texto aleatorio).
// Vive aquí, y no en el reducer, porque el reducer debe ser una función pura.
function createId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Componente que "provee" el estado a todos sus hijos.
export function TodoProvider({ children }: { children: ReactNode }) {
  // useReducer: como useState, pero los cambios pasan siempre por el reducer.
  const [state, dispatch] = useReducer(todoReducer, initialState);

  // false hasta que termina la lectura del dispositivo (con éxito o no).
  const [isLoaded, setIsLoaded] = useState(false);

  // --- 1. Cargar UNA vez al abrir la app ------------------------------------
  useEffect(() => {
    // `cancelled` evita actualizar el estado si el componente se desmonta
    // antes de que termine la lectura (por ejemplo, en desarrollo React
    // monta, desmonta y vuelve a montar para detectar errores).
    let cancelled = false;

    loadState().then((savedState) => {
      if (cancelled) return;
      // savedState es null si no había nada guardado o estaba corrupto
      // (todoStorage ya dejó un console.warn): en ese caso seguimos vacíos.
      if (savedState !== null) {
        dispatch({ type: "HYDRATE", payload: savedState });
      }
      setIsLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, []); // [] = solo al montar

  // --- 2. Guardar cada vez que cambie el estado (pero solo tras cargar) -----
  useEffect(() => {
    if (!isLoaded) return; // ¡Clave! No sobrescribir lo guardado con el estado vacío
    saveState(state);
  }, [state, isLoaded]);

  // Cada función traduce una intención de la pantalla en una acción tipada.
  const value: TodoContextValue = {
    lists: state.lists,

    getList: (listId) => state.lists.find((list) => list.id === listId),

    addList: (name) =>
      dispatch({
        type: "ADD_LIST",
        // La fecha se genera aquí (como el id) para mantener puro al reducer.
        payload: { id: createId(), name, createdAt: new Date().toISOString() },
      }),

    renameList: (listId, name) =>
      dispatch({ type: "RENAME_LIST", payload: { listId, name } }),

    deleteList: (listId) =>
      dispatch({ type: "DELETE_LIST", payload: { listId } }),

    setListUseUnits: (listId, useUnits) =>
      dispatch({ type: "SET_LIST_USE_UNITS", payload: { listId, useUnits } }),

    addTodo: (listId, draft) =>
      dispatch({
        type: "ADD_TODO",
        payload: { listId, todoId: createId(), draft },
      }),

    editTodo: (listId, todoId, draft) =>
      dispatch({ type: "EDIT_TODO", payload: { listId, todoId, draft } }),

    toggleTodo: (listId, todoId) =>
      dispatch({ type: "TOGGLE_TODO", payload: { listId, todoId } }),

    deleteTodo: (listId, todoId) =>
      dispatch({ type: "DELETE_TODO", payload: { listId, todoId } }),
  };

  // Mientras carga: indicador en lugar de las pantallas (y de la lista vacía).
  if (!isLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#208AEF" />
      </View>
    );
  }

  return <TodoContext.Provider value={value}>{children}</TodoContext.Provider>;
}

// Hook personalizado: la ÚNICA forma en que las pantallas acceden al estado.
export function useTodos(): TodoContextValue {
  const context = useContext(TodoContext);
  if (context === null) {
    // Error claro si olvidamos envolver la app con <TodoProvider>.
    throw new Error("useTodos() debe usarse dentro de <TodoProvider>.");
  }
  return context;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f2f2f2",
  },
});
