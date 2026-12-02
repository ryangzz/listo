/**
 * Icon.tsx
 *
 * Responsabilidad: dibujar un ícono que se vea bien en iOS, Android y web,
 * usando nombres propios de la app ("edit", "delete"...) en lugar de los
 * nombres de cada plataforma.
 * Capa: COMPONENTE (visual, sin estado).
 * Se comunica con:
 *   - expo-symbols → la librería que realmente dibuja el ícono.
 *   - src/components/IconButton.tsx → lo usa dentro de cada botón de ícono.
 *   - src/components/TodoListItem.tsx → lo usa para el chevron (›) decorativo.
 *
 * ¿Por qué expo-symbols?
 *   - Ya viene instalado y es parte del SDK de Expo, así que funciona en Expo Go.
 *   - En iOS usa los íconos nativos de Apple (SF Symbols).
 *   - En Android y web usa Material Symbols de Google (como una fuente).
 *   El problema: cada plataforma llama distinto a cada ícono (iOS "trash",
 *   Android/web "delete"). Este archivo guarda esa "traducción" en UN solo
 *   lugar, para que el resto de la app solo escriba <Icon name="delete" />.
 *
 * Para agregar un ícono nuevo: añade una entrada a ICONS con su nombre en
 * SF Symbols (ios) y en Material Symbols (android y web).
 */

import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ColorValue } from "react-native";

// Tabla de traducción: nombre en la app → nombre en cada plataforma.
// `satisfies` le pide a TypeScript que verifique que cada nombre exista de
// verdad en SF Symbols y en Material Symbols (si escribes mal uno, da error).
const ICONS = {
  edit: { ios: "pencil", android: "edit", web: "edit" },
  delete: { ios: "trash", android: "delete", web: "delete" },
  "chevron-right": {
    ios: "chevron.right",
    android: "chevron_right",
    web: "chevron_right",
  },
} satisfies Record<string, SymbolViewProps["name"]>;

// Unión de los nombres válidos: "edit" | "delete" | "chevron-right".
export type IconName = keyof typeof ICONS;

// Gris oscuro por defecto para todos los íconos.
export const DEFAULT_ICON_COLOR = "#444";

type IconProps = {
  name: IconName;
  size?: number;
  color?: ColorValue;
};

export default function Icon({
  name,
  size = 22,
  color = DEFAULT_ICON_COLOR,
}: IconProps) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />;
}
