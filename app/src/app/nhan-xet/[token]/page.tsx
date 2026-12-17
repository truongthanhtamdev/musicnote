import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getReport } from "@/lib/report";
import { ADMIN_AREA_ROLES } from "@/lib/types";
import { ContactButtons } from "@/components/contact-buttons";
import SummaryEditor from "./summary-editor";
import CopyLink from "./copy-link";
import ExportPanel from "./export-panel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nhận xét các buổi học", robots: { index: false, follow: false } };

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const monthLabel = (m: string) => `Tháng ${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;
const TONE: Record<string, string> = {
  ok: "",
  trial: "bg-sky-50 text-sky-700 ring-sky-200",
  off: "bg-amber-50 text-amber-700 ring-amber-200",
  warn: "bg-coral-50 text-coral-600 ring-coral-200",
};

/**
 * Trang phụ huynh xem "Nhận xét các buổi học" theo tháng — mở bằng link giáo
 * viên / giáo vụ gửi, không cần đăng nhập. Giáo viên của lớp đang đăng nhập thì
 * thấy thêm ô viết tổng kết tháng và nút sao chép link.
 */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ m?: string }>;
}) {
  const { token } = await params;
  const { m } = await searchParams;
  const r = getReport(token, m);
  if (!r) notFound();

  const s = await getSession();
  const canEdit = !!s && (ADMIN_AREA_ROLES.includes(s.role) || (s.role === "teacher" && r.teacherIds.includes(s.userId)));

  return (
    <main className="min-h-screen bg-ivory-100 px-4 py-6 sm:py-10 print:bg-white print:p-0">
      <div className="mx-auto w-full max-w-5xl space-y-4">
        <header className="text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-wood-600">Piano Guitar Đệm Hát</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink-900">Nhận xét các buổi học</h1>
        </header>

        {canEdit && (
          <div className="rounded-2xl border border-wood-200 bg-wood-50 px-4 py-3 text-sm text-ink-700 print:hidden">
            <p className="font-semibold text-ink-900">👀 Bạn đang xem với tư cách giáo viên / trung tâm</p>
            <p className="mt-0.5">
              Phụ huynh mở link này sẽ thấy đúng trang bên dưới (không có khung này và ô sửa tổng kết).
            </p>
            <CopyLink path={`/nhan-xet/${r.token}`} />
            <ExportPanel token={r.token} />
          </div>
        )}

        <section className="rounded-2xl border border-navy-100 bg-white p-5">
          <div className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            <p>
              <span className="text-ink-500">Học viên: </span>
              <b className="text-ink-900">{r.studentName}</b>
            </p>
            {r.guardianName && (
              <p>
                <span className="text-ink-500">Phụ huynh: </span>
                <b className="text-ink-900">{r.guardianName}</b>
              </p>
            )}
            <p>
              <span className="text-ink-500">Môn học: </span>
              <b className="text-ink-900">{r.subject}</b>
            </p>
            {r.teachers.length > 0 && (
              <p>
                <span className="text-ink-500">Giáo viên: </span>
                <b className="text-ink-900">{r.teachers.join(", ")}</b>
              </p>
            )}
          </div>

          <nav className="mt-4 flex flex-wrap gap-1.5 print:hidden" aria-label="Chọn tháng">
            {r.months.slice(0, 12).map((mm) => (
              <Link
                key={mm}
                href={`?m=${mm}`}
                className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 transition ${
                  mm === r.month ? "bg-navy-800 text-white ring-navy-800" : "bg-white text-ink-700 ring-navy-200 hover:bg-ivory-100"
                }`}
              >
                {monthLabel(mm)}
              </Link>
            ))}
          </nav>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[
              { label: "Buổi đã học", value: r.taught },
              { label: "Buổi OFF", value: r.offs },
              { label: "Gói học còn lại", value: r.pkg ? `${r.pkg.remaining} buổi` : "–", hint: r.pkg ? `đã học ${r.pkg.used}/${r.pkg.total}` : "" },
            ].map((k) => (
              <div key={k.label} className="rounded-xl bg-ivory-100 px-3 py-2.5">
                <div className="text-xs text-ink-500">{k.label}</div>
                <div className="text-lg font-bold tabular text-ink-900">{k.value}</div>
                {k.hint && <div className="text-[11px] text-ink-400">{k.hint}</div>}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-navy-100 bg-white">
          <h2 className="px-5 pt-4 font-bold text-ink-900">{monthLabel(r.month)}</h2>
          {r.rows.length === 0 ? (
            <p className="px-5 py-6 text-sm text-ink-500">Tháng này chưa có buổi học nào.</p>
          ) : (
            <>
              {/* Bảng cho máy tính / in */}
              <div className="hidden md:block overflow-x-auto p-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-navy-100 text-left text-xs uppercase tracking-wide text-ink-500">
                      <th className="px-2 py-2 w-20">Buổi</th>
                      <th className="px-2 py-2 w-28">Ngày học</th>
                      <th className="px-2 py-2 w-48">Bài học</th>
                      <th className="px-2 py-2">Nhận xét</th>
                      <th className="px-2 py-2 w-48">Bài tập về nhà</th>
                      <th className="px-2 py-2 w-36">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ivory-200 align-top">
                    {r.rows.map((x) => (
                      <tr key={x.id}>
                        <td className="px-2 py-2.5 font-semibold text-ink-900 whitespace-nowrap">{x.session ?? "–"}</td>
                        <td className="px-2 py-2.5 tabular text-ink-700 whitespace-nowrap">{dmy(x.date)}</td>
                        <td className="px-2 py-2.5 whitespace-pre-line text-ink-800">{x.lesson || "–"}</td>
                        <td className="px-2 py-2.5 whitespace-pre-line text-ink-700">{x.comment || <span className="text-ink-400">–</span>}</td>
                        <td className="px-2 py-2.5 whitespace-pre-line text-ink-700">{x.homework || <span className="text-ink-400">–</span>}</td>
                        <td className="px-2 py-2.5">
                          {x.tag && <span className={`inline-block rounded-lg px-2 py-0.5 text-xs font-semibold ring-1 ${TONE[x.tone]}`}>{x.tag}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Thẻ cho điện thoại */}
              <ul className="md:hidden divide-y divide-ivory-200 border-t border-ivory-200 mt-3">
                {r.rows.map((x) => (
                  <li key={x.id} className="px-5 py-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-ink-900">{x.session ?? "–"}</b>
                      <span className="text-sm tabular text-ink-500">{dmy(x.date)}</span>
                      {x.tag && <span className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ring-1 ${TONE[x.tone]}`}>{x.tag}</span>}
                    </div>
                    {x.lesson && (
                      <p className="text-sm text-ink-800 whitespace-pre-line">
                        <span className="text-ink-500">Bài học: </span>
                        {x.lesson}
                      </p>
                    )}
                    {x.comment && (
                      <p className="rounded-xl bg-ivory-50 px-3 py-2 text-sm text-ink-700 whitespace-pre-line">💬 {x.comment}</p>
                    )}
                    {x.homework && (
                      <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800 whitespace-pre-line">📝 BTVN: {x.homework}</p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {(r.summary || canEdit) && (
          <section className="rounded-2xl border border-navy-100 bg-white p-5">
            <h2 className="font-bold text-ink-900">📝 Nhận xét tổng kết {monthLabel(r.month).toLowerCase()}</h2>
            {canEdit ? (
              <SummaryEditor token={r.token} month={r.month} initial={r.summary ?? ""} />
            ) : (
              <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-700">{r.summary}</p>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-navy-100 bg-white p-5 text-center print:hidden">
          {r.ratingToken && (
            <Link
              href={`/danh-gia/${r.ratingToken}`}
              className="inline-flex items-center gap-2 rounded-xl bg-wood-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-wood-600"
            >
              ⭐ Đánh giá giáo viên
            </Link>
          )}
          <p className="mt-3 text-sm text-ink-500">Phụ huynh cần trao đổi thêm với trung tâm?</p>
          <div className="mt-2 flex justify-center">
            <ContactButtons label="" />
          </div>
        </section>
      </div>
    </main>
  );
}
