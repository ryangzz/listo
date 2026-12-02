/**
 * formatDate.ts
 *
 * Responsabilidad: convertir una fecha ISO ("2026-12-01T20:35:20.000Z") en un
 * texto corto en español de México con hora en formato 24 horas:
 * "1 dic 2026, 14:35:20".
 * Capa: UTILIDADES (función pura, sin estado ni pantalla).
 * Se comunica con: src/components/TodoListItem.tsx (muestra la fecha de
 * creación de cada lista).
 *
 * ¿Por qué no usar Intl.DateTimeFormat("es-MX")?
 *   Funciona, pero el resultado exacto depende de cada plataforma: unas ponen
 *   "1 dic 2026", otras "1 dic. 2026" o "1 de dic de 2026", y algunas usan
 *   "2:35 p.m." en lugar de 24 horas. Con nuestra propia tabla de meses el
 *   texto es idéntico en iOS, Android y web.
 */

// Abreviaturas de los meses. getMonth() devuelve 0 para enero, 1 para febrero...
const MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

// Agrega un cero a la izquierda si hace falta: 5 → "05", 14 → "14".
function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Devuelve la fecha como "1 dic 2026, 14:35:20" en la zona horaria del
 * dispositivo. Si el texto recibido no es una fecha válida, devuelve "".
 */
export function formatDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return ""; // Fecha inválida

  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  const hours = twoDigits(date.getHours()); // 0–23: formato 24 horas
  const minutes = twoDigits(date.getMinutes());
  const seconds = twoDigits(date.getSeconds());
  return `${day} ${month} ${year}, ${hours}:${minutes}:${seconds}`;
}
