import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { computePayroll, getLateCheckinQuota, ratingsByTeacher } from "@/lib/queries";
import { formatVND, firstDayOfMonth, lastDayOfMonth } from "@/lib/format";
import { TRIAL_SESSION_RATE, MANAGE_ROLES } from "@/lib/types";
import { IconAlert, IconCheckCircle, IconDownload, IconFilter, IconWallet } from "@/components/icons";
import BonusCell from "./bonus-cell";
import { TeacherStars } from "@/components/teacher-stars";
import {
  Avatar,
  Card,
  EmptyState,
  MetricCard,
  PageHeader,
  TableShell,
  Th,
  btn,
  field,
  label,
} from "@/components/ui";

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  await requireRole(MANAGE_ROLES);
  const sp = await searchParams;
  const from = sp.from || firstDayOfMonth();
  const to = sp.to || lastDayOfMonth();

  const quota = getLateCheckinQuota();
  const rows = computePayroll(from, to, quota);
  const ratings = ratingsByTeacher(from, to);
  const total = rows.reduce((sum, r) => sum + r.total_pay, 0);
  const sessions = rows.reduce((sum, r) => sum + r.completed_sessions, 0);
  const trials = rows.reduce((sum, r) => sum + r.trial_sessions, 0);
  const unpaidLate = rows.reduce((sum, r) => sum + r.unpaid_late_sessions, 0);
  const bonuses = rows.reduce((sum, r) => sum + r.adjustment_total, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chấm công / Tính lương"
        subtitle={`Lương = số buổi "Đã dạy" × đơn giá/buổi, cộng số buổi học thử × ${formatVND(TRIAL_SESSION_RATE)}/buổi (không theo đơn giá thường), trừ các buổi điểm danh bù quá 48h hoặc vượt ${quota} tiết/tháng, cộng thêm thưởng/tip nếu có.`}
      />

      <Card>
        <form className="flex flex-wrap gap-3 items-end">
          <div>
            <label className={label} htmlFor="p-from">
              Từ ngày
            </label>
            <input
              id="p-from"
              type="date"
              name="from"
              defaultValue={from}
              className={`${field} w-auto`}
            />
          </div>
          <div>
            <label className={label} htmlFor="p-to">
              Đến ngày
            </label>
            <input
              id="p-to"
              type="date"
              name="to"
              defaultValue={to}
              className={`${field} w-auto`}
            />
          </div>
          <button type="submit" className={btn.primary}>
            <IconFilter className="w-4 h-4" />
            Xem
          </button>
          <a href={`/admin/payroll/export?from=${from}&to=${to}`} className={btn.secondary}>
            <IconDownload className="w-4 h-4" />
            Xuất CSV tổng
          </a>
          <a href={`/admin/payroll/export-detail?from=${from}&to=${to}`} className={btn.secondary}>
            <IconDownload className="w-4 h-4" />
            Xuất Excel (mỗi GV 1 sheet)
          </a>
        </form>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          label="Tổng số tiết"
          value={sessions}
          unit="tiết"
          tone="mint"
          icon={<IconCheckCircle className="w-5 h-5" />}
        />
        <MetricCard label="Buổi học thử" value={trials} unit="buổi" tone="wood" />
        <MetricCard
          label="Buổi bù không tính công"
          value={unpaidLate}
          unit="buổi"
          tone={unpaidLate ? "coral" : "navy"}
          icon={<IconAlert className="w-5 h-5" />}
        />
        <MetricCard
          label="Tổng chi lương"
          value={formatVND(total)}
          hint={bonuses !== 0 ? `Đã gồm ${formatVND(bonuses)} thưởng / phụ cấp` : undefined}
          tone="amber"
          icon={<IconWallet className="w-5 h-5" />}
        />
      </div>

      <Card padded={false}>
        {rows.length === 0 ? (
          <EmptyState
            icon={<IconWallet className="w-6 h-6" />}
            title="Không có dữ liệu trong khoảng này"
            description="Chọn khoảng thời gian khác để xem bảng lương."
          />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th className="left-0 z-[2]">Giáo viên</Th>
                <Th className="text-right">Đã dạy</Th>
                <Th className="text-right">Khách chấm</Th>
                <Th className="text-right">Buổi thử</Th>
                <Th className="text-right">Điểm danh bù</Th>
                <Th className="text-right">Trừ tiền</Th>
                <Th className="text-right">Đơn giá (theo thời lượng)</Th>
                <Th className="text-right">Thưởng</Th>
                <Th className="text-right">Thành tiền</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.map((r) => (
                <tr key={r.teacher_id} className="hover:bg-ivory-50">
                  {/* Ghim cột tên khi kéo ngang bảng trên điện thoại. */}
                  <td className="px-3 sm:px-4 py-3 sticky left-0 z-[1] bg-white">
                    <Link
                      href={`/admin/attendance?teacherId=${r.teacher_id}&from=${from}&to=${to}`}
                      title="Xem lịch sử điểm danh của giáo viên này trong cùng khoảng ngày"
                      className="flex items-center gap-2.5 font-medium text-ink-900 hover:text-wood-700 whitespace-nowrap"
                    >
                      <span className="hidden sm:inline-flex shrink-0">
                        <Avatar name={r.teacher_name} className="w-8 h-8 text-[11px]" />
                      </span>
                      {r.teacher_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-right tabular text-ink-700">
                    {r.completed_sessions}
                  </td>
                  <td className="px-4 py-3 text-right tabular whitespace-nowrap">
                    <TeacherStars rating={ratings.get(r.teacher_id)} />
                  </td>
                  <td className="px-4 py-3 text-right tabular text-ink-700">
                    {r.trial_sessions > 0 ? r.trial_sessions : "–"}
                  </td>
                  <td className="px-4 py-3 text-right tabular text-ink-700">
                    {r.late_sessions > 0 ? (
                      <span className={r.unpaid_late_sessions > 0 ? "font-semibold text-coral-700" : ""}>
                        {r.late_sessions}
                      </span>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular whitespace-nowrap">
                    {r.unpaid_late_sessions > 0 ? (
                      <span className="font-semibold text-coral-700">
                        −{r.unpaid_late_sessions} buổi · −{formatVND(r.late_deduction)}
                      </span>
                    ) : (
                      <span className="text-ink-400">–</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular text-ink-700 whitespace-nowrap">
                    {r.pay_per_session ? (
                      <>
                        {formatVND(r.pay_per_session)}
                        <span className="text-ink-400">/60&apos;</span>
                        {r.by_duration.map((d) => (
                          <span key={`${d.minutes}-${d.unit}`} className="block text-[11px] text-ink-500">
                            {d.count} buổi {d.minutes}&apos; × {formatVND(d.unit)}
                          </span>
                        ))}
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <BonusCell
                      teacherId={r.teacher_id}
                      teacherName={r.teacher_name}
                      adjustments={r.adjustments}
                      total={r.adjustment_total}
                      defaultDate={to}
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular font-semibold text-ink-900 whitespace-nowrap">
                    {formatVND(r.total_pay)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-ivory-100 font-semibold text-ink-900">
                <td className="px-4 py-3" colSpan={8}>
                  Tổng cộng
                </td>
                <td className="px-4 py-3 text-right tabular whitespace-nowrap">
                  {formatVND(total)}
                </td>
              </tr>
            </tfoot>
          </TableShell>
        )}
      </Card>
    </div>
  );
}
