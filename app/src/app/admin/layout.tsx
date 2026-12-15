import { requireRole } from "@/lib/guard";
import { ADMIN_AREA_ROLES, MANAGE_ROLES, ROLE_LABELS } from "@/lib/types";
import { AppShell, type NavItem } from "@/components/app-shell";
import {
  listMissedCheckins,
  countNewTrialRequests,
  countPendingRescheduleRequests,
  countPaymentFollowUps,
} from "@/lib/queries";
import { countDueLeads } from "@/lib/leads";
import { telegramEnabled } from "@/lib/telegram";
import {
  IconBell,
  IconCalendarCheck,
  IconChart,
  IconClasses,
  IconClock,
  IconDownload,
  IconHistory,
  IconHome,
  IconPackage,
  IconSearch,
  IconStar,
  IconSettings,
  IconTeacher,
  IconTelegram,
  IconUpload,
  IconUser,
  IconUsers,
  IconVideo,
  IconWallet,
} from "@/components/icons";

const ICON = "w-5 h-5";

/**
 * Số buổi đã QUA NGÀY mà chưa có điểm danh — hiện ở chuông cảnh báo. Buổi hôm
 * nay chưa tính: tiết ngày nào điểm danh trong ngày đó là được.
 */
function overdueTodayCount(): number {
  return listMissedCheckins().length;
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const isOwner = session.role === "admin";
  const canManage = MANAGE_ROLES.includes(session.role);

  const newTrialRequests = countNewTrialRequests();
  const dueLeads = countDueLeads();
  const pendingReschedules = countPendingRescheduleRequests();
  const paymentFollowUps = countPaymentFollowUps();

  const links: NavItem[] = [
    { href: "/admin", label: "Tổng quan", icon: <IconHome className={ICON} /> },
    { href: "/admin/classes", label: "Lớp học", icon: <IconClasses className={ICON} /> },
    { href: "/admin/lookup", label: "Tra cứu học viên", icon: <IconSearch className={ICON} /> },
    {
      href: "/admin/attendance",
      label: "Lịch & điểm danh",
      icon: <IconCalendarCheck className={ICON} />,
    },
    ...(canManage
      ? [
          {
            href: "/admin/packages",
            label: "Học viên & gói học",
            icon: <IconPackage className={ICON} />,
          },
        ]
      : []),
    {
      href: "/admin/tiem-nang",
      label: "Khách tiềm năng",
      icon: <IconUsers className={ICON} />,
      badge: dueLeads || undefined,
    },
    {
      href: "/admin/trial-requests",
      label: "Đăng ký học thử",
      icon: <IconBell className={ICON} />,
      badge: newTrialRequests || undefined,
    },
    {
      href: "/admin/ai-chat",
      label: "Chat AI tư vấn",
      icon: <IconBell className={ICON} />,
    },
    {
      href: "/admin/cham-khach",
      label: "Chăm khách đóng phí",
      icon: <IconWallet className={ICON} />,
      badge: paymentFollowUps || undefined,
    },
    {
      href: "/admin/reschedule",
      label: "Yêu cầu dời lịch",
      icon: <IconClock className={ICON} />,
      badge: pendingReschedules || undefined,
    },
    { href: "/admin/assign", label: "Giao lớp", icon: <IconUsers className={ICON} /> },
    { href: "/admin/tao-lop", label: "Tạo lớp học", icon: <IconClasses className={ICON} /> },
    { href: "/admin/teachers", label: "Giáo viên", icon: <IconTeacher className={ICON} /> },
    { href: "/admin/ratings", label: "Khách đánh giá", icon: <IconStar className={ICON} /> },
    { href: "/admin/clip", label: "Clip học viên", icon: <IconVideo className={ICON} /> },
    { href: "/admin/thi-dua", label: "Bảng thi đua", icon: <IconStar className={ICON} /> },
    { href: "/admin/bao-cao-tuan", label: "Báo cáo tuần", icon: <IconChart className={ICON} /> },
    { href: "/admin/doi-chieu", label: "Đối chiếu điểm danh", icon: <IconCalendarCheck className={ICON} /> },
    { href: "/admin/lien-he-giao-vien", label: "Sắp lớp & liên hệ GV", icon: <IconTeacher className={ICON} /> },
    { href: "/admin/lop-cua-toi", label: "Lớp của tôi", icon: <IconClasses className={ICON} /> },
    { href: "/admin/thu-nhap", label: "Thu nhập của tôi", icon: <IconWallet className={ICON} /> },
    // Nhân viên văn phòng (đặt hẹn, quản lý) tự chấm công bằng ảnh + vị trí.
    ...(isOwner
      ? []
      : [{ href: "/admin/cham-cong", label: "Chấm công", icon: <IconCalendarCheck className={ICON} /> }]),
    ...(canManage
      ? [
          {
            href: "/admin/payroll",
            label: "Chấm công / Lương",
            icon: <IconWallet className={ICON} />,
          },
          {
            href: "/admin/cong-van-phong",
            label: "Công văn phòng",
            icon: <IconCalendarCheck className={ICON} />,
          },
          {
            href: "/admin/thuong",
            label: "Thưởng giáo vụ",
            icon: <IconWallet className={ICON} />,
          },
        ]
      : []),
    // Doanh thu là mục duy nhất của riêng chủ trung tâm.
    ...(isOwner
      ? [
          { href: "/admin/finance", label: "Doanh thu", icon: <IconChart className={ICON} /> },
          { href: "/admin/lich-su-thu", label: "Lịch sử thanh toán", icon: <IconWallet className={ICON} /> },
        ]
      : []),
    { href: "/admin/import", label: "Nhập dữ liệu", icon: <IconUpload className={ICON} /> },
    ...(canManage
      ? [
          {
            href: "/admin/students",
            label: "Tài khoản học viên",
            icon: <IconUser className={ICON} />,
          },
          {
            href: "/admin/staff",
            label: "Nhân sự quản lý",
            icon: <IconUsers className={ICON} />,
          },
          {
            href: "/admin/settings",
            label: "Cài đặt trung tâm",
            icon: <IconSettings className={ICON} />,
          },
          {
            href: "/admin/audit",
            label: "Nhật ký thay đổi",
            icon: <IconHistory className={ICON} />,
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            href: "/admin/backup",
            label: "Sao lưu dữ liệu",
            icon: <IconDownload className={ICON} />,
          },
        ]
      : []),
    // Quản lý + giáo vụ nối Telegram để được nhắc lịch học thử sắp tới.
    ...(telegramEnabled()
      ? [{ href: "/account/telegram", label: "Nhắc lịch Telegram", icon: <IconTelegram className={ICON} /> }]
      : []),
  ];

  // Nhân viên đặt hẹn chỉ: tạo lớp, xem lớp của mình (sửa được nếu có
  // quyền), xem thu nhập. Lọc từ danh sách đầy đủ thay vì dựng danh sách
  // riêng, để thêm mục mới cho Quản lý không bao giờ vô tình lọt sang đây.
  const COORDINATOR_PAGES = [
    "/admin/cham-cong",
    "/admin/tao-lop",
    "/admin/lop-cua-toi",
    "/admin/thu-nhap",
    "/admin/thi-dua",
    "/admin/clip",
    "/admin/doi-chieu",
    "/admin/bao-cao-tuan",
    "/admin/lien-he-giao-vien",
    "/account/telegram",
  ];
  const visibleLinks = canManage
    ? // Quản lý tạo lớp ngay ở trang Lớp học; thưởng của mọi người xem ở "Thưởng giáo vụ".
      links.filter((l) => !["/admin/tao-lop", "/admin/thu-nhap", "/admin/lop-cua-toi"].includes(l.href))
    : links.filter((l) => COORDINATOR_PAGES.includes(l.href));

  // Thanh menu dưới cùng trên điện thoại: mấy trang dùng hằng ngày, nhãn ngắn
  // cho vừa ô. Lấy từ danh sách đã lọc theo vai trò nên không lộ trang nào
  // người đó không được vào; các trang còn lại vẫn ở menu ☰.
  const SHORT: Record<string, string> = {
    "/admin": "Tổng quan",
    "/admin/classes": "Lớp học",
    "/admin/attendance": "Điểm danh",
    "/admin/cham-khach": "Chăm khách",
    "/admin/trial-requests": "Học thử",
    "/admin/tiem-nang": "Tiềm năng",
    "/admin/cham-cong": "Chấm công",
    "/admin/lop-cua-toi": "Lớp của tôi",
    "/admin/tao-lop": "Tạo lớp",
    "/admin/thu-nhap": "Thu nhập",
    "/admin/thi-dua": "Thi đua",
    "/admin/clip": "Clip",
  };
  const bottomNav = Object.keys(SHORT)
    .map((href) => visibleLinks.find((l) => l.href === href))
    .filter((l): l is NavItem => !!l)
    .map((l) => ({ ...l, label: SHORT[l.href] }))
    .slice(0, 5);

  return (
    <AppShell
      brandTitle="Piano Guitar Đệm Hát"
      userName={session.name}
      roleLabel={ROLE_LABELS[session.role]}
      links={visibleLinks}
      bottomNav={bottomNav.length >= 3 ? bottomNav : undefined}
      // Chuông đếm lớp quá giờ chưa điểm danh — việc của Quản lý; nhân viên
      // đặt hẹn không còn chăm khách tiềm năng nên không có chuông.
      alertCount={canManage ? overdueTodayCount() : 0}
    >
      {children}
    </AppShell>
  );
}
