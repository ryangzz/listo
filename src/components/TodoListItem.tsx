/**
 * TodoListItem.tsx
 *
 * Responsabilidad: mostrar UNA lista en la pantalla principal: su nombre,
 * cuántas tareas pendientes tiene, su fecha de creación, botones de ícono
 * para renombrar (lápiz) y
 * eliminar (bote de basura) y un chevron (›) que indica que la fila se abre.
 * Tocar la fila abre la lista.
 * Capa: COMPONENTE (reutilizable, no conoce el estado global ni la navegación).
 * Se comunica con:
 *   - src/app/index.tsx → la pantalla le pasa la lista y las funciones.
 *   - src/components/IconButton.tsx → botones de renombrar y eliminar.
 *   - src/components/Icon.tsx → el chevron decorativo.
 *   - src/components/InlineEditor.tsx → lo muestra al renombrar.
 *   - src/utils/formatDate.ts → convierte createdAt en "1 dic 2026, 14:35:20".
 *
 * Nota de diseño: este componente NO navega por su cuenta; solo avisa con
 * onOpen(). La pantalla decide a dónde ir.
 *
 * ¿Cómo está armada la fila? (y por qué así, por accesibilidad)
 *
 *   ┌──────────────────────────────────────────────┐
 *   │ [ Área "Abrir": nombre + pendientes + fecha ] ✎  🗑  › │
 *   └──────────────────────────────────────────────┘
 *
 *   Las cuatro piezas son HERMANAS dentro de un View; ninguna está dentro de
 *   otra. Si la fila completa fuera un botón con los íconos ADENTRO:
 *     - En iOS, VoiceOver trata un botón como un solo elemento y no deja
 *       llegar a los botones internos.
 *     - En Android, TalkBack también podría agruparlos o leerlos dos veces.
 *   Al ser hermanas, el lector de pantalla recorre tres elementos claros:
 *   "Abrir la lista X, botón", "Renombrar la lista X, botón" y
 *   "Eliminar la lista X, botón". Funciona igual en iOS y Android.
 *
 *   El chevron también abre la lista al tocarlo, pero está oculto para el
 *   lector de pantalla (solo es decorativo, ya existe el botón "Abrir").
 *   Para que TODA la fila se vea presionada (y no solo un pedazo), guardamos
 *   un estado `isPressed` que encienden el área principal y el chevron.
 */

import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import Icon from "@/components/Icon";
import IconButton from "@/components/IconButton";
import InlineEditor from "@/components/InlineEditor";
import type { TodoList } from "@/types/todo";
import { formatDateTime } from "@/utils/formatDate";

type TodoListItemProps = {
  list: TodoList;
  onOpen: () => void; // Al tocar la fila (área principal o chevron)
  onRename: (newName: string) => void;
  onDelete: () => void; // La pantalla se encarga de pedir confirmación
};

export default function TodoListItem({
  list,
  onOpen,
  onRename,
  onDelete,
}: TodoListItemProps) {
  // true mientras el usuario está renombrando esta lista.
  const [isRenaming, setIsRenaming] = useState(false);
  // true mientras el dedo está sobre la parte de la fila que abre la lista.
  const [isPressed, setIsPressed] = useState(false);

  // Cuántas tareas de esta lista faltan por completar.
  const pendingCount = list.todos.filter((todo) => !todo.completed).length;
  const pendingText =
    pendingCount === 1 ? "1 pendiente" : `${pendingCount} pendientes`;
  // Fecha y hora de creación, por ejemplo "Creada el 1 dic 2026, 14:35:20".
  // Si la fecha no es válida, formatDateTime devuelve "" y no mostramos nada.
  const createdDate = formatDateTime(list.createdAt);
  const createdText = createdDate === "" ? "" : `Creada el ${createdDate}`;

  // Lo que dice el lector de pantalla, uniendo solo las partes que existen.
  // Ej.: "Abrir la lista Super, 2 pendientes, creada el 1 dic 2026, 14:35:20"
  const openLabel = [`Abrir la lista ${list.name}`, pendingText, createdText.toLowerCase()]
    .filter((part) => part !== "")
    .join(", ");

  // --- Modo renombrar -------------------------------------------------------
  // Aquí no hay nada que abra la lista: ni área tocable ni chevron. Solo están
  // el input, Guardar y Cancelar.
  if (isRenaming) {
    return (
      <View style={[styles.container, styles.editing]}>
        <InlineEditor
          initialValue={list.name}
          onSave={(newName) => {
            onRename(newName);
            setIsRenaming(false);
          }}
          onCancel={() => setIsRenaming(false)}
        />
      </View>
    );
  }

  // --- Modo normal ----------------------------------------------------------
  return (
    <View style={[styles.container, isPressed && styles.containerPressed]}>
      {/* Área principal: es el botón "Abrir" para el lector de pantalla.
          Como accessibilityLabel reemplaza al texto visible, incluimos también
          las pendientes y la fecha para no perder esa información. */}
      <Pressable
        style={styles.openArea}
        onPress={onOpen}
        onPressIn={() => setIsPressed(true)}
        onPressOut={() => setIsPressed(false)}
        accessibilityRole="button"
        accessibilityLabel={openLabel}
      >
        <Text style={styles.name}>{list.name}</Text>
        <Text style={styles.pending}>{pendingText}</Text>
        {createdText !== "" && <Text style={styles.created}>{createdText}</Text>}
      </Pressable>

      <IconButton
        icon="edit"
        accessibilityLabel={`Renombrar la lista ${list.name}`}
        onPress={() => setIsRenaming(true)}
      />

      <IconButton
        icon="delete"
        color="#E53935"
        accessibilityLabel={`Eliminar la lista ${list.name}`}
        onPress={onDelete}
      />

      {/* Chevron: indicador visual de "se puede abrir". También abre la lista
          al tocarlo, pero se oculta al lector de pantalla para no repetir el
          botón "Abrir":
            - accessible={false} → no es un elemento accesible por sí mismo.
            - accessibilityElementsHidden → lo oculta en iOS.
            - importantForAccessibility → lo oculta (con su contenido) en Android. */}
      <Pressable
        style={styles.chevron}
        onPress={onOpen}
        onPressIn={() => setIsPressed(true)}
        onPressOut={() => setIsPressed(false)}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon name="chevron-right" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 8,
    marginBottom: 8,
  },
  // Fondo azul claro en toda la fila mientras se presiona
  containerPressed: {
    backgroundColor: "#e8f2fd",
  },
  // En modo renombrar, el padding va en el contenedor (no hay área tocable)
  editing: {
    padding: 12,
  },
  // El padding vive DENTRO del área tocable: así tocar el borde izquierdo
  // o el espacio arriba/abajo del texto también abre la lista.
  openArea: {
    flex: 1, // Ocupa todo el ancho que dejan los íconos
    paddingVertical: 12,
    paddingLeft: 12,
  },
  name: {
    fontSize: 17,
    fontWeight: "600",
  },
  pending: {
    fontSize: 13,
    color: "#666",
    marginTop: 2,
  },
  // Texto más pequeño y gris claro: información secundaria
  created: {
    fontSize: 12,
    color: "#999",
    marginTop: 2,
  },
  chevron: {
    minHeight: 44,
    justifyContent: "center",
    paddingLeft: 4,
    paddingRight: 12,
  },
});
