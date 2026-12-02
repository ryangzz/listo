/**
 * index.tsx  →  ruta "/"
 *
 * Responsabilidad: pantalla principal. Muestra todas las listas con sus
 * tareas pendientes y permite crear, renombrar, eliminar y abrir una lista.
 * Capa: PANTALLA.
 * Se comunica con:
 *   - src/context/TodoContext.tsx → obtiene datos y funciones con useTodos().
 *   - src/components/TodoInput.tsx → para crear listas.
 *   - src/components/TodoListItem.tsx → para mostrar cada lista.
 *   - src/utils/confirm.ts → para pedir confirmación antes de eliminar.
 *   - src/app/list/[id].tsx → navega a ella al tocar una lista.
 */

import { router } from "expo-router";
import { FlatList, StyleSheet, Text, View } from "react-native";

import TodoInput from "@/components/TodoInput";
import TodoListItem from "@/components/TodoListItem";
import { useTodos } from "@/context/TodoContext";
import type { TodoList } from "@/types/todo";
import { confirmAction } from "@/utils/confirm";

export default function ListsScreen() {
  // La pantalla solo pide lo que necesita; no sabe nada del reducer.
  const { lists, addList, renameList, deleteList } = useTodos();

  // Pide confirmación y, si el usuario acepta, elimina la lista.
  const handleDelete = (list: TodoList) => {
    confirmAction(
      "Eliminar lista",
      `¿Seguro que quieres eliminar "${list.name}" y todas sus tareas?`,
      () => deleteList(list.id)
    );
  };

  // Navega al detalle. Expo Router reemplaza [id] por el id real: /list/abc123
  const openList = (listId: string) => {
    router.push({ pathname: "/list/[id]", params: { id: listId } });
  };

  return (
    <View style={styles.container}>
      <TodoInput
        onAdd={addList}
        placeholder="Nombre de la nueva lista..."
        buttonLabel="Crear"
      />

      <FlatList
        data={lists}
        keyExtractor={(list) => list.id}
        renderItem={({ item }) => (
          <TodoListItem
            list={item}
            onOpen={() => openList(item.id)}
            onRename={(newName) => renameList(item.id, newName)}
            onDelete={() => handleDelete(item)}
          />
        )}
        // Mensaje que se muestra cuando todavía no hay listas
        ListEmptyComponent={
          <Text style={styles.empty}>No hay listas. ¡Crea la primera!</Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    backgroundColor: "#f2f2f2",
  },
  empty: {
    textAlign: "center",
    color: "#999",
    marginTop: 32,
  },
});
