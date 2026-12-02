/**
 * _layout.tsx (raíz)
 *
 * Responsabilidad: configurar lo que envuelve a TODAS las pantallas:
 *   1. <TodoProvider>: hace que el estado global esté disponible en cualquier
 *      pantalla (por eso va aquí, en lo más alto del árbol).
 *   2. <Stack>: el navegador de Expo Router. Apila pantallas una encima de
 *      otra y muestra el encabezado con el título y el botón "atrás".
 * Capa: PANTALLA (layout de navegación).
 * Se comunica con:
 *   - src/context/TodoContext.tsx → usa TodoProvider.
 *   - src/app/index.tsx y src/app/list/[id].tsx → las pantallas del Stack.
 */

import { Stack } from "expo-router";

import { TodoProvider } from "@/context/TodoContext";

export default function RootLayout() {
  return (
    <TodoProvider>
      <Stack>
        {/* Título fijo de la pantalla principal */}
        <Stack.Screen name="index" options={{ title: "Mis listas" }} />
        {/* El título del detalle lo pone la propia pantalla con el nombre de la lista */}
        <Stack.Screen name="list/[id]" options={{ title: "" }} />
      </Stack>
    </TodoProvider>
  );
}
