/**
 * quantity.ts
 *
 * Responsabilidad: convertir la cantidad que escribe el usuario (texto) en un
 * número válido, y convertir la cantidad guardada en texto para mostrarla
 * ("2.5 kg", "3 pza" o solo "2.5").
 * Capa: UTILIDADES (funciones puras, sin estado ni pantalla; se prueban con Node).
 * Se comunica con:
 *   - src/constants/units.ts → busca la abreviatura de la unidad.
 *   - src/components/TodoForm.tsx → parseQuantity() y formatQuantity().
 *   - src/components/TodoItem.tsx → formatTodoAmount().
 */

import { getUnit, type UnitId } from "@/constants/units";

// Resultado de interpretar el texto de la cantidad:
//   - ok: true  → value es el número, o null si el campo estaba vacío.
//   - ok: false → error trae un mensaje para mostrar al usuario.
export type QuantityParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

// Formato aceptado (después de cambiar coma por punto):
//   "2", "2.5", "2.", ".5" y también con "-" adelante (para poder decir
//   "debe ser mayor que 0" en lugar de "no es un número").
// No acepta letras, espacios internos, "1e5", ni más de un separador ("1.000,5").
const NUMBER_PATTERN = /^-?(\d+\.?\d*|\.\d+)$/;

/**
 * Convierte el texto del campo "Cantidad" en un número.
 * Acepta punto o coma como separador decimal: "2.5" y "2,5" → 2.5.
 */
export function parseQuantity(text: string): QuantityParseResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, value: null }; // Sin cantidad: es válido

  const normalized = trimmed.replace(/,/g, "."); // Coma → punto
  if (!NUMBER_PATTERN.test(normalized)) {
    return { ok: false, error: "Escribe un número, por ejemplo 2 o 2.5" };
  }

  const value = Number(normalized);
  if (!(value > 0)) {
    return { ok: false, error: "La cantidad debe ser mayor que 0" };
  }
  return { ok: true, value };
}

/** Número → texto para el campo de edición. null → "" (campo vacío). */
export function formatQuantity(quantity: number | null): string {
  return quantity === null ? "" : String(quantity);
}

/**
 * Texto que se muestra en una tarea guardada:
 *   - sin cantidad                 → ""
 *   - lista SIN unidades           → "2.5"
 *   - lista CON unidades           → "2.5 kg"
 */
export function formatTodoAmount(
  quantity: number | null,
  unitId: UnitId,
  useUnits: boolean
): string {
  if (quantity === null) return "";
  const amount = formatQuantity(quantity);
  if (!useUnits) return amount;

  const unit = getUnit(unitId);
  return unit ? `${amount} ${unit.abbreviation}` : amount;
}
