import { FinancialDecimal } from '../finance';

export class CsvLimit extends Error {}
export const maxBytes = 64 * 1024 * 1024;
type Numeric = { decimal: string };
export type Cell = string | number | null | undefined | Numeric;
export type Separator = ',' | ';';

// Only a verified numeric cell may start with a minus without the spreadsheet guard.
export function numeric(value?: string | null): Numeric | null {
  if (value == null) return null;
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?(?:e[+-]?\d{1,3})?$/.test(value)) throw Error('Invalid report number');
  return { decimal: value.includes('e') ? new FinancialDecimal(value).toFixed() : value };
}

function encode(cell: Cell): string {
  if (cell == null) return '';
  if (typeof cell === 'number') {
    if (!Number.isSafeInteger(cell)) throw Error('Expected integer');
    return String(cell);
  }
  if (typeof cell !== 'string') {
    // Reject malformed wire objects even if they look like internal numeric cells.
    if (typeof cell.decimal !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(cell.decimal)) throw Error('Invalid numeric cell');
    return cell.decimal;
  }
  // Excel can trim controls, BOMs and invisible formatting before recognizing formulas.
  const text = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠\t\r\n]/u.test(cell) ? "'" + cell : cell;
  return '"' + text.replaceAll('"','""') + '"';
}

export function csv(header: string[], rows: Iterable<Cell[]>, separator: Separator = ',') {
  const parts = ['\uFEFF'];
  let size = 3;
  function line(fields: Cell[]) {
    if (fields.length !== header.length) throw Error('Unexpected report columns');
    const text = fields.map(encode).join(separator) + '\r\n';
    size += Buffer.byteLength(text);
    if (size > maxBytes) throw new CsvLimit();
    parts.push(text);
  }
  line(header);
  for (const row of rows) line(row);
  return parts.join('');
}
