/**
 * TodoForm.tsx
 *
 * Responsabilidad: formulario de una tarea con texto, cantidad opcional y
 * unidad de medida. Se usa para CREAR tareas (en la pantalla de detalle) y
 * para EDITARLAS (dentro de TodoItem).
 * Capa: COMPONENTE (reutilizable, no conoce el estado global).
 * Se comunica con:
 *   - src/components/UnitPicker.tsx → selector de unidad.
 *   - src/utils/quantity.ts → parseQuantity() valida la cantidad escrita y
 *     formatQuantity() la convierte en texto al editar.
 *   - src/app/list/[id].tsx → lo usa para crear tareas.
 *   - src/components/TodoItem.tsx → lo usa para editar una tarea.
 *   Avisa al padre con onSubmit(draft) cuando los datos son válidos.
 *
 * ¿Por qué un componente nuevo en lugar de ampliar TodoInput?
 *   TodoInput sigue sirviendo para crear LISTAS (solo un nombre). Meterle
 *   cantidad, unidad y modo edición lo volvería confuso para ese uso.
 *
 * Reglas:
 *   - El texto no puede estar vacío.
 *   - La cantidad puede quedar vacía; si se escribe, debe ser un número mayor
 *     que 0 (acepta "2.5" o "2,5"). Si no es válida se muestra un mensaje en
 *     rojo y el botón se desactiva.
 *   - Si la lista no usa unidades (useUnits = false), el selector se oculta.
 *     El reducer se encarga de usar Piezas en tareas nuevas y de conservar la
 *     unidad oculta al editar.
 */

import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import UnitPicker from "@/components/UnitPicker";
import { DEFAULT_UNIT_ID, type UnitId } from "@/constants/units";
import type { TodoDraft } from "@/types/todo";
import { formatQuantity, parseQuantity } from "@/utils/quantity";

type TodoFormProps = {
  useUnits: boolean; // ¿Mostrar el selector de unidad?
  onSubmit: (draft: TodoDraft) => void; // Recibe los datos ya validados
  submitLabel: string; // "Agregar" al crear, "Guardar" al editar
  initialDraft?: TodoDraft; // Valores iniciales (solo al editar)
  onCancel?: () => void; // Si se pasa, aparece el botón "Cancelar" (al editar)
};

export default function TodoForm({
  useUnits,
  onSubmit,
  submitLabel,
  initialDraft,
  onCancel,
}: TodoFormProps) {
  // Estado local del formulario. La cantidad se guarda como TEXTO mientras
  // el usuario escribe ("2," es un paso intermedio válido); solo se convierte
  // a número al enviar.
  const [text, setText] = useState(initialDraft?.text ?? "");
  const [quantityText, setQuantityText] = useState(
    formatQuantity(initialDraft?.quantity ?? null)
  );
  const [unitId, setUnitId] = useState<UnitId>(
    initialDraft?.unitId ?? DEFAULT_UNIT_ID
  );

  // Revisamos la cantidad en cada render para mostrar el error al momento.
  const quantityResult = parseQuantity(quantityText);
  const canSubmit = text.trim() !== "" && quantityResult.ok;

  const handleSubmit = () => {
    // Doble revisión: TypeScript necesita `quantityResult.ok` para saber que
    // existe `quantityResult.value`.
    if (!canSubmit || !quantityResult.ok) return;
    onSubmit({ text: text.trim(), quantity: quantityResult.value, unitId });
    // Al crear, limpiamos texto y cantidad para la siguiente tarea. La unidad
    // se queda (suele repetirse, por ejemplo varias cosas en kg).
    setText("");
    setQuantityText("");
  };

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        placeholder="Escribe una tarea..."
        value={text}
        onChangeText={setText}
        onSubmitEditing={handleSubmit}
        returnKeyType="done"
        autoFocus={initialDraft !== undefined} // Al editar, abre el teclado
        accessibilityLabel="Texto de la tarea"
      />

      <View style={styles.row}>
        <TextInput
          style={[styles.input, styles.quantityInput]}
          placeholder="Cantidad"
          value={quantityText}
          onChangeText={setQuantityText}
          keyboardType="decimal-pad" // Teclado de números con separador decimal
          accessibilityLabel="Cantidad (opcional)"
        />
        {/* El selector solo aparece si la lista usa unidades */}
        {useUnits && <UnitPicker value={unitId} onChange={setUnitId} />}
      </View>

      {/* Mensaje de error de la cantidad. accessibilityLiveRegion hace que
          TalkBack (Android) lo lea en cuanto aparece. */}
      {!quantityResult.ok && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {quantityResult.error}
        </Text>
      )}

      <View style={styles.buttons}>
        {onCancel && (
          <Pressable
            style={styles.button}
            onPress={onCancel}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancelar</Text>
          </Pressable>
        )}
        <Pressable
          style={[styles.button, styles.submitButton, !canSubmit && styles.disabled]}
          onPress={handleSubmit}
          disabled={!canSubmit}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSubmit }}
        >
          <Text style={styles.submitText}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Sin flex: 1 → el formulario solo ocupa la altura de su contenido (si no,
  // en la pantalla de detalle le quitaría espacio a la lista de tareas).
  container: {
    gap: 8,
  },
  row: {
    flexDirection: "row", // Cantidad y unidad una al lado de la otra
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  quantityInput: {
    width: 110, // Ancho fijo: el selector de unidad toma el resto
  },
  error: {
    color: "#E53935",
    fontSize: 13,
  },
  buttons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
  },
  button: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  submitButton: {
    backgroundColor: "#208AEF",
  },
  // Se ve "apagado" cuando no se puede enviar
  disabled: {
    opacity: 0.4,
  },
  submitText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 16,
  },
  cancelText: {
    color: "#666",
    fontWeight: "bold",
    fontSize: 16,
  },
});
