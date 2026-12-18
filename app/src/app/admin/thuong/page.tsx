import { requireRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { MANAGE_ROLES } from "@/lib/types";
import { firstDayOfMonth, formatVND, lastDayOfMonth, vnDate } from "@/lib/format";
import { MonthNav } from "@/components/month-nav";
import {
  getBonusRates,
  listBonuses,
  listUnrewardedConversions,
  listUnrewardedTrials,
  type BonusRow,
} from "@/lib/bonus";
import {
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  TableShell,
  Th,
  btn,
  field,
  label,
} from "@/components/ui";
import { IconWallet } from "@/components/icons";
import DeleteBonusButton from "./delete-bonus-button";
import RescanButton from "./rescan-button";
import Link from "next/link";
import ClassStatusBadge from "../classes/status-badge";
import ReassignSelect from "./reassign-select";

const KIND_LABEL: Record<BonusRow["kind"], string> = {
  trial: "Học thử",
  conversion: "Chốt lớp",
  manual: "Ghi tay",
};

/**
 * Thưởng giáo vụ theo kỳ.
 *
 * Số hiện ở đây đọc từ các khoản đã ghi chứ không tính lại từ đầu — đổi mức
 * thưởng trong Cài đặt không làm đổi số của kỳ đã qua.
 */
export default async function BonusPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  await requireRole(MANAGE_ROLES);
  const sp = await searchParams;
  const from = sp.from || firstDayOfMonth();
  const to = sp.to || lastDayOfMonth();

  const rates = getBonusRates();
  // Hiện đủ mọi nhân viên đặt hẹn đang làm — kể cả người kỳ này chưa có khoản
  // nào (0đ), để không ai "biến mất" khỏi bảng thưởng.
  const withBonus = listBonuses(from, to);
  const coordinators = db
    .prepare(
      "SELECT id, name FROM users WHERE role = 'coordinator' AND active = 1 ORDER BY name",
    )
    .all() as { id: number; name: string }[];
  const staff = [
    ...withBonus,
    ...coordinators
      .filter((c) => !withBonus.some((b) => b.staff_id === c.id))
      .map((c) => ({
        staff_id: c.id,
        staff_name: c.name,
        trial_count: 0,
        trial_total: 0,
        conversion_count: 0,
        conversion_total: 0,
        manual_total: 0,
        total: 0,
        rows: [] as BonusRow[],
      })),
  ];
  // Số khách mỗi người đặt hẹn (tạo lớp) trong kỳ — thấy được ai đang làm.
  const booked = new Map(
    (
      db
        .prepare(
          `SELECT coordinator_id AS id, COUNT(*) AS n FROM classes
            WHERE coordinator_id IS NOT NULL AND date(created_at) BETWEEN ? AND ?
            GROUP BY coordinator_id`,
        )
        .all(from, to) as { id: number; n: number }[]
    ).map((r) => [r.id, r.n]),
  );
  // Khách trong kỳ đang ghi cho chủ trung tâm / Quản lý, hoặc chưa gán ai —
  // hay gặp khi Quản lý tự bấm xếp lịch học thử cho khách của nhân viên đặt
  // hẹn: thưởng rơi vào tài khoản Quản lý. Chọn lại người là thưởng đi theo.
  const reassignable = db
    .prepare(
      `SELECT c.id, c.student_name, c.subject, c.coordinator_id, u.name AS coordinator_name,
              date(c.created_at) AS created,
              (SELECT MAX(a.session_date) FROM attendance a WHERE a.class_id = c.id AND a.is_trial = 1) AS trial_date
         FROM classes c LEFT JOIN users u ON u.id = c.coordinator_id
        WHERE (c.coordinator_id IS NULL OR u.role IN ('admin','manager'))
          AND (date(c.created_at) BETWEEN ? AND ?
               OR EXISTS (SELECT 1 FROM attendance a WHERE a.class_id = c.id AND a.is_trial = 1
                            AND a.session_date BETWEEN ? AND ?))
          AND c.id = (SELECT MIN(c2.id) FROM classes c2
                       WHERE c2.student_name = c.student_name AND c2.subject = c.subject)
        ORDER BY c.created_at DESC
        LIMIT 100`
    )
    .all(from, to, from, to) as {
    id: number;
    student_name: string;
    subject: string;
    coordinator_id: number | null;
    coordinator_name: string | null;
    created: string;
    trial_date: string | null;
  }[];
  const allStaff = db
    .prepare(
      `SELECT id, name FROM users WHERE role IN ('coordinator','manager','admin') AND active = 1
        ORDER BY CASE role WHEN 'coordinator' THEN 0 ELSE 1 END, name`
    )
    .all() as { id: number; name: string }[];
  const unrewarded = listUnrewardedTrials(from, to);
  const missedConversions = listUnrewardedConversions(from, to);
  const grand = staff.reduce((sum, s) => sum + s.total, 0);
  const trials = staff.reduce((sum, s) => sum + s.trial_count, 0);
  const conversions = staff.reduce((sum, s) => sum + s.conversion_count, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Thưởng giáo vụ"
        subtitle={`Mỗi buổi học thử dạy xong ${formatVND(rates.trial)}, khách đóng tiền lần đầu cộng thêm ${formatVND(rates.conversion)} — một khách đi trọn đường là ${formatVND(rates.trial + rates.conversion)}. Hệ thống tự ghi khi sự việc xảy ra; sửa mức trong Cài đặt chỉ áp cho khoản mới.`}
      />

      <Card>
        <form className="flex flex-wrap items-end gap-3">
          <div>
            <label className={label} htmlFor="b-from">
              Từ ngày
            </label>
            <input
              id="b-from"
              type="date"
              name="from"
              defaultValue={from}
              className={`${field} w-auto`}
            />
          </div>
          <div>
            <label className={label} htmlFor="b-to">
              Đến ngày
            </label>
            <input
              id="b-to"
              type="date"
              name="to"
              defaultValue={to}
              className={`${field} w-auto`}
            />
          </div>
          <button type="submit" className={btn.primary}>
            Xem kỳ này
          </button>
        </form>
        <div className="mt-3">
          <MonthNav from={from} />
        </div>
      </Card>

      {reassignable.length > 0 && (
        <Card padded={false} className="border-wood-200">
          <CardHeader title="Khách đang ghi cho Quản lý / chưa gán người đặt hẹn" count={reassignable.length} />
          <p className="px-5 pt-3 text-xs text-ink-500">
            Khách do nhân viên nào chăm thì chọn lại người đó — thưởng học thử và chốt lớp đã ghi sẽ tự
            chuyển sang. Giữ nguyên nếu đúng là của Quản lý.
          </p>
          <ul className="divide-y divide-navy-100 mt-2">
            {reassignable.map((r) => (
              <li key={r.id} className="px-5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="min-w-0 flex-1 basis-56 text-sm">
                  <Link href={`/admin/classes/${r.id}`} className="font-medium text-ink-900 hover:text-wood-600 hover:underline">
                    {r.student_name}
                  </Link>
                  <span className="text-ink-500">
                    {" "}
                    · {r.subject} · tạo {r.created.split("-").reverse().join("/")}
                    {r.trial_date ? ` · học thử ${r.trial_date.split("-").reverse().join("/")}` : ""}
                  </span>
                  <span className="block text-xs text-ink-400">
                    Đang ghi cho: {r.coordinator_name ?? "chưa gán ai"}
                  </span>
                </span>
                <ReassignSelect classId={r.id} current={r.coordinator_id} staff={allStaff} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Buổi học thử bị sót thưởng. Khoản chỉ được ghi đúng lúc điểm danh,
          nên lớp gán giáo vụ muộn hay dữ liệu sửa tay là rơi rớt — bảng này
          lôi hết ra kèm lý do, khỏi phải ngồi dò "hình như thiếu một lớp". */}
      {(unrewarded.length > 0 || missedConversions.length > 0) && (
        <Card padded={false} className="border-amber-200">
          <CardHeader
            title="Khoản thưởng bị sót"
            count={unrewarded.length + missedConversions.length}
          />
          <div className="p-5 space-y-3">
            {missedConversions.length > 0 && (
              <>
                <p className="text-sm font-semibold text-ink-700">
                  Chốt lớp (đã đóng tiền hoặc đã chuyển sang Đang học)
                </p>
                <ul className="space-y-2 text-sm">
                  {missedConversions.map((u) => (
                    <li
                      key={`c${u.class_id}`}
                      className="flex flex-wrap items-center gap-x-2 gap-y-1"
                    >
                      <span className="font-medium text-ink-900">
                        {u.student_name}
                      </span>
                      <span className="text-ink-500 tabular">{u.paid_at}</span>
                      {u.coordinator_id ? (
                        <span className="text-mint-700">
                          → sẽ ghi cho {u.coordinator_name} khi bấm nút dưới
                        </span>
                      ) : (
                        <span className="text-amber-700">
                          lớp chưa gán người phụ trách —{" "}
                          <Link
                            href={`/admin/classes/${u.class_id}`}
                            className="font-semibold underline hover:text-amber-900"
                          >
                            gán ngay
                          </Link>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {unrewarded.length > 0 && (
              <p className="text-sm font-semibold text-ink-700">
                Buổi học thử đã dạy
              </p>
            )}
            <ul className="space-y-2 text-sm">
              {unrewarded.map((u) => (
                <li
                  key={u.attendance_id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <span className="font-medium text-ink-900">
                    {u.student_name}
                  </span>
                  <span className="text-ink-500 tabular">{vnDate(u.session_date)}</span>
                  {u.coordinator_id ? (
                    <span className="text-mint-700">
                      → sẽ ghi cho {u.coordinator_name} khi bấm nút dưới
                    </span>
                  ) : (
                    <span className="text-amber-700">
                      lớp chưa gán giáo vụ —{" "}
                      <Link
                        href={`/admin/classes/${u.class_id}`}
                        className="font-semibold underline hover:text-amber-900"
                      >
                        gán ngay
                      </Link>{" "}
                      rồi quay lại bấm ghi bổ sung
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {(unrewarded.some((u) => u.coordinator_id) ||
              missedConversions.some((u) => u.coordinator_id)) && (
              <RescanButton from={from} to={to} />
            )}
            <p className="text-xs text-ink-500">
              Bấm nhiều lần vô hại — mỗi buổi chỉ ghi được đúng một khoản. Khoản
              bạn đã Gỡ tay cũng hiện lại ở đây; không muốn ghi lại thì đừng
              bấm.
            </p>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          ["Tổng thưởng kỳ này", formatVND(grand)],
          ["Buổi học thử", String(trials)],
          ["Lần chốt lớp", String(conversions)],
        ].map(([k, v]) => (
          <Card key={k}>
            <p className="text-sm text-ink-500">{k}</p>
            <p className="text-2xl font-bold text-ink-900 tabular mt-1">{v}</p>
          </Card>
        ))}
      </div>

      {staff.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<IconWallet className="w-7 h-7" />}
            title="Chưa có khoản thưởng nào trong kỳ"
            description="Khoản thưởng tự ghi khi giáo viên điểm danh buổi học thử là Đã dạy, hoặc khi ghi khoản thu đầu tiên của khách. Lớp chưa gán giáo vụ phụ trách thì không ghi được cho ai."
          />
        </Card>
      ) : (
        staff.map((s) => (
          <Card key={s.staff_id} padded={false}>
            <CardHeader
              title={s.staff_name}
              count={formatVND(s.total)}
              icon={<IconWallet className="w-5 h-5" />}
            />
            <div className="px-5 pt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-600">
              <span>
                Học thử:{" "}
                <span className="font-semibold text-ink-900">
                  {s.trial_count}
                </span>{" "}
                buổi · {formatVND(s.trial_total)}
              </span>
              <span>
                Chốt lớp:{" "}
                <span className="font-semibold text-ink-900">
                  {s.conversion_count}
                </span>{" "}
                lần · {formatVND(s.conversion_total)}
              </span>
              {s.manual_total !== 0 && (
                <span>Ghi tay: {formatVND(s.manual_total)}</span>
              )}
              <span>
                Lớp đặt hẹn trong kỳ:{" "}
                <span className="font-semibold text-ink-900">
                  {booked.get(s.staff_id) ?? 0}
                </span>
              </span>
            </div>
            {s.rows.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-400">
                Chưa có khoản thưởng nào trong kỳ này.
              </p>
            ) : (
              <div className="mt-3">
                <TableShell stackOnMobile>
                  <thead>
                    <tr>
                      <Th>Ngày</Th>
                      <Th>Loại</Th>
                      <Th>Nội dung</Th>
                      <Th className="text-right">Số tiền</Th>
                      <Th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.map((r) => (
                      <tr key={r.id} className="border-t border-navy-100">
                        <td className="px-4 py-2.5 text-sm text-ink-700 tabular whitespace-nowrap">
                          {r.earned_at}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              r.kind === "conversion"
                                ? "bg-mint-50 text-mint-700"
                                : r.kind === "trial"
                                  ? "bg-wood-50 text-wood-700"
                                  : "bg-ivory-100 text-ink-600"
                            }`}
                          >
                            {KIND_LABEL[r.kind]}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-sm text-ink-600">
                          {r.class_id ? (
                            <Link
                              href={`/admin/classes/${r.class_id}`}
                              className="text-navy-700 hover:text-wood-600 hover:underline"
                              title="Mở trang khách để chăm lại"
                            >
                              {r.note ?? "Xem khách"}
                            </Link>
                          ) : (
                            (r.note ?? "—")
                          )}
                          {(r.class_stage || r.student_phone) && (
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                              {r.class_stage && (
                                <ClassStatusBadge stage={r.class_stage} />
                              )}
                              {r.student_phone && (
                                <a
                                  href={`tel:${r.student_phone.replace(/[^\d+]/g, "")}`}
                                  className="tabular text-ink-500 hover:text-navy-700"
                                >
                                  📞 {r.student_phone}
                                </a>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-sm font-semibold text-ink-900 tabular text-right whitespace-nowrap">
                          {formatVND(r.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <DeleteBonusButton id={r.id} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              </div>
            )}
          </Card>
        ))
      )}
    </div>
  );
}
