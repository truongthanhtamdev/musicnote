import { db } from "./db";
import { todayISO } from "./format";
import { codePrefixFor } from "./class-code-rules";

/**
 * Mã lớp kế tiếp cho môn `subject` trong tháng hiện tại, VD "G2612005".
 * Gọi trong cùng transaction với lệnh INSERT để hai người bấm cùng lúc
 * không ra trùng mã.
 */
export function nextClassCode(subject: string, dateISO: string = todayISO()): string {
  const prefix = codePrefixFor(subject);
  const yymm = dateISO.slice(2, 4) + dateISO.slice(5, 7);
  const head = `${prefix}${yymm}`;
  const row = db
    .prepare(
      `SELECT MAX(CAST(substr(code, ?) AS INTEGER)) AS n FROM classes
        WHERE upper(code) GLOB ?`
    )
    .get(head.length + 1, `${head}[0-9][0-9][0-9]*`) as { n: number | null };
  const n = (row?.n ?? 0) + 1;
  return `${head}${String(n).padStart(3, "0")}`;
}
