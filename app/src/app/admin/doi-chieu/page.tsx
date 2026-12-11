import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { localFromSqlUtc, monthRangeOf, todayISO } from "@/lib/format";
import { reconcileSummary } from "@/lib/doi-chieu";
import { Card, PageHeader } from "@/components/ui";

/**
 * Đối chiếu điểm danh hằng tháng cho giáo vụ: mỗi giáo viên bao nhiêu buổi,
 * bao nhiêu buổi tính công, buổi nào chưa đăng Messenger, giáo viên đã xác
 * nhận công chưa — kèm file đối chiếu để soát từng khách với nhóm Messenger.
 */
export default async function DoiChieuPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const canManage = MANAGE_ROLES.includes(session.role);
  const sp = await searchParams;
  const base = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? `${sp.m}-01` : todayISO();
  const { from, to } = monthRangeOf(base);
  const period = from.slice(0, 7);
  const prev = monthRangeOf(from, -1).from.slice(0, 7);
  const next = monthRangeOf(from, 1).from.slice(0, 7);
  const rows = reconcileSummary(from, to, period);
  const confirmed = rows.filter((r) => r.confirm?.status === "ok").length;
  const issues = rows.filter((r) => r.confirm?.status === "issue").length;
  const label = `${period.slice(5, 7)}/${period.slice(0, 4)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Đối chiếu điểm danh"
        subtitle="Soát công từng giáo viên trước khi tính lương: tải file đối chiếu (mỗi khách một nhóm, có link nhóm Messenger), so với Messenger và với giáo viên. Giáo viên tự bấm Công đúng / Báo sai ở trang Thu nhập."
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`?m=${prev}`} className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-semibold text-ink-700">
            ‹
          </Link>
          <b className="text-lg text-ink-900 tabular">Tháng {label}</b>
          <Link href={`?m=${next}`} className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm font-semibold text-ink-700">
            ›
          </Link>
          <span className="text-sm text-ink-500 ml-2">
            GV đã xác nhận <b className="text-mint-700">{confirmed}</b>/{rows.length}
            {issues > 0 && <b className="ml-2 text-amber-700">· {issues} báo sai</b>}
          </span>
          <a
            href={`/admin/attendance/doi-chieu?from=${from}&to=${to}`}
            className="ml-auto rounded-xl bg-navy-700 hover:bg-navy-800 px-4 py-2 text-sm font-semibold text-white"
          >
            ⬇ File đối chiếu tất cả giáo viên
          </a>
        </div>
        {!canManage && (
          <p className="mt-2 text-xs text-ink-500">File của giáo vụ không có cột tiền công — chỉ soát buổi.</p>
        )}
      </Card>

      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory-100 text-ink-600 text-xs">
              <tr>
                <th className="px-4 py-2.5 text-left">Giáo viên</th>
                <th className="px-3 py-2.5 text-right">Buổi ghi nhận</th>
                <th className="px-3 py-2.5 text-right">Tính công</th>
                <th className="px-3 py-2.5 text-right">HV vắng · tính buổi</th>
                <th className="px-3 py-2.5 text-right">Chưa đăng Mess</th>
                <th className="px-3 py-2.5 text-left">GV xác nhận</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-400">
                    Chưa có buổi điểm danh nào trong tháng {label}.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.teacherId} className={r.confirm?.status === "issue" ? "bg-amber-50/60" : ""}>
                  <td className="px-4 py-2.5 font-medium text-ink-900">{r.name}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.sessions}</td>
                  <td className="px-3 py-2.5 text-right tabular font-semibold">{r.paid}</td>
                  <td className="px-3 py-2.5 text-right tabular">{r.absentCounted || "–"}</td>
                  <td className="px-3 py-2.5 text-right tabular">
                    {r.noMess ? (
                      canManage ? (
                        <Link
                          href={`/admin/attendance?status=no_fb&teacherId=${r.teacherId}&from=${from}&to=${to}`}
                          className="font-semibold text-coral-700 hover:underline"
                        >
                          {r.noMess}
                        </Link>
                      ) : (
                        <b className="text-coral-700">{r.noMess}</b>
                      )
                    ) : (
                      <span className="text-mint-700">✓</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 max-w-xs">
                    {!r.confirm ? (
                      <span className="text-ink-400">Chưa xác nhận</span>
                    ) : r.confirm.status === "ok" ? (
                      <span className="text-mint-700 font-semibold">
                        ✓ Đúng · {localFromSqlUtc(r.confirm.at).slice(8, 10)}/{localFromSqlUtc(r.confirm.at).slice(5, 7)}
                      </span>
                    ) : (
                      <span className="text-amber-800">
                        <b>⚠ Báo sai:</b> {r.confirm.note}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <a
                      href={`/admin/attendance/doi-chieu?from=${from}&to=${to}&teacherId=${r.teacherId}`}
                      className="whitespace-nowrap text-xs font-semibold text-wood-700 hover:underline"
                    >
                      ⬇ File
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink-900 mb-2">Cách soát (giáo vụ)</h2>
        <ol className="list-decimal pl-5 text-sm text-ink-600 space-y-1">
          <li>Tải file của từng giáo viên. Mỗi khách là một khối, cuối khối có dòng “Cộng”.</li>
          <li>
            Mở link nhóm Messenger trong file, so từng ngày: có bài điểm danh trên nhóm thì tick cột “Khớp Messenger”. Dòng
            “CHƯA ĐĂNG” là buổi giáo viên chưa gửi điểm danh lên nhóm — nhắc giáo viên.
          </li>
          <li>Buổi “HV vắng · tính buổi”: kiểm tra khách có báo nghỉ trước không — có báo thì sửa thành “Không tính buổi”.</li>
          <li>Giáo viên bấm “Công đúng” / “Báo sai” ở trang Thu nhập — kết quả hiện ở cột “GV xác nhận”.</li>
          <li>Đủ giáo viên xác nhận đúng thì báo quản lý chốt lương.</li>
        </ol>
      </Card>
    </div>
  );
}
