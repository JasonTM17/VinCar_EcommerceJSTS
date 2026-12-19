export type CsvCell = string | number | null | undefined;

export function serializeCsv(headers: string[], rows: CsvCell[][]): string {
  const escapeCell = (value: CsvCell) => {
    let text = String(value ?? "");
    // Neutralize CSV formula injection: cells starting with = + - @ or tab
    // would be evaluated as formulas by spreadsheet apps — prefix with '.
    if (/^[=+\-@\t]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.map(escapeCell).join(","), ...rows.map((row) => row.map(escapeCell).join(","))].join("\r\n");
}

/** Downloads rows as UTF-8 BOM CSV for Excel without pulling in a UI shell. */
export function downloadCsvFile(filename: string, headers: string[], rows: CsvCell[][]): void {
  const csv = serializeCsv(headers, rows);
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
