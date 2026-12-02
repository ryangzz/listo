/**
 * units.ts
 *
 * Responsabilidad: catálogo de unidades de medida que se pueden usar en las
 * tareas (kg, L, pza...), agrupadas por categoría.
 * Capa: CONSTANTES (datos fijos de la app, sin estado ni pantalla).
 * Se comunica con:
 *   - src/types/todo.ts → usa el tipo UnitId.
 *   - src/context/todoReducer.ts → usa DEFAULT_UNIT_ID.
 *   - src/storage/validation.ts → usa isUnitId para validar datos guardados.
 *   - src/utils/quantity.ts → busca la abreviatura para mostrar "2.5 kg".
 *   - src/components/UnitPicker.tsx → muestra UNIT_SECTIONS en el selector.
 *
 * ¿Por qué en el estado se guarda solo el `id` y nunca el texto?
 *   El id ("kilogram") es estable: nunca cambia. El texto ("Kilogramos",
 *   "kg") es solo para mostrar. Si mañana corregimos un nombre o traducimos la
 *   app, las tareas ya guardadas siguen funcionando porque apuntan al id.
 *
 * REGLAS para modificar este archivo:
 *   - NUNCA cambies ni borres un `id` existente: hay tareas guardadas en los
 *     teléfonos que lo usan, y dejarían de ser válidas.
 *   - Sí puedes cambiar `name` y `abbreviation` libremente.
 *   - Para agregar una unidad: añade un objeto a UNITS con un id nuevo (en
 *     inglés, minúsculas y guion bajo) y una categoría existente.
 */

// ---------------------------------------------------------------------------
// Categorías (en el orden en que aparecen en el selector)
// ---------------------------------------------------------------------------

export const UNIT_CATEGORIES = [
  { id: "count", name: "Conteo" },
  { id: "weight", name: "Peso" },
  { id: "volume", name: "Volumen" },
  { id: "length", name: "Longitud" },
  { id: "area", name: "Área" },
  { id: "time", name: "Tiempo" },
] as const;

export type UnitCategoryId = (typeof UNIT_CATEGORIES)[number]["id"];

// ---------------------------------------------------------------------------
// Unidades
// ---------------------------------------------------------------------------

export type Unit = {
  id: string; // Identificador estable que se guarda en el estado
  name: string; // Nombre completo, se muestra en el selector
  abbreviation: string; // Abreviatura, se muestra en la tarea ("2.5 kg")
  category: UnitCategoryId;
};

// `as const` hace que TypeScript recuerde cada id exacto ("piece", "kilogram"...)
// y `satisfies` revisa que cada objeto tenga la forma de Unit.
export const UNITS = [
  // Conteo
  { id: "piece", name: "Piezas", abbreviation: "pza", category: "count" },
  { id: "serving", name: "Servicios", abbreviation: "serv", category: "count" },
  { id: "package", name: "Paquetes", abbreviation: "paq", category: "count" },
  { id: "box", name: "Cajas", abbreviation: "caja", category: "count" },
  { id: "dozen", name: "Docenas", abbreviation: "doc", category: "count" },
  // Peso
  { id: "kilogram", name: "Kilogramos", abbreviation: "kg", category: "weight" },
  { id: "gram", name: "Gramos", abbreviation: "g", category: "weight" },
  { id: "milligram", name: "Miligramos", abbreviation: "mg", category: "weight" },
  // Volumen
  { id: "liter", name: "Litros", abbreviation: "L", category: "volume" },
  { id: "milliliter", name: "Mililitros", abbreviation: "mL", category: "volume" },
  { id: "cubic_meter", name: "Metros cúbicos", abbreviation: "m³", category: "volume" },
  // Longitud
  { id: "kilometer", name: "Kilómetros", abbreviation: "km", category: "length" },
  { id: "meter", name: "Metros", abbreviation: "m", category: "length" },
  { id: "centimeter", name: "Centímetros", abbreviation: "cm", category: "length" },
  { id: "millimeter", name: "Milímetros", abbreviation: "mm", category: "length" },
  { id: "inch", name: "Pulgadas", abbreviation: "in", category: "length" },
  // Área
  { id: "square_meter", name: "Metros cuadrados", abbreviation: "m²", category: "area" },
  // Tiempo
  { id: "hour", name: "Horas", abbreviation: "h", category: "time" },
] as const satisfies readonly Unit[];

// Unión de todos los ids válidos: "piece" | "serving" | ... | "hour".
export type UnitId = (typeof UNITS)[number]["id"];

// Unidad que se usa si el usuario no elige otra (o si la lista no usa unidades).
export const DEFAULT_UNIT_ID: UnitId = "piece";

// ---------------------------------------------------------------------------
// Funciones de ayuda
// ---------------------------------------------------------------------------

// Busca una unidad por su id. Devuelve undefined si no existe.
export function getUnit(unitId: string): Unit | undefined {
  return UNITS.find((unit) => unit.id === unitId);
}

// true si `value` es uno de los ids del catálogo. Se usa para validar datos
// guardados en el dispositivo (que podrían estar corruptos).
export function isUnitId(value: unknown): value is UnitId {
  return typeof value === "string" && getUnit(value) !== undefined;
}

// Las unidades agrupadas por categoría, con la forma que necesita SectionList:
// [{ title: "Conteo", data: [Piezas, Servicios, ...] }, ...]
export const UNIT_SECTIONS = UNIT_CATEGORIES.map((category) => ({
  title: category.name,
  data: UNITS.filter((unit) => unit.category === category.id),
}));
