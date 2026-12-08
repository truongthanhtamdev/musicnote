import Link from "next/link";
import type { BillRow } from "@/lib/thi-dua";
import { formatVND } from "@/lib/format";
import { Card } from "@/components/ui";

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const tr = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr` : formatVND(n);

/**
 * Từng bill các em giáo vụ thu trong tháng, gom theo người được tính doanh số —
 * để ai cũng thấy doanh số trên bảng xếp hạng đến từ khoản nào. Ảnh bill chỉ
 * mở được với quản lý và người phụ trách / người ghi khoản đó.
 */
export default function BillsSection({
  bills,
  monthLabel,
  viewerId,
  canManage,
}: {
  bills: BillRow[];
  monthLabel: string;
  viewerId: number;
  canManage: boolean;
}) {
  const groups = new Map<string, { name: string; staffId: number | null; rows: BillRow[] }>();
  for (const b of bills) {
    const key = b.staffId ? String(b.staffId) : "none";
    const g = groups.get(key) ?? { name: b.staffName ?? "Chưa gắn người đặt hẹn", staffId: b.staffId, rows: [] };
    g.rows.push(b);
    groups.set(key, g);
  }
  const list = [...groups.values()]
    .map((g) => ({
      ...g,
      total: g.rows.reduce((s, r) => s + r.amount, 0),
      kpi: g.rows.filter((r) => r.isNew).reduce((s, r) => s + r.amount, 0),
      missing: g.rows.filter((r) => !r.hasBill).length,
    }))
    // Phần của mình lên đầu, rồi theo doanh số KPI.
    .sort((a, b) => Number(b.staffId === viewerId) - Number(a.staffId === viewerId) || b.kpi - a.kpi || b.total - a.total);

  return (
    <Card>
      <div className="flex flex-wrap items-baseline gap-2 mb-1">
        <h2 className="font-semibold text-ink-900">🧾 Bill các em thu trong {monthLabel}</h2>
        <span className="text-xs text-ink-500">
          {bills.length} bill · tổng {tr(bills.reduce((s, b) => s + b.amount, 0))}
        </span>
        {canManage && (
          <Link href="/admin/lich-su-thu" className="ml-auto text-xs font-semibold text-wood-700 hover:underline">
            Đối chiếu bill →
          </Link>
        )}
      </div>
      <p className="text-xs text-ink-500 mb-3">
        Bill của <b>khách mới</b> (đóng lần đầu trong tháng) mới tính vào doanh số thi đua; khách cũ gia hạn vẫn liệt kê
        để đối chiếu. Bấm tên từng bạn để xem chi tiết.
      </p>
      {list.length === 0 ? (
        <p className="text-sm text-ink-400">Chưa có khoản thu nào trong {monthLabel}.</p>
      ) : (
        <div className="space-y-2">
          {list.map((g) => (
            <details
              key={g.staffId ?? "none"}
              open={g.staffId === viewerId || (canManage && list.length <= 4)}
              className="rounded-xl border border-navy-100 bg-white open:bg-ivory-50/40"
            >
              <summary className="cursor-pointer list-none px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <b className="text-ink-900">
                  {g.name}
                  {g.staffId === viewerId && <span className="ml-1 text-xs font-semibold text-wood-700">(bạn)</span>}
                </b>
                <span className="text-xs text-ink-500">{g.rows.length} bill</span>
                <span className="text-xs text-ink-500">
                  Tổng thu <b className="text-ink-800 tabular">{tr(g.total)}</b>
                </span>
                <span className="text-xs text-mint-700">
                  Tính KPI <b className="tabular">{tr(g.kpi)}</b>
                </span>
                {g.missing > 0 && (
                  <span className="text-xs font-semibold text-amber-700">⚠ {g.missing} khoản chưa có ảnh bill</span>
                )}
                <span className="ml-auto text-xs text-ink-400">▾</span>
              </summary>
              <ul className="divide-y divide-ivory-200 border-t border-ivory-200 text-sm">
                {g.rows.map((b) => {
                  const canView = canManage || b.staffId === viewerId || b.recordedBy === viewerId;
                  return (
                    <li key={b.id} className="px-3.5 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="tabular text-ink-400 w-11 shrink-0">{dm(b.paidAt)}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-800">{b.label}</span>
                      <b className="tabular text-ink-900 sm:w-32 sm:text-right">{formatVND(b.amount)}</b>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold sm:w-36 text-center ${
                          b.isNew ? "bg-mint-50 text-mint-700" : "bg-ivory-100 text-ink-500"
                        }`}
                      >
                        {b.isNew ? "Khách mới · tính KPI" : "Gia hạn"}
                      </span>
                      <span className="sm:w-48 flex items-center gap-2">
                      {b.hasBill ? (
                        canView ? (
                          <a
                            href={`/admin/bill/${b.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-mint-700 hover:underline"
                          >
                            🧾 Xem bill
                          </a>
                        ) : (
                          <span className="text-xs text-mint-700">🧾 Có bill</span>
                        )
                      ) : (
                        <span className="text-xs font-semibold text-amber-700">Chưa có bill</span>
                      )}
                      {b.verified && <span className="text-xs font-semibold text-navy-700">✓ Đã đối chiếu</span>}
                      </span>
                      {b.recordedByName && b.recordedBy !== b.staffId && (
                        <span className="w-full pl-14 text-[11px] text-ink-400">Người ghi: {b.recordedByName}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      )}
    </Card>
  );
}
