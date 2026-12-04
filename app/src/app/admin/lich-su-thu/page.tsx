import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { firstDayOfMonth, formatVND, lastDayOfMonth, localFromSqlUtc } from "@/lib/format";
import { formatPayerLabel } from "@/lib/types";
import { MonthNav } from "@/components/month-nav";
import { BillLink } from "@/components/bill-picker";
import { Card, CardHeader, EmptyState, PageHeader, btn, field, label } from "@/components/ui";
import { IconWallet } from "@/components/icons";
import VerifyButton from "./verify-button";

interface Row {
  id: number;
  amount: number;
  paid_at: string;
  note: string | null;
  created_at: string;
  bill_photo: string | null;
  verified_at: string | null;
  class_id: number | null;
  student_name: string | null;
  guardian_name: string | null;
  subject: string | null;
  recorded_by: number | null;
  recorder: string | null;
  coordinator: string | null;
  verifier: string | null;
}

/**
 * Lịch sử thanh toán để chủ trung tâm soát kỹ từng khoản: ai thu, thu của
 * khách nào, có ảnh bill chưa, đã đối chiếu với sao kê ngân hàng chưa. Lọc
 * theo người thu / bill / đối chiếu để soát nhanh phần còn thiếu.
 */
export default async function PaymentHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; who?: string; bill?: string; check?: string }>;
}) {
  await requireRole(["admin"]);
  const sp = await searchParams;
  const from = sp.from || firstDayOfMonth();
  const to = sp.to || lastDayOfMonth();

  const all = db
    .prepare(
      `SELECT p.id, p.amount, p.paid_at, p.note, p.created_at, p.bill_photo, p.verified_at, p.class_id, p.recorded_by,
              c.student_name, c.guardian_name, c.subject,
              r.name AS recorder, co.name AS coordinator, v.name AS verifier
         FROM payments p
         LEFT JOIN classes c ON c.id = p.class_id
         LEFT JOIN users r ON r.id = p.recorded_by
         LEFT JOIN users co ON co.id = c.coordinator_id
         LEFT JOIN users v ON v.id = p.verified_by
        WHERE p.paid_at BETWEEN ? AND ?
        ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(from, to) as Row[];

  const rows = all.filter(
    (r) =>
      (!sp.who || (sp.who === "none" ? r.recorded_by == null : String(r.recorded_by) === sp.who)) &&
      (!sp.bill || (sp.bill === "yes" ? !!r.bill_photo : !r.bill_photo)) &&
      (!sp.check || (sp.check === "yes" ? !!r.verified_at : !r.verified_at))
  );

  const total = rows.reduce((s, r) => s + r.amount, 0);
  const noBill = rows.filter((r) => !r.bill_photo).length;
  const unchecked = rows.filter((r) => !r.verified_at);

  // Tổng theo người ghi khoản thu (cả kỳ, không theo bộ lọc khác) — soát nhanh ai thu bao nhiêu.
  const byRecorder = new Map<string, { id: string; name: string; count: number; amount: number; noBill: number; unchecked: number }>();
  for (const r of all) {
    const key = r.recorded_by == null ? "none" : String(r.recorded_by);
    const g = byRecorder.get(key) ?? {
      id: key,
      name: r.recorder ?? "Không rõ (khoản cũ)",
      count: 0,
      amount: 0,
      noBill: 0,
      unchecked: 0,
    };
    g.count++;
    g.amount += r.amount;
    if (!r.bill_photo) g.noBill++;
    if (!r.verified_at) g.unchecked++;
    byRecorder.set(key, g);
  }
  const recorders = [...byRecorder.values()].sort((a, b) => b.amount - a.amount);

  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { from, to, who: sp.who, bill: sp.bill, check: sp.check, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `?${p.toString()}`;
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-xs font-semibold border transition ${
      active ? "bg-wood-500 border-wood-500 text-white" : "bg-white border-navy-200 text-ink-700 hover:border-navy-300"
    }`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lịch sử thanh toán"
        subtitle="Soát từng khoản thu: ai thu, của khách nào, có ảnh bill chưa. Đối chiếu với sao kê ngân hàng xong thì bấm “Đối chiếu” để đánh dấu."
      />

      <Card>
        <form className="flex flex-wrap gap-3 items-end">
          <div>
            <label className={label} htmlFor="h-from">
              Từ ngày
            </label>
            <input id="h-from" name="from" type="date" defaultValue={from} className={field} />
          </div>
          <div>
            <label className={label} htmlFor="h-to">
              Đến ngày
            </label>
            <input id="h-to" name="to" type="date" defaultValue={to} className={field} />
          </div>
          <button type="submit" className={btn.primary}>
            Xem
          </button>
        </form>
        <div className="mt-3">
          <MonthNav from={from} />
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Tổng tiền (theo bộ lọc)", value: formatVND(total) },
          { label: "Số khoản", value: rows.length },
          { label: "Chưa có ảnh bill", value: noBill, warn: noBill > 0 },
          { label: "Chưa đối chiếu", value: `${unchecked.length} · ${formatVND(unchecked.reduce((s, r) => s + r.amount, 0))}`, warn: unchecked.length > 0 },
        ].map((k) => (
          <div
            key={k.label}
            className={`rounded-2xl border px-4 py-3 ${k.warn ? "bg-amber-50 border-amber-100" : "bg-white border-navy-100"}`}
          >
            <div className={`text-xs ${k.warn ? "text-amber-700" : "text-ink-500"}`}>{k.label}</div>
            <div className="text-lg font-bold tabular text-ink-900">{k.value}</div>
          </div>
        ))}
      </div>

      {recorders.length > 0 && (
        <Card padded={false}>
          <CardHeader title="Theo người thu" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-ink-500 border-b border-navy-100">
                  <th className="px-4 py-2">Người thu</th>
                  <th className="px-2 py-2 text-right">Số khoản</th>
                  <th className="px-2 py-2 text-right">Số tiền</th>
                  <th className="px-2 py-2 text-right">Chưa có bill</th>
                  <th className="px-4 py-2 text-right">Chưa đối chiếu</th>
                </tr>
              </thead>
              <tbody>
                {recorders.map((g) => (
                  <tr key={g.id} className="border-b border-ivory-200 last:border-0">
                    <td className="px-4 py-2">
                      <Link href={qs({ who: g.id })} className="font-semibold text-ink-900 hover:underline">
                        {g.name}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-right tabular">{g.count}</td>
                    <td className="px-2 py-2 text-right tabular font-semibold">{formatVND(g.amount)}</td>
                    <td className={`px-2 py-2 text-right tabular ${g.noBill ? "text-amber-700 font-semibold" : "text-ink-400"}`}>
                      {g.noBill}
                    </td>
                    <td className={`px-4 py-2 text-right tabular ${g.unchecked ? "text-amber-700 font-semibold" : "text-ink-400"}`}>
                      {g.unchecked}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card padded={false}>
        <CardHeader title="Các khoản thu" count={rows.length} icon={<IconWallet className="w-5 h-5" />} />
        <div className="px-4 sm:px-5 py-3 flex flex-wrap gap-2 border-b border-navy-100">
          <Link href={qs({ who: undefined })} className={chip(!sp.who)}>
            Mọi người thu
          </Link>
          {recorders.map((g) => (
            <Link key={g.id} href={qs({ who: g.id })} className={chip(sp.who === g.id)}>
              {g.name}
            </Link>
          ))}
          <span className="w-px bg-navy-100 mx-1" />
          <Link href={qs({ bill: sp.bill === "no" ? undefined : "no" })} className={chip(sp.bill === "no")}>
            Chưa có bill
          </Link>
          <Link href={qs({ check: sp.check === "no" ? undefined : "no" })} className={chip(sp.check === "no")}>
            Chưa đối chiếu
          </Link>
          <Link href={qs({ check: sp.check === "yes" ? undefined : "yes" })} className={chip(sp.check === "yes")}>
            Đã đối chiếu
          </Link>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="Không có khoản thu nào" description="Đổi khoảng ngày hoặc bỏ bớt bộ lọc." />
        ) : (
          <ul className="divide-y divide-navy-100">
            {rows.map((r) => {
              const who = r.student_name
                ? formatPayerLabel({ student_name: r.student_name, guardian_name: r.guardian_name })
                : "Không gắn lớp";
              return (
                <li key={r.id} className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {r.bill_photo ? (
                    <a href={`/admin/bill/${r.id}`} target="_blank" rel="noopener noreferrer" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh bill riêng tư, phục vụ qua route có kiểm quyền */}
                      <img
                        src={`/admin/bill/${r.id}`}
                        alt={`Bill ${who}`}
                        className="h-14 w-14 rounded-lg object-cover border border-navy-100"
                        loading="lazy"
                      />
                    </a>
                  ) : (
                    <span className="h-14 w-14 shrink-0 rounded-lg border border-dashed border-amber-300 bg-amber-50 text-[10px] text-amber-700 flex items-center justify-center text-center leading-tight">
                      Chưa
                      <br />
                      có bill
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <b className="tabular text-ink-900">{formatVND(r.amount)}</b>
                      {r.class_id ? (
                        <Link href={`/admin/classes/${r.class_id}`} className="text-sm text-navy-700 hover:underline truncate">
                          {who}
                          {r.subject ? ` · ${r.subject}` : ""}
                        </Link>
                      ) : (
                        <span className="text-sm text-ink-500">{who}</span>
                      )}
                    </div>
                    <p className="text-xs text-ink-500">
                      Ngày thu {r.paid_at.slice(8, 10)}/{r.paid_at.slice(5, 7)}/{r.paid_at.slice(0, 4)} · ghi lúc{" "}
                      {localFromSqlUtc(r.created_at).slice(11, 16)} {localFromSqlUtc(r.created_at).slice(8, 10)}/
                      {localFromSqlUtc(r.created_at).slice(5, 7)} bởi <b className="text-ink-700">{r.recorder ?? "không rõ"}</b>
                      {r.coordinator && r.coordinator !== r.recorder ? ` · khách của ${r.coordinator}` : ""}
                    </p>
                    {r.note && <p className="text-xs text-ink-600 truncate">📝 {r.note}</p>}
                  </div>
                  <div className="flex items-center gap-3 ml-auto">
                    <BillLink paymentId={r.id} hasBill={!!r.bill_photo} />
                    <VerifyButton id={r.id} verified={!!r.verified_at} by={r.verifier ?? undefined} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
