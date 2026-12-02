/**
 * UnitPicker.tsx
 *
 * Responsabilidad: selector de unidad de medida. Muestra la unidad elegida
 * como un botón ("Kilogramos (kg) ▾") y, al tocarlo, abre una ventana (Modal)
 * desde abajo con todas las unidades agrupadas por categoría (SectionList).
 * Capa: COMPONENTE (reutilizable, no conoce el estado global).
 * Se comunica con:
 *   - src/constants/units.ts → UNIT_SECTIONS (lista agrupada) y getUnit.
 *   - src/components/TodoForm.tsx → lo usa al crear y editar tareas.
 *   Recibe la unidad actual (value) y avisa la nueva con onChange(unitId).
 *
 * ¿Por qué un componente propio y no una librería de "picker"?
 *   React Native ya no incluye un Picker, y la regla del proyecto es no
 *   instalar librerías sin necesidad. Con Modal + SectionList (ambos de React
 *   Native) funciona igual en iOS, Android y web, y podemos agrupar por
 *   categoría, cosa que un picker nativo no hace.
 */

import { useState } from "react";
import { Modal, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { getUnit, UNIT_SECTIONS, type UnitId } from "@/constants/units";

type UnitPickerProps = {
  value: UnitId; // Unidad elegida actualmente
  onChange: (unitId: UnitId) => void; // Se llama al elegir otra
};

export default function UnitPicker({ value, onChange }: UnitPickerProps) {
  // true mientras la ventana de selección está abierta.
  const [isOpen, setIsOpen] = useState(false);
  // Márgenes seguros del teléfono (por ejemplo, la barra de gestos de abajo),
  // para que la última unidad no quede tapada.
  const insets = useSafeAreaInsets();

  const selected = getUnit(value);
  const selectedLabel = selected
    ? `${selected.name} (${selected.abbreviation})`
    : "Elegir unidad";

  // Elegir una unidad: avisamos al padre y cerramos la ventana.
  const handleSelect = (unitId: UnitId) => {
    onChange(unitId);
    setIsOpen(false);
  };

  return (
    <>
      {/* Botón que muestra la unidad actual y abre el selector */}
      <Pressable
        style={({ pressed }) => [styles.field, pressed && styles.fieldPressed]}
        onPress={() => setIsOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Unidad de medida: ${selectedLabel}. Toca para cambiarla`}
      >
        <Text style={styles.fieldText} numberOfLines={1}>
          {selectedLabel}
        </Text>
        <Text style={styles.fieldArrow}>▾</Text>
      </Pressable>

      {/* Ventana de selección.
          - transparent: deja ver el fondo oscurecido detrás.
          - animationType="slide": entra deslizándose desde abajo.
          - onRequestClose: botón "atrás" de Android cierra la ventana. */}
      <Modal
        visible={isOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsOpen(false)}
      >
        <View style={styles.backdrop}>
          {/* Tocar fuera de la hoja también cierra. Se oculta al lector de
              pantalla porque ya existe el botón "Cerrar". */}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsOpen(false)}
            accessible={false}
            importantForAccessibility="no"
          />

          <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.header}>
              <Text style={styles.headerTitle} accessibilityRole="header">
                Unidad de medida
              </Text>
              <Pressable
                style={styles.closeButton}
                onPress={() => setIsOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Cerrar selector de unidad"
              >
                <Text style={styles.closeText}>Cerrar</Text>
              </Pressable>
            </View>

            {/* SectionList: como FlatList, pero con encabezados por grupo */}
            <SectionList
              sections={UNIT_SECTIONS}
              keyExtractor={(unit) => unit.id}
              stickySectionHeadersEnabled // El título del grupo queda fijo al hacer scroll
              renderSectionHeader={({ section }) => (
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  {section.title}
                </Text>
              )}
              renderItem={({ item }) => {
                const isSelected = item.id === value;
                return (
                  <Pressable
                    style={({ pressed }) => [
                      styles.option,
                      isSelected && styles.optionSelected,
                      pressed && styles.optionPressed,
                    ]}
                    onPress={() => handleSelect(item.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name} (${item.abbreviation})`}
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Text style={styles.optionText}>
                      {item.name} ({item.abbreviation})
                    </Text>
                    {isSelected && <Text style={styles.check}>✓</Text>}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // --- Botón que abre el selector ---
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: "#fff",
  },
  fieldPressed: {
    backgroundColor: "#f0f0f0",
  },
  fieldText: {
    flex: 1,
    fontSize: 16,
  },
  fieldArrow: {
    fontSize: 16,
    color: "#666",
    marginLeft: 6,
  },
  // --- Ventana ---
  backdrop: {
    flex: 1,
    justifyContent: "flex-end", // La hoja se pega abajo
    backgroundColor: "#00000066", // Negro al 40%: oscurece lo de atrás
  },
  sheet: {
    maxHeight: "70%",
    backgroundColor: "#fff",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "600",
  },
  closeButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  closeText: {
    color: "#208AEF",
    fontWeight: "bold",
    fontSize: 16,
  },
  sectionTitle: {
    backgroundColor: "#f2f2f2",
    paddingHorizontal: 16,
    paddingVertical: 6,
    fontSize: 13,
    fontWeight: "600",
    color: "#666",
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: 16,
  },
  optionSelected: {
    backgroundColor: "#e8f2fd",
  },
  optionPressed: {
    backgroundColor: "#dde9f7",
  },
  optionText: {
    flex: 1,
    fontSize: 16,
  },
  check: {
    color: "#208AEF",
    fontSize: 18,
    fontWeight: "bold",
  },
});
