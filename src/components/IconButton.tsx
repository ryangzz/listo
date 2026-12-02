/**
 * IconButton.tsx
 *
 * Responsabilidad: un botón que solo muestra un ícono (sin texto), accesible
 * y con un área tocable cómoda.
 * Capa: COMPONENTE (reutilizable, sin estado global).
 * Se comunica con:
 *   - src/components/Icon.tsx → dibuja el ícono.
 *   - src/components/TodoItem.tsx y src/components/TodoListItem.tsx → lo usan
 *     para los botones de editar/renombrar y eliminar.
 *
 * Decisiones de accesibilidad:
 *   - accessibilityLabel es OBLIGATORIO: como el botón no tiene texto, el
 *     lector de pantalla (VoiceOver / TalkBack) necesita algo que decir, por
 *     ejemplo "Eliminar la lista Supermercado".
 *   - accessibilityRole="button": el lector anuncia que es un botón.
 *   - Área tocable de 44x44 como mínimo (recomendación de Apple y Google),
 *     aunque el ícono mida 22. Lo logramos con minWidth/minHeight: así el área
 *     extra se ve en el diseño y no se "encima" con otros botones (cosa que sí
 *     podría pasar con hitSlop).
 */

import { Pressable, StyleSheet, type ColorValue } from "react-native";

import Icon, { type IconName } from "@/components/Icon";

type IconButtonProps = {
  icon: IconName; // Qué ícono mostrar
  accessibilityLabel: string; // Qué dice el lector de pantalla (obligatorio)
  onPress: () => void;
  color?: ColorValue; // Opcional: por defecto, gris oscuro
};

export default function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  color,
}: IconButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      // `pressed` es true mientras el dedo está encima: mostramos un fondo
      // gris claro para que el usuario note que el botón respondió.
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 44, // Área tocable mínima recomendada
    minHeight: 44,
    alignItems: "center", // Ícono centrado dentro del área
    justifyContent: "center",
    borderRadius: 22, // Fondo circular al presionar
  },
  pressed: {
    backgroundColor: "#0000001a", // Negro al 10% de opacidad
  },
});
