/**
 * TodoInput.tsx
 *
 * Responsabilidad: un campo de texto con un botón para AGREGAR algo nuevo
 * que solo necesita un texto (hoy: el nombre de una lista). Es genérico:
 * el texto de ayuda (placeholder) y la etiqueta del botón vienen por props.
 * Capa: COMPONENTE (reutilizable, no conoce el estado global).
 * Se comunica con:
 *   - src/app/index.tsx → para crear listas.
 *   Avisa al padre con onAdd(texto); el padre decide qué hacer con él.
 *   (Las tareas usan TodoForm.tsx, porque además llevan cantidad y unidad.)
 */

import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

type TodoInputProps = {
  onAdd: (text: string) => void; // Recibe el texto ya limpio (sin espacios extra)
  placeholder: string; // Texto de ayuda dentro del input
  buttonLabel?: string; // Texto del botón (opcional, por defecto "Agregar")
};

export default function TodoInput({
  onAdd,
  placeholder,
  buttonLabel = "Agregar",
}: TodoInputProps) {
  // Estado local: lo que el usuario va escribiendo en el input.
  const [text, setText] = useState("");

  // Se ejecuta al tocar el botón o al presionar "enter" en el teclado.
  const handleAdd = () => {
    const trimmed = text.trim(); // Quitamos espacios al inicio y al final
    if (trimmed === "") return; // No agregamos elementos vacíos
    onAdd(trimmed);
    setText(""); // Limpiamos el input para el siguiente
  };

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        value={text}
        onChangeText={setText}
        onSubmitEditing={handleAdd}
        returnKeyType="done"
      />
      <Pressable style={styles.button} onPress={handleAdd}>
        <Text style={styles.buttonText}>{buttonLabel}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row", // Input y botón uno al lado del otro
    gap: 8,
    marginBottom: 16,
  },
  input: {
    flex: 1, // El input ocupa todo el espacio que deja el botón
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  button: {
    backgroundColor: "#208AEF",
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  buttonText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 16,
  },
});
