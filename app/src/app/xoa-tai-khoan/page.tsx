import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Xoá tài khoản",
  description: "Cách yêu cầu xoá tài khoản và dữ liệu cá nhân tại Piano Guitar Đệm Hát.",
};

const CONTACT = "ceo@emtamlamads.com";

export default function DeleteAccountPage() {
  return (
    <LegalPage title="Yêu cầu xoá tài khoản" updated="14/12/2026">
      <p>
        Bạn có thể yêu cầu xoá tài khoản <b>Piano Guitar Đệm Hát</b> và dữ liệu cá nhân gắn với tài khoản bất cứ lúc nào.
      </p>
      <section>
        <h2>Cách yêu cầu</h2>
        <ul>
          <li>
            Gửi email tới <a href={`mailto:${CONTACT}?subject=Y%C3%AAu%20c%E1%BA%A7u%20xo%C3%A1%20t%C3%A0i%20kho%E1%BA%A3n`}>{CONTACT}</a>{" "}
            với tiêu đề “Yêu cầu xoá tài khoản”, ghi tên đăng nhập (số điện thoại / email) và họ tên học viên; hoặc
          </li>
          <li>Nhắn trực tiếp cho trung tâm qua Zalo / Messenger của lớp.</li>
        </ul>
        <p className="mt-2">Trung tâm xác nhận và xử lý trong vòng 7 ngày làm việc.</p>
      </section>
      <section>
        <h2>Dữ liệu sẽ được xoá</h2>
        <ul>
          <li>Tài khoản đăng nhập và mật khẩu.</li>
          <li>Thông tin liên hệ: số điện thoại, email, link Facebook / Zalo, ghi chú hồ sơ.</li>
          <li>Nội dung trò chuyện với trợ lý tư vấn tự động.</li>
        </ul>
      </section>
      <section>
        <h2>Dữ liệu được giữ lại</h2>
        <p>
          Một số dữ liệu cần giữ để đối chiếu sổ sách và tính công giáo viên theo quy định kế toán — số buổi đã học, khoản
          học phí đã đóng — sẽ được giữ tối đa 5 năm ở dạng không còn liên kết với tài khoản, sau đó xoá.
        </p>
      </section>
    </LegalPage>
  );
}
