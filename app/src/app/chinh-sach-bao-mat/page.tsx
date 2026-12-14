import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Chính sách bảo mật",
  description: "Cách Piano Guitar Đệm Hát thu thập, sử dụng và bảo vệ thông tin của học viên, phụ huynh và giáo viên.",
};

const CONTACT = "ceo@emtamlamads.com";

export default function PrivacyPage() {
  return (
    <LegalPage title="Chính sách bảo mật" updated="14/12/2026">
      <p>
        Trang web và ứng dụng <b>Piano Guitar Đệm Hát</b> (pianoguitardemhat.com) do trung tâm Piano Guitar Đệm Hát vận
        hành, dùng để đăng ký học thử, xếp lịch học, điểm danh, theo dõi học phí và liên lạc giữa trung tâm, giáo viên,
        học viên và phụ huynh. Chính sách này giải thích chúng tôi thu thập thông tin gì, dùng vào việc gì và quyền của
        bạn.
      </p>

      <section>
        <h2>1. Thông tin chúng tôi thu thập</h2>
        <ul>
          <li>
            <b>Thông tin liên hệ:</b> họ tên học viên / phụ huynh, số điện thoại, email, link Facebook / Zalo, quốc gia
            đang sống — do bạn cung cấp khi đăng ký học thử hoặc khi trung tâm tạo tài khoản.
          </li>
          <li>
            <b>Thông tin học tập:</b> môn học, lịch học, giáo viên, buổi điểm danh, nội dung bài học, đánh giá buổi học,
            gói học và số buổi đã học.
          </li>
          <li>
            <b>Thông tin học phí:</b> số tiền, ngày đóng và ảnh biên lai chuyển khoản (nếu bạn gửi). Chúng tôi không lưu
            số thẻ ngân hàng hay mật khẩu ngân hàng.
          </li>
          <li>
            <b>Tài khoản:</b> tên đăng nhập (số điện thoại hoặc email) và mật khẩu đã được mã hoá — nhân viên trung tâm
            không xem được mật khẩu của bạn.
          </li>
          <li>
            <b>Nội dung trò chuyện</b> với trợ lý tư vấn tự động trên trang chủ (nếu bạn dùng).
          </li>
          <li>
            <b>Dữ liệu sử dụng:</b> trang đã xem, loại thiết bị, trình duyệt — qua công cụ thống kê, để cải thiện trang
            web.
          </li>
        </ul>
      </section>

      <section>
        <h2>2. Chúng tôi dùng thông tin để</h2>
        <ul>
          <li>Xếp lịch học thử, xếp giáo viên và lịch học hằng tuần.</li>
          <li>Điểm danh, ghi nội dung bài học, tính số buổi đã học và học phí.</li>
          <li>Gửi nhắc lịch học, link phòng học online, thông báo học phí và thông tin cần thiết cho việc học.</li>
          <li>Tính công cho giáo viên và quản lý nội bộ trung tâm.</li>
          <li>Trả lời câu hỏi, hỗ trợ và chăm sóc học viên.</li>
        </ul>
        <p className="mt-2">Chúng tôi không bán thông tin cá nhân của bạn cho bất kỳ ai.</p>
      </section>

      <section>
        <h2>3. Chia sẻ thông tin</h2>
        <p>Thông tin chỉ được chia sẻ trong phạm vi cần thiết:</p>
        <ul>
          <li>Với giáo viên phụ trách lớp và nhân viên trung tâm phụ trách khách hàng.</li>
          <li>
            Với các nhà cung cấp dịch vụ giúp vận hành trang web: máy chủ lưu trữ, gửi email, nhắn tin nhắc lịch, trợ lý
            tư vấn tự động (AI), công cụ thống kê truy cập và quảng cáo (Google Analytics, Meta). Các bên này chỉ xử lý
            dữ liệu để cung cấp dịch vụ cho trung tâm.
          </li>
          <li>Khi pháp luật yêu cầu.</li>
        </ul>
      </section>

      <section>
        <h2>4. Lưu trữ và bảo vệ</h2>
        <p>
          Dữ liệu được lưu trên máy chủ của trung tâm, truy cập qua kết nối mã hoá (HTTPS). Chỉ người có tài khoản và đúng
          quyền mới xem được thông tin liên quan đến mình. Chúng tôi giữ dữ liệu trong thời gian bạn còn học và một thời
          gian sau đó để đối chiếu học phí, sổ sách; sau đó có thể xoá hoặc ẩn danh.
        </p>
      </section>

      <section>
        <h2>5. Quyền của bạn</h2>
        <ul>
          <li>Xem và sửa thông tin cá nhân trong trang hồ sơ, hoặc nhờ trung tâm sửa.</li>
          <li>
            Yêu cầu xoá tài khoản và dữ liệu cá nhân — xem hướng dẫn tại <a href="/xoa-tai-khoan">trang Xoá tài khoản</a>.
          </li>
          <li>Từ chối nhận tin nhắn quảng cáo bất cứ lúc nào.</li>
        </ul>
      </section>

      <section>
        <h2>6. Trẻ em</h2>
        <p>
          Nhiều học viên của trung tâm là trẻ em. Tài khoản và thông tin của học viên nhỏ tuổi do phụ huynh cung cấp và
          quản lý; trung tâm chỉ dùng thông tin này cho việc học.
        </p>
      </section>

      <section>
        <h2>7. Liên hệ</h2>
        <p>
          Mọi câu hỏi về quyền riêng tư, vui lòng liên hệ: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </section>
    </LegalPage>
  );
}
