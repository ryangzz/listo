/**
 * TodoItem.tsx
 *
 * Responsabilidad: mostrar UNA tarea. Tiene dos modos:
 *   - Normal: texto (tocar = completar/descompletar), la cantidad ("2.5 kg",
 *     o solo "2.5" si la lista no usa unidades) y botones de ícono para
 *     editar (lápiz) y eliminar (bote de basura).
 *   - Edición: usa TodoForm para cambiar texto, cantidad y unidad.
 * Capa: COMPONENTE (reutilizable, no conoce el estado global).
 * Se comunica con:
 *   - src/app/list/[id].tsx → la pantalla le pasa la tarea, el ajuste
 *     useUnits de la lista y las funciones.
 *   - src/components/IconButton.tsx → botones de editar y eliminar.
 *   - src/components/TodoForm.tsx → lo muestra en modo edición.
 *   - src/utils/quantity.ts → formatTodoAmount() arma el texto de la cantidad.
 *
 * Nota de diseño: si estamos editando o no es estado LOCAL (useState), porque
 * solo le importa a este componente. Los datos de la tarea son estado GLOBAL
 * (viven en el Context) porque se guardan y los comparten varias pantallas.
 */

import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import IconButton from "@/components/IconButton";
import TodoForm from "@/components/TodoForm";
import type { Todo, TodoDraft } from "@/types/todo";
import { formatTodoAmount } from "@/utils/quantity";

type TodoItemProps = {
  todo: Todo;
  useUnits: boolean; // Ajuste de la lista: ¿mostrar la unidad?
  onToggle: () => void;
  onEdit: (draft: TodoDraft) => void;
  onDelete: () => void;
};

export default function TodoItem({
  todo,
  useUnits,
  onToggle,
  onEdit,
  onDelete,
}: TodoItemProps) {
  // true mientras el usuario está editando esta tarea.
  const [isEditing, setIsEditing] = useState(false);

  // --- Modo edición ---------------------------------------------------------
  if (isEditing) {
    return (
      <View style={[styles.container, styles.editing]}>
        <TodoForm
          useUnits={useUnits}
          submitLabel="Guardar"
          initialDraft={{
            text: todo.text,
            quantity: todo.quantity,
            unitId: todo.unitId,
          }}
          onSubmit={(draft) => {
            onEdit(draft);
            setIsEditing(false);
          }}
          onCancel={() => setIsEditing(false)}
        />
      </View>
    );
  }

  // --- Modo normal ----------------------------------------------------------
  // "" si no hay cantidad; "2.5" o "2.5 kg" según el ajuste de la lista.
  const amount = formatTodoAmount(todo.quantity, todo.unitId, useUnits);

  // El texto y los botones de ícono son hermanos (no anidados), así el lector
  // de pantalla puede llegar a cada uno por separado.
  return (
    <View style={styles.container}>
      {/* Al tocar el texto se marca/desmarca la tarea como completada */}
      <Pressable style={styles.textArea} onPress={onToggle}>
        <Text style={[styles.text, todo.completed && styles.textCompleted]}>
          {todo.completed ? "✓ " : "○ "}
          {todo.text}
        </Text>
        {amount !== "" && (
          <Text style={[styles.amount, todo.completed && styles.textCompleted]}>
            {amount}
          </Text>
        )}
      </Pressable>

      <IconButton
        icon="edit"
        accessibilityLabel={`Editar la tarea ${todo.text}`}
        onPress={() => setIsEditing(true)}
      />

      <IconButton
        icon="delete"
        color="#E53935"
        accessibilityLabel={`Eliminar la tarea ${todo.text}`}
        onPress={onDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 8,
    paddingVertical: 4, // Más bajo: los IconButton ya miden 44 de alto
    paddingLeft: 12,
    paddingRight: 4,
    marginBottom: 8,
  },
  // En modo edición la tarjeta pasa a columna para que el formulario ocupe
  // todo el ancho, con padding parejo alrededor.
  editing: {
    flexDirection: "column",
    alignItems: "stretch",
    padding: 12,
  },
  textArea: {
    flex: 1, // El texto ocupa todo el ancho menos los botones
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  text: {
    flex: 1, // El texto se ajusta y deja espacio a la cantidad
    fontSize: 16,
  },
  // Cantidad a la derecha del texto, en gris
  amount: {
    fontSize: 15,
    color: "#666",
    fontWeight: "600",
  },
  // Estilo extra que solo se aplica si la tarea está completada
  textCompleted: {
    textDecorationLine: "line-through",
    color: "#999",
  },
});
