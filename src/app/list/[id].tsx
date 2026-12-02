/**
 * list/[id].tsx  →  ruta dinámica "/list/<id>"
 *
 * Responsabilidad: pantalla de detalle de UNA lista. Muestra sus tareas y
 * permite agregarlas (con cantidad y unidad), marcarlas, editarlas y
 * eliminarlas. También tiene el interruptor "Usar unidades de medida".
 * Los corchetes en el nombre del archivo ([id]) le dicen a Expo Router que esa
 * parte de la URL es variable: /list/abc123 → id = "abc123".
 * Capa: PANTALLA.
 * Se comunica con:
 *   - src/context/TodoContext.tsx → obtiene datos y funciones con useTodos().
 *   - src/components/TodoForm.tsx → para agregar tareas.
 *   - src/components/TodoItem.tsx → para mostrar cada tarea.
 *   - src/app/index.tsx → llega aquí desde esa pantalla.
 */

import { Stack, useLocalSearchParams } from "expo-router";
import { FlatList, StyleSheet, Switch, Text, View } from "react-native";

import TodoForm from "@/components/TodoForm";
import TodoItem from "@/components/TodoItem";
import { useTodos } from "@/context/TodoContext";

export default function ListDetailScreen() {
  // Leemos el "id" de la URL.
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    getList,
    setListUseUnits,
    addTodo,
    editTodo,
    toggleTodo,
    deleteTodo,
  } = useTodos();

  // Buscamos la lista en el estado global.
  const list = getList(id);

  // La lista puede no existir (por ejemplo, si se eliminó o la URL es inválida).
  if (!list) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ title: "Lista no encontrada" }} />
        <Text style={styles.empty}>Esta lista no existe.</Text>
      </View>
    );
  }

  // Cuántas tareas faltan por completar.
  const pendingCount = list.todos.filter((todo) => !todo.completed).length;

  return (
    <View style={styles.container}>
      {/* Pone el nombre de la lista como título del encabezado */}
      <Stack.Screen options={{ title: list.name }} />

      {/* Ajuste de la lista. Apagarlo solo OCULTA las unidades: no las borra. */}
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Usar unidades de medida</Text>
        <Switch
          value={list.useUnits}
          onValueChange={(value) => setListUseUnits(list.id, value)}
          trackColor={{ true: "#208AEF" }}
          accessibilityLabel="Usar unidades de medida"
        />
      </View>

      <TodoForm
        useUnits={list.useUnits}
        submitLabel="Agregar"
        onSubmit={(draft) => addTodo(list.id, draft)}
      />

      <Text style={styles.counter}>
        {pendingCount === 1
          ? "Falta 1 tarea por completar"
          : `Faltan ${pendingCount} tareas por completar`}
      </Text>

      {/* FlatList solo dibuja los elementos visibles: eficiente para listas largas */}
      <FlatList
        data={list.todos}
        keyExtractor={(todo) => todo.id}
        renderItem={({ item }) => (
          <TodoItem
            todo={item}
            useUnits={list.useUnits}
            onToggle={() => toggleTodo(list.id, item.id)}
            onEdit={(draft) => editTodo(list.id, item.id, draft)}
            onDelete={() => deleteTodo(list.id, item.id)}
          />
        )}
        ListEmptyComponent={
          <Text style={styles.empty}>No hay tareas. ¡Agrega la primera!</Text>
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
  // Fila del interruptor: texto a la izquierda, Switch a la derecha
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  switchLabel: {
    fontSize: 16,
  },
  counter: {
    fontSize: 14,
    color: "#555",
    marginTop: 12,
    marginBottom: 12,
  },
  empty: {
    textAlign: "center",
    color: "#999",
    marginTop: 32,
  },
});
