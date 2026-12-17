import { scheduleStart } from "@/lib/types";
import { requireRole } from "@/lib/guard";
import { AppShell, type NavItem } from "@/components/app-shell";
import { NotificationsBanner } from "@/components/notifications-banner";
import { SendToGroupHost } from "@/components/send-to-group";
import {
  listClassesForTeacher,
  plannedClassesOn,
  movedClassesOn,
  getAttendance,
  listUnreadNotifications,
  countPendingRescheduleRequests,
} from "@/lib/queries";
import { todayISO, now } from "@/lib/format";
import {
  IconCalendarCheck,
  IconCheckCircle,
  IconClasses,
  IconClock,
  IconHome,
  IconTelegram,
  IconUsers,
  IconWallet,
  IconBook,
} from "@/components/icons";
import { telegramEnabled } from "@/lib/telegram";

const ICON = "w-5 h-5";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const session = await requireRole(["teacher"]);

  const links: NavItem[] = [
    { href: "/teacher", label: "Hôm nay", icon: <IconHome className={ICON} /> },
    { href: "/teacher/schedule", label: "Lịch dạy", icon: <IconClasses className={ICON} /> },
    { href: "/teacher/hoc-vien", label: "Học viên", icon: <IconUsers className={ICON} /> },
    { href: "/teacher/cap-nhat", label: "Cập nhật lớp", icon: <IconCheckCircle className={ICON} /> },
    {
      href: "/teacher/attendance",
      label: "Điểm danh",
      icon: <IconCalendarCheck className={ICON} />,
    },
    { href: "/teacher/availability", label: "Lịch tuần", icon: <IconClock className={ICON} /> },
    { href: "/teacher/earnings", label: "Thu nhập", icon: <IconWallet className={ICON} /> },
    { href: "/teacher/huong-dan", label: "Hướng dẫn điểm danh & quy định", icon: <IconBook className={ICON} /> },
    // Chỉ hiện khi trung tâm đã cài bot — không thì đây là một mục dẫn tới
    // trang báo "chưa bật", vô ích với giáo viên.
    ...(telegramEnabled()
      ? [
          {
            href: "/account/telegram",
            label: "Nhắc lịch Telegram",
            icon: <IconTelegram className={ICON} />,
          },
        ]
      : []),
  ];

  // Badge chuông: lớp hôm nay chưa điểm danh + thông báo chưa đọc + đơn xin dời lịch chờ duyệt.
  const todayStr = todayISO();
  const dow = now().getDay();
  const pending = listClassesForTeacher(session.userId).filter(
    (c) =>
      c.status === "active" &&
      c.schedule_type === "fixed" &&
      c.day_of_week === dow &&
      scheduleStart(c) <= todayStr &&
      !getAttendance(c.id, todayStr)
  ).length +
    [...plannedClassesOn(todayStr, session.userId), ...movedClassesOn(todayStr, session.userId)].filter(
      (c) => !getAttendance(c.id, todayStr)
    ).length;
  const unread = listUnreadNotifications(session.userId).length;
  const reschedules = countPendingRescheduleRequests(session.userId);

  return (
    <AppShell
      brandTitle="Piano Guitar Đệm Hát"
      userName={session.name}
      roleLabel="Giáo viên"
      links={links}
      bottomNav={links
        .filter((l) => l.href !== "/account/telegram")
        .map((l) => (l.href === "/teacher/availability" ? { ...l, label: "Lịch tuần" } : l))}
      alertCount={pending + unread + reschedules}
      maxWidth="max-w-5xl"
    >
      <NotificationsBanner userId={session.userId} />
      {children}
      <SendToGroupHost />
    </AppShell>
  );
}
