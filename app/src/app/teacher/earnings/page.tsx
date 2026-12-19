import { getSession } from "@/lib/auth";
import { computePayroll, listAttendance, listRecentRatings, ratingsByTeacher } from "@/lib/queries";
import { firstDayOfMonth, formatVND, lastDayOfMonth, monthRangeOf, todayISO } from "@/lib/format";
import { MonthSelect } from "@/components/month-select";
import { db } from "@/lib/db";
import { MonthNav } from "@/components/month-nav";
import { DAY_LABELS, TRIAL_SESSION_RATE, payForDuration, isPaidSession, personKey, teacherSees } from "@/lib/types";
import { IconCheckCircle, IconDownload, IconFilter, IconWallet } from "@/components/icons";
import { Card, MetricCard, PageHeader, btn, field, label } from "@/components/ui";
import PayrollConfirm from "./payroll-confirm";
import { latestConfirmation } from "@/lib/doi-chieu";

/** "T2 28/09" */
function dayLabel(iso: string): string {
  return `${DAY_LABELS[new Date(`${iso}T00:00:00`).getDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

export default async function TeacherEarningsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const session = await getSession();
  const sp = await searchParams;
  const from = sp.from || firstDayOfMonth();
  const to = sp.to || lastDayOfMonth();

  const mine = computePayroll(from, to).find((r) => r.teacher_id === session!.userId);
  const rating = ratingsByTeacher(from, to).get(session!.userId);
  const comments = listRecentRatings(10, session!.userId).filter((r) => r.comment).map(teacherSees);
  const rows = listAttendance({ teacherId: session!.userId, from, to })
    // Buổi được tính công: đã dạy + học viên vắng không báo trước.
    .filter(isPaidSession)
    .map(teacherSees);

  // Các tháng để chọn nhanh: từ buổi điểm danh đầu tiên tới tháng này.
  const thisMonth = monthRangeOf(todayISO()).from.slice(0, 7);
  const first = (
    db.prepare("SELECT MIN(session_date) AS d FROM attendance WHERE teacher_id = ?").get(session!.userId) as {
      d: string | null;
    }
  ).d;
  const months: string[] = [];
  for (let m = thisMonth; months.length < 36; ) {
    months.push(m);
    if (!first || m <= first.slice(0, 7)) break;
    m = monthRangeOf(`${m}-01`, -1).from.slice(0, 7);
  }

  // Công theo từng học viên (gộp các lịch trong tuần của cùng một khách).
  const rate = mine?.pay_per_session || 0;
  const perStudent = new Map<string, { name: string; taught: number; trial: number; amount: number }>();
  for (const a of rows) {
    const key = personKey(a);
    const g = perStudent.get(key) ?? { name: a.student_name, taught: 0, trial: 0, amount: 0 };
    if (a.is_trial) {
      g.trial++;
      g.amount += TRIAL_SESSION_RATE;
    } else {
      g.taught++;
      g.amount += payForDuration(a.class_teacher_rate60 || rate, a.class_duration_minutes);
    }
    perStudent.set(key, g);
  }
  const studentRows = [...perStudent.values()].sort((a, b) => b.amount - a.amount);
  const period = from.slice(0, 7);
  const noMess = rows.filter((a) => a.status === "completed" && !a.fb_checkin_confirmed).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Thu nhập của tôi"
        subtitle="Lương được tính tự động từ số tiết đã điểm danh trong khoảng thời gian bạn chọn."
      />

      <Card>
        <form className="flex flex-wrap gap-3 items-end">
          <div>
            <label className={label} htmlFor="e-from">
              Từ ngày
            </label>
            <input
              id="e-from"
              type="date"
              name="from"
              defaultValue={from}
              className={`${field} w-auto`}
            />
          </div>
          <div>
            <label className={label} htmlFor="e-to">
              Đến ngày
            </label>
            <input id="e-to" type="date" name="to" defaultValue={to} className={`${field} w-auto`} />
          </div>
          <button type="submit" className={btn.primary}>
            <IconFilter className="w-4 h-4" />
            Xem
          </button>
          <a href={`/teacher/earnings/export?from=${from}&to=${to}`} className={btn.secondary}>
            <IconDownload className="w-4 h-4" />
            Xuất bảng chấm công
          </a>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <MonthSelect months={months} from={from} to={to} />
          <MonthNav from={from} />
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3 sm:gap-4">
        <MetricCard
          label="Số tiết đã dạy"
          value={mine?.completed_sessions ?? 0}
          unit="tiết"
          tone="mint"
          icon={<IconCheckCircle className="w-5 h-5" />}
        />
        <MetricCard
          label="Buổi học thử"
          value={mine?.trial_sessions ?? 0}
          unit="buổi"
          hint={`${formatVND(TRIAL_SESSION_RATE)}/buổi`}
          tone="wood"
        />
        <MetricCard
          label="Khách chấm"
          value={rating ? `★ ${rating.average.toFixed(1)}` : "–"}
          hint={rating ? `${rating.count} lượt đánh giá` : "Chưa có lượt nào"}
          tone="amber"
        />
        <MetricCard
          label="Đơn giá mỗi tiết (60 phút)"
          value={mine?.pay_per_session ? formatVND(mine.pay_per_session) : "—"}
          hint={
            mine?.pay_per_session
              ? `45 phút: ${formatVND(payForDuration(mine.pay_per_session, 45))} · 30 phút: ${formatVND(payForDuration(mine.pay_per_session, 30))}`
              : undefined
          }
          tone="navy"
        />
        <MetricCard
          label="Tổng thu nhập"
          value={formatVND(mine?.total_pay ?? 0)}
          // Nói rõ vì sao con số lệch so với số buổi × đơn giá, chứ giáo viên
          // thấy chênh mà không biết lý do thì lại phải đi hỏi.
          hint={
            mine && mine.adjustment_total !== 0
              ? `${mine.adjustment_total > 0 ? "Đã cộng thêm" : "Đã trừ"} ${formatVND(
                  Math.abs(mine.adjustment_total)
                )} thưởng / phụ cấp`
              : undefined
          }
          tone="amber"
          icon={<IconWallet className="w-5 h-5" />}
        />
      </div>

      {comments.length > 0 && (
        <Card padded={false}>
          <div className="px-5 py-3.5 border-b border-navy-100">
            <h2 className="font-semibold text-ink-900">Khách nhận xét</h2>
            <p className="text-sm text-ink-500 mt-0.5">
              Khách chấm sao sau buổi học. Nhận xét nào chưa vui, bạn nhắn giáo vụ để cùng xử lý.
            </p>
          </div>
          <ul className="divide-y divide-navy-100">
            {comments.map((r) => (
              <li key={r.id} className="px-5 py-3">
                <p className="text-sm">
                  <span className="text-amber-600 font-semibold">
                    {"★".repeat(r.stars)}
                    <span className="text-ink-200">{"★".repeat(5 - r.stars)}</span>
                  </span>{" "}
                  <span className="text-ink-500 tabular">
                    {r.student_name} · {dayLabel(r.session_date)}
                  </span>
                </p>
                <p className="text-sm text-ink-700 mt-0.5">{r.comment}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {studentRows.length > 0 && (
        <Card padded={false}>
          <div className="px-5 py-3.5 border-b border-navy-100">
            <h2 className="font-semibold text-ink-900">Công theo từng học viên</h2>
          </div>
          <ul className="divide-y divide-navy-100">
            {studentRows.map((g) => (
              <li key={g.name} className="px-5 py-2.5 flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-medium text-ink-900">{g.name}</span>
                  <span className="block text-xs text-ink-500 tabular">
                    {g.taught} tiết{g.trial ? ` · ${g.trial} học thử` : ""}
                  </span>
                </span>
                <span className="text-sm font-semibold text-ink-900 tabular shrink-0">{formatVND(g.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <PayrollConfirm
        period={period}
        from={from}
        to={to}
        paid={rows.length}
        noMess={noMess}
        latest={latestConfirmation(session!.userId, period)}
      />

      <Card padded={false}>
        <div className="px-5 py-3.5 border-b border-navy-100">
          <h2 className="font-semibold text-ink-900">Chi tiết các buổi đã dạy</h2>
          <p className="text-sm text-ink-500 mt-0.5 tabular">
            {rows.length} buổi từ {from.split("-").reverse().join("/")} đến {to.split("-").reverse().join("/")}
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-500">
            Chưa có buổi dạy nào trong khoảng thời gian này.
          </p>
        ) : (
          <ul className="divide-y divide-navy-100 max-h-96 overflow-y-auto scroll-thin">
            {rows.map((a) => (
              <li key={a.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-sm text-ink-700 min-w-0 truncate">
                  <span className="tabular text-ink-500">{dayLabel(a.session_date)}</span> ·{" "}
                  <span className="font-medium text-ink-900">{a.student_name}</span>
                  {a.is_trial ? <span className="text-wood-700"> · buổi học thử</span> : null}
                  {a.status === "student_absent" ? (
                    <span className="text-amber-700"> · HV vắng — tính buổi</span>
                  ) : null}
                  {a.status === "completed" && !a.fb_checkin_confirmed ? (
                    <span className="text-coral-600"> · chưa đăng Mess</span>
                  ) : null}
                </span>
                <span className="text-sm font-semibold text-ink-900 tabular shrink-0">
                  {formatVND(a.is_trial ? TRIAL_SESSION_RATE : payForDuration(a.class_teacher_rate60 || mine?.pay_per_session || 0, a.class_duration_minutes))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
