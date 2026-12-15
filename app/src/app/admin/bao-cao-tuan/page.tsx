import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { addDays, toISODate } from "@/lib/format";
import {
  STATUS_TEXT,
  buildWeeklyReport,
  getSubmissions,
  weekStart,
  weeklySnapshot,
  type CustomerStatus,
} from "@/lib/weekly-report";
import SubmitForm from "./submit-form";
import { Card, MetricCard, PageHeader } from "@/components/ui";
import RemindButton from "./remind-button";

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const COHORT: CustomerStatus[] = ["won", "studying_unpaid", "trial_done", "trial_upcoming", "lost"];
/** Tên cột ngắn cho bảng vừa màn hình. */
const SHORT: Record<CustomerStatus, string> = {
  won: "Đã chốt",
  studying_unpaid: "Học · chưa đóng",
  trial_done: "Chưa chốt",
  trial_upcoming: "Chờ học thử",
  lost: "Không học",
};

/**
 * Báo cáo khách theo tuần (thứ 2 → CN): mỗi giáo vụ đặt hẹn bao nhiêu khách,
 * khách đó giờ chốt hay chưa, ai chốt trong tuần, và danh sách khách chưa chốt
 * để nhắc. Quản lý xem tất cả và bấm nhắc; giáo vụ chỉ xem của mình.
 */
