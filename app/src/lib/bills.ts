import fs from "node:fs";
import path from "node:path";
import { db, DATA_DIR } from "./db";
import { MANAGE_ROLES, type Role } from "./types";

/**
 * Ảnh bill (chuyển khoản, biên nhận) gắn vào khoản thu học phí.
 *
 * Lưu thành tệp JPEG trong DATA_DIR/bills chứ không nhét vào cơ sở dữ liệu,
 * để bản sao lưu cơ sở dữ liệu vẫn nhỏ. Ảnh đã được thu nhỏ trên điện thoại
 * trước khi gửi lên (xem components/bill-picker).
 */

const BILL_DIR = path.join(DATA_DIR, "bills");
/** Ảnh gửi lên tối đa (data URL base64), vừa dưới giới hạn 1MB của server action. */
export const MAX_BILL_DATAURL = 950_000;

/** Lưu ảnh và gắn vào khoản thu. Trả lỗi dạng câu chữ nếu ảnh không hợp lệ. */
export function saveBillPhoto(paymentId: number, dataUrl: string): string | null {
  if (dataUrl.length > MAX_BILL_DATAURL) return "Ảnh quá lớn, chụp lại giúp mình nhé";
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return "Ảnh bill không hợp lệ";
  const buf = Buffer.from(m[1], "base64");
  // JPEG bắt đầu bằng FF D8 — không nhận thứ gì khác giả làm ảnh.
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) return "Ảnh bill không hợp lệ";
  fs.mkdirSync(BILL_DIR, { recursive: true });
  // Kèm mốc thời gian để thay ảnh khác thì trình duyệt không hiện ảnh cũ từ bộ nhớ đệm.
  const name = `${paymentId}-${Date.now()}.jpg`;
  fs.writeFileSync(path.join(BILL_DIR, name), buf);
  const old = db.prepare("SELECT bill_photo FROM payments WHERE id = ?").get(paymentId) as
    | { bill_photo: string | null }
    | undefined;
  db.prepare("UPDATE payments SET bill_photo = ? WHERE id = ?").run(name, paymentId);
  if (old?.bill_photo && old.bill_photo !== name) {
    try {
      fs.unlinkSync(path.join(BILL_DIR, old.bill_photo));
    } catch {
      /* tệp cũ đã mất thì thôi */
    }
  }
  return null;
}

export function readBillPhoto(name: string): Buffer | null {
  if (!/^\d+-\d+\.jpg$/.test(name)) return null;
  const file = path.join(BILL_DIR, name);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

/**
 * Ai xem / bổ sung được bill của khoản thu: Quản lý trở lên, hoặc thực tập sinh
 * đặt hẹn của lớp đó (hay chính người đã ghi khoản thu).
 */
export function canAccessPayment(session: { userId: number; role: Role }, paymentId: number): boolean {
  if (MANAGE_ROLES.includes(session.role)) return true;
  if (session.role !== "coordinator") return false;
  const row = db
    .prepare(
      `SELECT p.recorded_by, c.coordinator_id FROM payments p
       LEFT JOIN classes c ON c.id = p.class_id WHERE p.id = ?`
    )
    .get(paymentId) as { recorded_by: number | null; coordinator_id: number | null } | undefined;
  return !!row && (row.coordinator_id === session.userId || row.recorded_by === session.userId);
}
