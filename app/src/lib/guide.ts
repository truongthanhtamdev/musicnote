import { db } from "./db";
import { getSetting } from "./queries";

/**
 * Hướng dẫn & quy định cho giáo viên — quản lý sửa ở /admin/huong-dan, giáo
 * viên đọc ở /teacher/huong-dan. Lưu trong bảng settings dạng chữ có vài ký
 * hiệu đơn giản (xem GUIDE_SYNTAX) để sửa trên điện thoại cũng được.
 */
export const GUIDE_KEY = "teacher_guide";
export const GUIDE_BY_KEY = "teacher_guide_by";

export const GUIDE_SYNTAX: { mark: string; meaning: string }[] = [
  { mark: "# Tiêu đề", meaning: "Tiêu đề lớn (mục I, II…)" },
  { mark: "## Tiêu đề nhỏ", meaning: "Mục con" },
  { mark: "- dòng", meaning: "Gạch đầu dòng" },
  { mark: "1. dòng", meaning: "Bước đánh số" },
  { mark: "> dòng", meaning: "Tin nhắn mẫu (khung như Messenger) — nhiều dòng > liền nhau gộp một khung" },
  { mark: "! dòng", meaning: "Lưu ý quan trọng (khung vàng)" },
  { mark: "=> Ai | Việc | ghi chú", meaning: "Một bước trong sơ đồ luồng (các dòng => liền nhau nối bằng mũi tên). Ai: GV, Giáo vụ, TTS…" },
  { mark: "<= dòng", meaning: "Mũi tên quay lại trong sơ đồ (việc lặp lại)" },
  { mark: "**chữ**", meaning: "In đậm" },
];