export default async function WeeklyReportPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const canManage = MANAGE_ROLES.includes(session.role);
  const sp = await searchParams;
  const monday = weekStart(sp.w);
  const prev = toISODate(addDays(new Date(`${monday}T00:00:00`), -7));
  const next = toISODate(addDays(new Date(`${monday}T00:00:00`), 7));
  const thisWeek = weekStart();
  const report = buildWeeklyReport(monday, canManage ? undefined : session.userId);
  const snap = weeklySnapshot(monday);
  const subs = getSubmissions(monday);
  // Giáo vụ có form tự điền báo cáo; quản lý chỉ xem và nhắc.
  const mine = report.staff.find((s) => s.staffId === session.userId);
  const t = report.team;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Báo cáo khách hằng tuần"
        subtitle={
          canManage
            ? "Mỗi tuần (thứ 2 → chủ nhật): giáo vụ đặt hẹn bao nhiêu khách, khách đã chốt hay chưa, và khách chưa chốt cần nhắc. Sáng thứ 2 hệ thống tự gửi báo cáo tuần trước cho bạn và nhắc từng em."
            : "Báo cáo tuần của bạn: khách đặt hẹn trong tuần đã chốt chưa, và các khách chưa chốt cần liên hệ."
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`?w=${prev}`} className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-semibold">
            ‹ Tuần trước
          </Link>
          <b className="text-lg tabular text-ink-900">
            Tuần {dm(report.from)} – {dm(report.to)}
            {monday === thisWeek && <span className="ml-2 text-sm font-semibold text-wood-700">(tuần này)</span>}
          </b>
          {monday < thisWeek && (
            <Link href={`?w=${next}`} className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-semibold">
              Tuần sau ›
            </Link>
          )}
        </div>
        {snap && (
          <p className="mt-2 text-xs text-ink-500">
            Lúc chốt báo cáo ({dm(snap.at)}): đặt hẹn {snap.team.booked} · chốt {snap.team.won} ({snap.team.rate}%) · còn{" "}
            {snap.team.pending} khách chưa chốt. Số bên dưới là tình trạng hiện tại.
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <MetricCard label="Khách đặt hẹn" value={t.booked} unit="khách" hint="tạo lớp trong tuần" />
        <MetricCard label="Đã học thử" value={t.tried} unit="khách" />
        <MetricCard label="Đã chốt" value={t.won} unit="khách" tone="mint" hint={`tỉ lệ ${t.rate}% trên số đã học thử`} />
        <MetricCard label="Đóng tiền trong tuần" value={t.wonThisWeek} unit="khách" tone="mint" hint="gồm khách hẹn tuần trước" />
        <MetricCard label="Chưa chốt (tồn)" value={t.pending} unit="khách" tone={t.pending ? "amber" : "navy"} hint="cần nhắc chăm" />
      </div>

      {!canManage && (
        <SubmitForm
          monday={monday}
          pending={(mine?.pending ?? [])
            .filter((p) => p.status !== "trial_upcoming")
            .map((p) => ({ classId: p.classId, name: p.name, guardian: p.guardian, label: STATUS_TEXT[p.status].label, days: p.days }))}
          existing={subs.get(session.userId) ?? null}
        />
      )}

      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory-100 text-xs text-ink-600">
              <tr>
                <th className="px-4 py-2.5 text-left">Giáo vụ</th>
                <th className="px-3 py-2.5 text-right">Đặt hẹn</th>
                <th className="px-3 py-2.5 text-right">Học thử</th>
                {COHORT.map((c) => (
                  <th key={c} className="px-2.5 py-2.5 text-right" title={STATUS_TEXT[c].label}>
                    {SHORT[c]}
                  </th>
                ))}
                <th className="px-3 py-2.5 text-right">Tỉ lệ chốt</th>
                <th className="px-2.5 py-2.5 text-right">Đóng tiền</th>
                <th className="px-3 py-2.5 text-left">Báo cáo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {report.staff.map((s) => {
                const won = s.cohort.won + s.cohort.studying_unpaid;
                return (
                  <tr key={s.staffId}>
                    <td className="px-4 py-2.5 font-semibold text-ink-900">{s.name}</td>
                    <td className="px-3 py-2.5 text-right tabular">{s.booked}</td>
                    <td className="px-3 py-2.5 text-right tabular">{s.tried}</td>
                    {COHORT.map((c) => (
                      <td key={c} className="px-3 py-2.5 text-right tabular">
                        {s.cohort[c] || <span className="text-ink-300">–</span>}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-right tabular font-semibold">
                      {s.tried ? `${Math.round((won / s.tried) * 100)}%` : "–"}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular text-mint-700 font-semibold">{s.wonThisWeek || "–"}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {subs.get(s.staffId) ? (
                        <span className="text-xs font-semibold text-mint-700">✓ Đã nộp {dm(subs.get(s.staffId)!.submittedAt)}</span>
                      ) : (
                        <span className="text-xs font-semibold text-amber-700">Chưa nộp</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {report.staff.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-ink-400">
                    Chưa có số liệu tuần này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-2.5 text-[11px] text-ink-400 border-t border-navy-100">
          Các cột tình trạng tính trên khách <b>đặt hẹn trong tuần</b>, theo tình trạng hiện tại. “Đã chốt” = đã đóng tiền;
          tỉ lệ chốt tính cả khách đang học chưa đóng tiền.
        </p>
      </Card>

      <h2 className="text-lg font-semibold text-ink-900">🔔 Khách chưa chốt cần nhắc</h2>
      <div className="space-y-3">
        {report.staff.map((s) => {
          const list = s.pending;
          return (
            <details key={s.staffId} open={!canManage || list.length > 0} className="rounded-2xl border border-navy-100 bg-white">
              <summary className="cursor-pointer list-none px-4 py-3 flex flex-wrap items-center gap-3">
                <b className="text-ink-900">{s.name}</b>
                <span className="text-sm text-ink-500">
                  {list.filter((p) => p.status !== "trial_upcoming").length} chưa chốt ·{" "}
                  {list.filter((p) => p.status === "trial_upcoming").length} chờ học thử
                </span>
                {canManage && list.length > 0 && (
                  <span className="ml-auto">
                    <RemindButton staffId={s.staffId} monday={monday} name={s.name} />
                  </span>
                )}
              </summary>
              {subs.get(s.staffId) && (subs.get(s.staffId)!.summary || subs.get(s.staffId)!.problems || subs.get(s.staffId)!.plan) && (
                <div className="mx-4 mb-3 grid gap-2 rounded-xl bg-wood-50/60 border border-wood-100 p-3 text-sm sm:grid-cols-3">
                  {(["summary", "problems", "plan"] as const).map((k) => (
                    <div key={k}>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                        {k === "summary" ? "Kết quả tuần" : k === "problems" ? "Khó khăn" : "Kế hoạch tuần sau"}
                      </p>
                      <p className="whitespace-pre-line text-ink-800">{subs.get(s.staffId)![k] || "–"}</p>
                    </div>
                  ))}
                </div>
              )}
              {list.length === 0 ? (
                <p className="px-4 pb-3 text-sm text-mint-700">✓ Không còn khách chưa chốt.</p>
              ) : (
                <ul className="divide-y divide-ivory-200 border-t border-ivory-200">
                  {list.map((p) => (
                    <li key={p.classId} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TEXT[p.status].className}`}>
                        {STATUS_TEXT[p.status].label}
                      </span>
                      <span className="font-medium text-ink-900">
                        {p.name}
                        {p.guardian && p.guardian !== p.name && <span className="text-ink-500"> · PH {p.guardian}</span>}
                      </span>
                      <span className="text-xs text-ink-500">{p.subject}</span>
                      {p.groupUrl && (
                        <a
                          href={p.groupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200 hover:bg-sky-100"
                        >
                          💬 Nhóm
                        </a>
                      )}
                      {p.personalUrl && (
                        <a
                          href={p.personalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-full bg-wood-50 px-2 py-0.5 text-[11px] font-semibold text-wood-700 ring-1 ring-wood-200 hover:bg-wood-100"
                        >
                          👤 Cá nhân
                        </a>
                      )}
                      <span className={`text-xs font-semibold ${p.days >= 7 ? "text-coral-600" : "text-ink-500"}`}>
                        {p.trialDate ? `học thử ${dm(p.trialDate)}` : `đặt hẹn ${dm(p.booked)}`} · {p.days} ngày
                      </span>
                      <span className={`ml-auto text-xs ${p.lastCare ? "text-ink-500" : "text-amber-700 font-semibold"}`}>
                        {p.lastCare ? `liên hệ lần cuối ${dm(p.lastCare)}` : "chưa ghi lần liên hệ nào"}
                      </span>
                      {(() => {
                        const it = subs.get(s.staffId)?.items.find((i) => i.classId === p.classId);
                        return it ? (
                          <span className="w-full rounded-lg bg-wood-50 px-2.5 py-1 text-xs text-ink-700">
                            📝 {it.note}
                            {it.next && <b className="ml-1 text-wood-700">· hẹn liên hệ lại {dm(it.next)}</b>}
                          </span>
                        ) : null;
                      })()}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          );
        })}
      </div>
    </div>
  );
}
