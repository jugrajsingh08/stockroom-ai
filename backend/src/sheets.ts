import * as XLSX from "xlsx";
import { Failure } from "./services.js";
export function workbook(
  kind: "inventory" | "sales",
  format: "csv" | "xlsx",
  rows: Record<string, unknown>[],
): Buffer {
  const header =
    kind === "sales"
      ? ["sku", "quantity", "unit_price", "sold_on"]
      : ["sku", "stock"];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      header,
      ...rows.map((r) => header.map((h) => r[h])),
    ]),
    kind,
  );
  const file = XLSX.write(book, { type: "buffer", bookType: format });

  return file;
}
export function parseSheet(buffer: Buffer): unknown[] {
  try {
    if (!buffer.length || buffer.length > 2097152) throw Error();
    const book = XLSX.read(buffer, {
      type: "buffer",
      raw: true,
      sheetRows: 5002,
      sheets: 0,
      cellFormula: true,
    });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet?.["!ref"]) throw Error();
    const range = XLSX.utils.decode_range(sheet["!fullref"] ?? sheet["!ref"]);
    if (range.e.c > 5 || range.e.r > 5000)
      throw new Failure(
        400,
        "Use at most 5,000 rows and the template columns.",
      );
    if (Object.values(sheet).some((cell) => cell?.f))
      throw new Failure(
        400,
        "Remove spreadsheet formulas and upload plain values.",
      );
    return XLSX.utils.sheet_to_json(sheet, { defval: null });
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure(400, "Invalid or empty spreadsheet. Use CSV or XLSX.");
  }
}
