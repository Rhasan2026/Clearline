/**
 * RFC 4180 CSV cell escaping with formula-injection neutralization.
 * Prefixes cells beginning with =, +, -, @, tab, or CR with a single quote
 * so spreadsheet apps never evaluate untrusted user input as a formula.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildCsv(rows: Array<Array<unknown>>): string {
  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
