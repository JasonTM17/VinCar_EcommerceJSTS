/**
 * CSV helpers shared by admin exports.
 *
 * Cells are quoted per RFC 4180 and any value starting with a formula trigger
 * (=, +, -, @) or a spreadsheet control prefix (tab/CR, optionally after
 * leading whitespace) is prefixed with a single quote so a spreadsheet cannot
 * execute it. UTF-8_BOM makes Excel on a Vietnamese locale read diacritics correctly.
 */
export const UTF8_BOM = '\uFEFF';

export function csvCell(value: string | number | bigint | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) || /^\s+[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvLine(cells: Array<string | number | bigint | null | undefined>): string {
  return cells.map(csvCell).join(',');
}
