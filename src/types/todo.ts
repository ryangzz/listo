/**
 * todo.ts
 *
 * Responsabilidad: definir la "forma" de los datos de la app (tareas y listas).
 * Capa: TIPOS. No contiene lógica, solo definiciones de TypeScript.
 * Se comunica con: todo el proyecto lo importa (reducer, context, almacenamiento,
 * componentes y pantallas), así todos hablan el mismo "idioma" de datos.
 * Usa UnitId de src/constants/units.ts.
 *
 * Importante: estos datos se guardan en el dispositivo (src/storage/).
 * Si cambias su forma:
 *   1. Actualiza la validación en src/storage/validation.ts.
 *   2. Sube la versión de la clave en src/storage/todoStorage.ts.
 *   3. Agrega una migración en src/storage/migrations.ts para convertir los
 *      datos de la versión anterior (¡los usuarios no deben perder nada!).
 */

import type { UnitId } from "@/constants/units";

// Una tarea individual dentro de una lista.
export type Todo = {
  id: string; // Identificador único (lo usa FlatList como "key")
  text: string; // Texto que escribió el usuario
  completed: boolean; // true si la tarea ya se marcó como hecha
  // Cantidad opcional (siempre mayor que 0). null = sin cantidad.
  quantity: number | null;
  // Id de la unidad de medida (por ejemplo "kilogram"), nunca su texto.
  // Se conserva aunque la lista tenga las unidades apagadas.
  unitId: UnitId;
};

// Los datos que el usuario escribe al crear o editar una tarea
// (lo que llega desde TodoForm). No incluye id ni completed.
export type TodoDraft = {
  text: string;
  quantity: number | null;
  unitId: UnitId;
};

// Una lista de tareas. Cada lista guarda sus propias tareas dentro.
export type TodoList = {
  id: string; // Identificador único de la lista (va en la URL: /list/<id>)
  name: string; // Nombre visible, por ejemplo "Supermercado"
  // Fecha de creación como texto ISO, por ejemplo "2026-12-01T18:30:00.000Z".
  // Usamos texto (y no un objeto Date) porque se guarda como JSON, y JSON no
  // tiene fechas: un Date se convertiría en texto de todas formas al guardar.
  createdAt: string;
  // Ajuste "Usar unidades de medida". Si es false, las unidades se ocultan
  // (pero NO se borran de las tareas).
  useUnits: boolean;
  todos: Todo[]; // Tareas que pertenecen a esta lista
};
