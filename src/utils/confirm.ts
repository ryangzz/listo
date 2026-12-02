/**
 * confirm.ts
 *
 * Responsabilidad: mostrar un diálogo "¿Seguro?" antes de una acción
 * destructiva (como eliminar una lista) y ejecutarla solo si el usuario acepta.
 * Capa: UTILIDADES (funciones de apoyo sin estado y sin pantalla propia).
 * Se comunica con: src/app/index.tsx (lo usa antes de eliminar una lista).
 *
 * ¿Por qué no llamar a Alert.alert directamente?
 *   En iOS y Android, Alert.alert muestra un diálogo nativo con botones.
 *   Pero en la versión web (react-native-web), Alert.alert NO HACE NADA: el
 *   diálogo no aparece y la acción nunca se confirmaría. Por eso en web usamos
 *   window.confirm, el diálogo propio del navegador.
 */

import { Alert, Platform } from "react-native";

export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void
): void {
  if (Platform.OS === "web") {
    // window.confirm devuelve true si el usuario presiona "Aceptar".
    if (window.confirm(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }

  Alert.alert(title, message, [
    { text: "Cancelar", style: "cancel" }, // No hace nada, solo cierra
    { text: "Eliminar", style: "destructive", onPress: onConfirm },
  ]);
}
