/**
 * Chăm sóc khách của người đặt hẹn — luật dùng chung cho trang "Lớp của tôi",
 * server action ghi nhật ký và bảng thi đua.
 *
 * Quy trình: em nào đặt hẹn thì em đó chăm khách. Khách đang học thì cứ 5–10
 * buổi hỏi thăm một lần; gói còn 3 buổi thì nhắc gia hạn.
 */

/** Học thêm bấy nhiêu buổi kể từ lần hỏi thăm trước là đến hạn hỏi thăm. */
export const CARE_CHECKIN_DUE = 5;
/** ...và quá bấy nhiêu buổi là trễ (hiện đỏ). */
export const CARE_CHECKIN_OVERDUE = 10;
/** Gói còn từ bấy nhiêu buổi trở xuống thì nhắc gia hạn. */
export const RENEW_AT_REMAINING = 3;

export type CareKind = "checkin" | "renewal";

export const CARE_KIND_LABEL: Record<CareKind, string> = {
  checkin: "Hỏi thăm",
  renewal: "Nhắc gia hạn",
};

/** Kết quả bấm nhanh. Chưa liên lạc được thì chưa tính là đã chăm. */
export const CARE_UNREACHED = "📵 Chưa liên lạc được";
export const CARE_RESULTS: Record<CareKind, string[]> = {
  checkin: ["😊 Hài lòng", "🎬 Đồng ý quay clip", "🔁 Muốn đổi giờ / GV", "⚠️ Cần lưu ý", CARE_UNREACHED],
  renewal: ["✅ Đồng ý gia hạn", "🤔 Đang cân nhắc", "❌ Không gia hạn", CARE_UNREACHED],
};

/** Việc cần làm với một khách, theo thứ tự gấp. */
export type CareTodo = "close" | "collect" | "renew" | "checkin" | "remind_trial";

export const CARE_TODO_TEXT: Record<CareTodo, { label: string; className: string }> = {
  close: { label: "Chốt khóa học", className: "bg-wood-100 text-wood-800" },
  collect: { label: "Thu tiền", className: "bg-coral-50 text-coral-700" },
  renew: { label: "Nhắc gia hạn", className: "bg-amber-100 text-amber-800" },
  checkin: { label: "Hỏi thăm khách", className: "bg-navy-50 text-navy-700" },
  remind_trial: { label: "Nhắc học thử", className: "bg-mint-50 text-mint-700" },
};