export const DEFAULT_GUIDE = `# I. QUY TRÌNH NHẬN LỚP & CẬP NHẬT LỊCH
## Sơ đồ luồng công việc
=> Giáo vụ | Đẩy lớp mới lên W/A | Thông báo cho giáo viên nhận lớp
=> GV | Dạy buổi học thử (Buổi 0) | Chủ động đề xuất / chốt lịch học cố định, báo giáo vụ kết quả buổi học thử
=> Giáo vụ | Nhắn phụ huynh tư vấn (luôn làm) | Có lịch hay chưa đều phải nhắn: hỏi cảm nhận buổi học thử, tư vấn khóa học, học phí; có lịch thì xác nhận, chưa thì tìm khung giờ (để lớp "Linh động"). Khách chốt → GV nhập lịch · giờ GV không hợp → đổi GV · khách không học → gỡ lịch (XONG)
=> TTS / Giáo vụ | Khách đóng học phí → check bill, đổi tên lớp | Cập nhật thông tin khóa học trên W/A + group học, ghim lại trên group (làm song song, không chặn lịch học)
=> GV | Nhập lịch học lên W/A + group học | Lịch trên web và trong group phải giống nhau → vào dạy luôn
=> GV | Dạy & điểm danh mỗi buổi | Điểm danh trong ngày học, trước 24h00 — buổi học trên W/A và group phải khớp nhau
=> GV | Lịch thay đổi? → cập nhật ngay | Sửa lại trên W/A + group học, ghim thông tin mới nhất
=> GV | Buổi cuối khóa: ghi "kết thúc khóa …" | Buổi tiếp theo quay về Buổi 1 của khóa mới
<= Khách gia hạn khóa mới → quay lại bước dạy & điểm danh mỗi buổi

## Các bước chi tiết
1. Lớp mới được đẩy lên **W/A** (web pianoguitardemhat.com) và giáo vụ sẽ thông báo cho giáo viên nhận lớp.
2. GV **chủ động chốt lịch học cố định** sau buổi học thử.
! Sau buổi học thử, **có lịch hay chưa giáo vụ vẫn phải nhắn phụ huynh tư vấn**: hỏi cảm nhận, tư vấn khóa học, học phí; có lịch thì xác nhận, chưa có thì tìm khung giờ và hẹn ngày liên hệ lại (để lớp **"Linh động"** trên W/A). Khách chốt thì GV nhập lịch (bước 3); giờ GV không hợp thì **đổi giáo viên**; khách không học thì **gỡ lịch (XONG)**.
3. GV nhập lịch học trên **W/A + trong group học**.
4. TTS / Giáo vụ: sau khi check bill thì **đổi tên lớp học** và cập nhật thông tin khóa học trên W/A + group học (**ghim lại** thông tin trên group).
5. Trong quá trình học, nếu lịch học thay đổi thì GV **chủ động cập nhật lại** trên W/A + group học (ghim lại thông tin mới nhất).
6. Điểm danh buổi cuối cùng của 1 khóa phải **ghi thêm "kết thúc khóa …"**. Buổi tiếp theo quay về **buổi 1 của khóa mới**.
7. GV điểm danh buổi học theo lịch đã chốt, **trong ngày học, trước 24h00**. Buổi học giữa W/A và group học **phải khớp nhau**.

# II. QUY ĐỊNH ĐIỂM DANH
## Mẫu chung
> Buổi … - Khóa …: Ngày học
> - Nội dung học
> - Nhận xét (dành cho lớp trẻ em)
> - BTVN
> - [Hình ảnh]
- Điểm danh **Reply** trên tin điểm danh buổi trước.
- Sửa (FIX) điểm danh phải **Reply trên chính tin nhắn bị sai**.

## 1. Lớp học thử (Buổi 0)
> Buổi 0 (học thử): 20/05/2025
> - Giao lưu, giới thiệu khái quát về guitar.
> - Định hướng lộ trình học.
> - Cách gảy dây, bấm dây đàn (dây 1 ngón áp út, dây 2 ngón giữa, dây 3 ngón trỏ, dây 4,5,6 ngón cái)
> _Bài luyện tập cho tay phải: 6 3 2 1 2 3 / 5 3 2 1 2 3 / 4 3 2 1 2 3
> _Bài luyện ngón kết hợp 2 tay.

## 2. Lớp học
> Buổi 1 - Khóa 1: 17/05/2025
> - Nội dung: lý thuyết cách nhìn và đọc TAB; ôn cách gảy dây, bấm dây đàn; luyện ngón kết hợp 2 tay (1 - 2 / 2 - 3 / 3 - 4)
> - Nhận xét: con tập trung tốt, bấm dây còn hơi yếu ngón áp út
> - BTVN: luyện ngón 10 phút/ngày
> - [Hình ảnh buổi học]

## 3. Thay đổi lịch học
Cập nhật lịch mới trong group và **ghim lại** tin nhắn thông tin lớp.
> 1K10
> VN: T5 lúc 13h00
> Em cập nhật lại lịch mới:
> _Thứ 4, 6: 9h-10h p.m (USA)
> _Thứ 5, 7: 8h-9h a.m (VN)

## 4. Lớp OFF
- **TH1:** Học viên xin OFF từ tiết học trước đó.
> 15/09/2025: Lớp OFF (Học viên bận)
- **TH2:** Học viên nhắn xin OFF trực tiếp trên group học → trả lời khách rồi điểm danh OFF.
> Điểm danh ngày 29/09/2025 lớp off học tiếp vào buổi sau ạ
- **TH3:** Học viên xin OFF nhiều tiết → ghi rõ từ ngày … đến ngày ….
> Điểm danh: Lớp off 20/08/2026 - 24/08/2026
> 2/10 - 9/10 lớp off (anh Bảo bận)

## 5. Lớp OFF + lịch bù
> 01/09/2025: Lớp OFF (Học viên bận)
> Học bù T4 - 03/09/2025 lúc 15H VN

## 6. Lớp học bù
> Buổi 10 - Khóa 2: 03/09/2025
> Học bù ngày OFF 01/09/2025
> - Sửa đánh tiết điệu bolero
> - Vận dụng vào bài "Lạnh trọn đêm mưa"
> - Thực hành chuyển sang tone Em

## 7. Lớp tạm OFF
> Anh Trung off tới cuối tháng 10 ạ

## 8. Điểm danh buổi kết thúc khóa
> Buổi 50 - Khóa 1: 21/09/2026 (kết thúc khóa 1)
> - Soạn intro, outro
> - Ôn lại bài cũ
> - Hoàn thành đệm hát cơ bản

## 9. Cách nhận biết khóa học khách đăng ký / đã học
Tên group: **MS/MR [Tên khách] - [Nước] (+giờ lệch) - GV [Tên GV]**. Tin nhắn ghim ghi khóa học + lịch học:
- **1K08** = Khóa 1 – 8 buổi
> 1K08 VN: T2 lúc 10H
- **1K20** = Khóa 1 – 20 buổi
> 1K20 ÚC: T5 lúc 19H VN: T5 lúc 15H
- **1K50** = Khóa 1 – 50 buổi
> 1K50 USA: T3 lúc 20H VN: T4 lúc 11H
- **3K20** = Khóa 3 – 20 buổi
> 3K20 USA: T2 - T5 lúc 20H VN: T3 - T6 lúc 8H
- **2K20 - 1K55** = Khóa 1, 2 mỗi khóa 20 buổi, khóa 3 (khóa đang học) 55 buổi
> 2K20 - 1K55 USA: CN - T5 lúc 20H VN: T2 - T6 lúc 8H

# III. QUY ĐỊNH PHẠT
## Trường hợp quên lịch dạy
- **Lần 1:** bị tính trừ **500.000 VNĐ/lần/tiết**.
- **Lần 2:** bị tính trừ **500.000 VNĐ/lần/tiết** + **cảnh cáo, nhắc nhở**.
! Quên lớp **2–3 lần trong 1 tháng** → cân nhắc **ngừng hợp tác**.

## Trường hợp quên điểm danh trong ngày
! Tính theo **mỗi tháng (kể cả lớp OFF)**.
- 1 tháng được phép quên điểm danh trong ngày **4 tiết**, phải điểm danh bổ sung trong **48h** tiếp theo → **không bị trừ**.
- Điểm danh bổ sung **quá 48h** → buổi đó **không tính công**.
- Từ **tiết thứ 5** trong tháng (dù bổ sung trong 48h) → buổi đó **không tính công**.

# IV. QUY ĐỊNH CHUNG & LƯU Ý
1. **Không được đi trễ** — vào lớp đúng giờ đã chốt với học viên.
2. Điểm danh **Reply** trên tin điểm danh buổi trước đó.
3. **Sửa (FIX)** điểm danh phải Reply trên chính tin nhắn bị sai.
4. Lớp OFF **cũng phải điểm danh OFF** theo quy định.
5. Điểm danh chậm tối đa **4 tiết/tháng** (chậm nhất trong **48h** tiếp theo).
6. Để ý **khóa đăng ký** của học viên để điểm danh cho chính xác.
7. Báo OFF gấp vì lý do cá nhân phải báo ngay cho giáo vụ.
`;

export interface Guide {
  content: string;
  updatedAt: string | null;
  updatedBy: string | null;
  isDefault: boolean;
}

export function getGuide(): Guide {
  const row = db.prepare("SELECT value, updated_at FROM settings WHERE key = ?").get(GUIDE_KEY) as
    | { value: string; updated_at: string | null }
    | undefined;
  if (!row || !row.value.trim()) return { content: DEFAULT_GUIDE, updatedAt: null, updatedBy: null, isDefault: true };
  return { content: row.value, updatedAt: row.updated_at, updatedBy: getSetting(GUIDE_BY_KEY), isDefault: false };
}
