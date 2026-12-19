import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { classStage, MANAGE_ROLES } from "@/lib/types";
import { Card, EmptyState, PageHeader, StatusChip, TableShell, Th, btn, field } from "@/components/ui";
import { filterSyncRows, listSyncRows, recentTeacherActions, scheduleText, teacherProgress, type SyncSP } from "./data";

/** "2026-12-19 08:51" → "19/12 08:51" */
const dm = (local: string) => `${local.slice(8, 10)}/${local.slice(5, 7)} ${local.slice(11, 16)}`;

const TABS: [string, string][] = [
  ["", "Tất cả"],
  ["today", "GV rà hôm nay"],
  ["done", "Đã rà"],
  ["todo", "Chưa rà"],
  ["lich", "🟨 GV sửa lịch"],
];

/**
 * Quản trị xem toàn bộ thông tin giáo viên điền ở trang Cập nhật lớp (mã HV,
 * tên, lịch, khóa, số tiết, đã học, trạng thái, link nhóm / Facebook), mỗi
 * khách một dòng như file Excel trung tâm, khách mới cập nhật lên đầu.
 */
export default async function SyncPage({ searchParams }: { searchParams: Promise<SyncSP> }) {
  await requireRole([...MANAGE_ROLES, "coordinator"]);
  const sp = await searchParams;
  const all = listSyncRows();
  const rows = filterSyncRows(all, sp);
  const teachers = teacherProgress(all);
  const actions = recentTeacherActions();
  const qs = (patch: Partial<SyncSP>) => {
    const next = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    const s = next.toString();
    return s ? `?${s}` : "";
  };
  const done = all.filter((r) => r.checkedAt).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="GV cập nhật học viên"
        subtitle="Thông tin giáo viên điền ở trang Cập nhật lớp được ghi thẳng vào hồ sơ lớp, gói học và Học viên & gói học. Trang này gom lại mỗi khách một dòng như file Excel trung tâm, khách GV vừa cập nhật nằm trên đầu."
        action={
          <a href={`/admin/dong-bo/export${qs({})}`} className={btn.primary}>
            ⬇ Tải Excel mẫu QUANLY_HV_GIAOVIEN
          </a>
        }
      />

      <Card padded={false}>
        <div className="px-4 py-3 border-b border-navy-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-ink-900">Giáo viên đã rà khách</h2>
          <span className="text-sm text-ink-500">
            Cả trung tâm: <b className="text-ink-800">{done}/{all.length}</b> khách đã rà
          </span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-navy-100">
          {teachers.map((t) => {
            const pct = Math.round((t.done / t.total) * 100);
            return (
              <Link
                key={t.id}
                href={`/admin/dong-bo${qs({ gv: String(t.id) })}`}
                className={`bg-white px-4 py-3 hover:bg-ivory-50 ${sp.gv === String(t.id) ? "ring-2 ring-inset ring-wood-400" : ""}`}
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-ink-800 truncate">{t.name}</span>
                  <span className={`tabular font-semibold ${pct === 100 ? "text-mint-700" : "text-ink-600"}`}>
                    {t.done}/{t.total}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-ivory-200 overflow-hidden">
                  <div className={`h-full rounded-full ${pct === 100 ? "bg-mint-500" : "bg-wood-400"}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1 text-[11px] text-ink-500">
                  {t.last ? `Rà gần nhất ${dm(t.last)}` : "Chưa rà khách nào"}
                  {t.lich ? <b className="ml-2 text-amber-700">🟨 sửa lịch {t.lich}</b> : null}
                </div>
              </Link>
            );
          })}
        </div>
      </Card>

      <Card padded={false}>
        <form className="p-4 border-b border-navy-100 flex flex-wrap gap-2 items-end">
          {sp.gv && <input type="hidden" name="gv" value={sp.gv} />}
          {sp.tt && <input type="hidden" name="tt" value={sp.tt} />}
          <div className="w-full sm:w-80">
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Tìm mã HV, tên khách, tên GV" className={field} />
          </div>
          <button type="submit" className={btn.secondary}>
            Tìm
          </button>
          {(sp.gv || sp.q || sp.tt) && (
            <Link href="/admin/dong-bo" className="text-sm text-wood-600 hover:underline self-center">
              Xoá lọc
            </Link>
          )}
          <div className="basis-full flex flex-wrap gap-1.5 pt-1">
            {TABS.map(([v, t]) => (
              <Link
                key={v}
                href={`/admin/dong-bo${qs({ tt: v || undefined })}`}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  (sp.tt ?? "") === v ? "bg-wood-500 border-wood-500 text-white" : "bg-white border-navy-200 text-ink-700"
                }`}
              >
                {t}
              </Link>
            ))}
            <span className="self-center ml-auto text-xs text-ink-500">{rows.length} khách</span>
          </div>
        </form>

        {rows.length === 0 ? (
          <EmptyState title="Không có khách nào khớp bộ lọc" description="Thử bỏ bớt điều kiện lọc." />
        ) : (
          <TableShell>
            <thead>
              <tr>
                <Th>Mã HV</Th>
                <Th>Khách / Học viên</Th>
                <Th>Giáo viên</Th>
                <Th>Lịch học</Th>
                <Th className="text-center">Khóa</Th>
                <Th className="text-right">Tiết ĐK</Th>
                <Th className="text-right">Đã học</Th>
                <Th className="text-right">Còn</Th>
                <Th>Trạng thái</Th>
                <Th>Link</Th>
                <Th>GV rà / sửa gì</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.map((r) => {
                const st = classStage(r.stage);
                const left = r.total != null && r.used != null ? r.total + r.bonus - r.used : null;
                return (
                  <tr key={r.mainId} className={r.scheduleFixedAt ? "bg-amber-50/60" : "hover:bg-ivory-50"}>
                    <td className="px-3 py-2.5 tabular text-xs font-semibold text-ink-700 whitespace-nowrap">{r.code ?? "–"}</td>
                    <td className="px-3 py-2.5 min-w-[160px]">
                      <Link href={`/admin/classes/${r.mainId}`} className="font-medium text-ink-900 hover:text-wood-700">
                        {r.customer}
                      </Link>
                      <span className="block text-xs text-ink-500">
                        {r.child ? `Bé: ${r.child} · ` : ""}
                        {r.subject}
                        {r.ids.length > 1 ? ` · ${r.ids.length} buổi/tuần (đã gộp)` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-sm text-ink-700 whitespace-nowrap">{r.teacherName}</td>
                    <td className="px-3 py-2.5 text-xs text-ink-700 tabular">{scheduleText(r)}</td>
                    <td className="px-3 py-2.5 text-center tabular">{r.courseCount ?? "–"}</td>
                    <td className="px-3 py-2.5 text-right tabular">{r.total ?? "–"}</td>
                    <td className="px-3 py-2.5 text-right tabular">{r.used ?? "–"}</td>
                    <td className={`px-3 py-2.5 text-right tabular font-semibold ${left != null && left <= 2 ? "text-coral-600" : ""}`}>
                      {left ?? "–"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.className}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {r.link ? (
                        <a href={r.link} target="_blank" rel="noopener noreferrer" className="text-mint-700 font-semibold">
                          Nhóm
                        </a>
                      ) : (
                        <span className="text-ink-400">Chưa có nhóm</span>
                      )}
                      {r.personal && (
                        <a href={r.personal} target="_blank" rel="noopener noreferrer" className="ml-2 text-navy-600 font-semibold">
                          FB
                        </a>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs max-w-[260px]">
                      {r.checkedAt ? (
                        <>
                          <StatusChip tone="mint">Rà {dm(r.checkedAt)}</StatusChip>
                          {r.scheduleFixedAt && <b className="ml-1 text-amber-700">🟨 sửa lịch</b>}
                          {r.lastChange && <span className="block mt-1 text-ink-600">{r.lastChange}</span>}
                        </>
                      ) : (
                        <span className="text-ink-400">Chưa rà</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Card padded={false}>
        <div className="px-4 py-3 border-b border-navy-100">
          <h2 className="font-semibold text-ink-900">Giáo viên vừa làm gì với khách</h2>
          <p className="text-xs text-ink-500 mt-0.5">Cập nhật thông tin, gộp lớp, đổi trạng thái, xoá / khôi phục khách — mới nhất trên đầu.</p>
        </div>
        {actions.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink-500">Chưa có hoạt động nào.</p>
        ) : (
          <ul className="divide-y divide-ivory-200">
            {actions.map((a, i) => (
              <li key={i} className="px-4 py-2 text-sm flex gap-3">
                <span className="shrink-0 w-24 tabular text-xs text-ink-500 pt-0.5">{dm(a.at)}</span>
                <span className="min-w-0">
                  <b className="text-ink-800">{a.user_name}</b>{" "}
                  <span className={/^Gộp/.test(a.summary) ? "text-navy-700 font-semibold" : "text-ink-700"}>{a.summary}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
