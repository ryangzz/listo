/**
 * InlineEditor.tsx
 *
 * Responsabilidad: editar un texto "en el lugar": muestra un TextInput con
 * botones "Guardar" y "Cancelar". No permite guardar texto vacío.
 * Capa: COMPONENTE (reutilizable, no conoce el estado global).
 * Se comunica con:
 *   - src/components/TodoListItem.tsx → para renombrar una lista.
 *   Recibe el texto inicial y avisa al padre con onSave / onCancel.
 *   (Las tareas se editan con TodoForm.tsx, porque llevan cantidad y unidad.)
 */

import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

type InlineEditorProps = {
  initialValue: string; // Texto con el que empieza el input
  onSave: (newValue: string) => void; // Se llama con el texto ya limpio
  onCancel: () => void; // Se llama al descartar los cambios
};

export default function InlineEditor({
  initialValue,
  onSave,
  onCancel,
}: InlineEditorProps) {
  // Borrador local: lo que el usuario escribe mientras edita.
  // Solo se envía al padre (y al estado global) al presionar "Guardar".
  const [draft, setDraft] = useState(initialValue);

  // El botón "Guardar" se desactiva si el texto está vacío o solo tiene espacios.
  const canSave = draft.trim() !== "";

  const handleSave = () => {
    if (!canSave) return;
    onSave(draft.trim());
  };

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={handleSave}
        autoFocus // Abre el teclado automáticamente al entrar en modo edición
        returnKeyType="done"
      />
      <View style={styles.buttons}>
        <Pressable
          style={[styles.button, !canSave && styles.buttonDisabled]}
          onPress={handleSave}
          disabled={!canSave}
        >
          <Text style={styles.saveText}>Guardar</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={onCancel}>
          <Text style={styles.cancelText}>Cancelar</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: "#208AEF",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
  },
  buttons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  button: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  // Se ve "apagado" cuando no se puede guardar
  buttonDisabled: {
    opacity: 0.4,
  },
  saveText: {
    color: "#208AEF",
    fontWeight: "bold",
  },
  cancelText: {
    color: "#666",
    fontWeight: "bold",
  },
});
