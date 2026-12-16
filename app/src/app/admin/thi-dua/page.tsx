import Link from "next/link";
import { requireRole } from "@/lib/guard";
import BillsSection from "./bills-section";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { formatVND, monthRangeOf, todayISO } from "@/lib/format";
import {
  FUND_EXPENSE_CATEGORY,
  XP_RULES,
  getThiDuaBoard,
  questsFor,
  type KpiEvent,
  type StaffScore,
  type TrackStat,
} from "@/lib/thi-dua";
import { Avatar, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import KpiForm from "./kpi-form";

/** "72,4tr" — đủ gọn để nhét vào ô bảng trên điện thoại. */
function million(n: number): string {
  if (n < 1_000_000) return formatVND(n);
  const m = n / 1_000_000;
  return `${m.toLocaleString("vi-VN", { maximumFractionDigits: m >= 100 ? 0 : 1 })}tr`;
}

function pct(n: number, of: number): number {
  return of > 0 ? Math.round((n / of) * 100) : 0;
}

const KIND_TEXT: Record<KpiEvent["kind"], { icon: string; verb: string }> = {
  book: { icon: "📅", verb: "đặt lịch học thử" },
  trial: { icon: "🎹", verb: "có buổi học thử xong" },
  win: { icon: "🎉", verb: "chốt khách mới" },
  checkin: { icon: "🕘", verb: "chấm công" },
  clip: { icon: "🎬", verb: "nộp clip" },
  care: { icon: "💚", verb: "chăm sóc khách" },
};

function whenText(date: string): string {
  const today = todayISO();
  if (date === today) return "hôm nay";
  const [y, m, d] = today.split("-").map(Number);
  const yest = new Date(y, m - 1, d - 1);
  const yISO = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
  if (date === yISO) return "hôm qua";
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function RankBadge({ rank }: { rank: number }) {
  const tone =
    rank === 1
      ? "bg-amber-200 text-amber-700"
      : rank === 2
        ? "bg-navy-100 text-navy-700"
        : rank === 3
          ? "bg-wood-200 text-wood-800"
          : "bg-ivory-100 text-ink-600";
  return (
    <span className={`inline-flex w-8 h-8 items-center justify-center rounded-full text-sm font-bold tabular ${tone}`}>
      {rank}
    </span>
  );
}

function RankMove({ s }: { s: StaffScore }) {
  if (s.prevRank == null || s.prevRank === s.rank) return <span className="text-xs text-ink-400">giữ hạng</span>;
  const up = s.prevRank > s.rank;
  return (
    <span className={`text-xs font-semibold ${up ? "text-mint-600" : "text-coral-600"}`}>
      {up ? "▲" : "▼"} {Math.abs(s.prevRank - s.rank)} hạng
    </span>
  );
}

/**
 * Bảng thi đua của thực tập sinh đặt hẹn: doanh số khách mới của cả team so
 * với mục tiêu, mốc thưởng %, bảng xếp hạng theo XP và việc nên làm hôm nay.
 * Ai trong khu quản trị cũng xem được; chỉ Quản lý sửa được mục tiêu.
 */
export default async function ThiDuaPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const canManage = MANAGE_ROLES.includes(session.role);
  const sp = await searchParams;
  const board = getThiDuaBoard(sp.m);
  const { team, config } = board;
  const me = board.staff.find((s) => s.id === session.userId) ?? null;
  const quests = me && board.isCurrentMonth ? questsFor(session.userId) : [];

  const monthLabel = `tháng ${Number(board.month.slice(5, 7))}/${board.month.slice(0, 4)}`;
  const prevMonth = monthRangeOf(board.from, -1).from.slice(0, 7);
  const nextMonth = monthRangeOf(board.from, 1).from.slice(0, 7);
  const leader = board.staff[0];
  const ahead = me && me.rank > 1 ? board.staff[me.rank - 2] : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={`🏆 Bảng thi đua ${monthLabel}`}
        subtitle={
          <>
            {board.isCurrentMonth ? (
              <>
                Còn <b>{board.daysLeft} ngày</b> ·{" "}
              </>
            ) : null}
            Điểm và doanh số tự tính từ việc làm thật trong hệ thống, không ai phải tự khai.
          </>
        }
        action={
          <div className="flex gap-2">
            <Link
              href={`?m=${prevMonth}`}
              className="rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm font-medium text-ink-700 hover:bg-ivory-100"
            >
              ← Tháng trước
            </Link>
            {!board.isCurrentMonth && (
              <Link
                href={board.month < todayISO().slice(0, 7) ? `?m=${nextMonth}` : "?"}
                className="rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm font-medium text-ink-700 hover:bg-ivory-100"
              >
                Tháng sau →
              </Link>
            )}
          </div>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr] lg:items-start">
        {/* ------------------------------ Cả team ------------------------------ */}
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-ink-900">🎯 Doanh số khách mới cả team</h2>
            <span className="text-sm text-ink-500">
              Tổng <b className="text-ink-900 tabular">{formatVND(team.revenue)}</b>
              {team.pool > 0 && (
                <>
                  {" "}· thưởng team tạm tính <b className="text-mint-700 tabular">{formatVND(team.pool)}</b>
                </>
              )}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-500">
            Hai mảng tính <b>riêng</b>: mỗi mảng có mục tiêu và mốc thưởng riêng, thưởng của mảng nào chia theo phần
            doanh số mỗi người mang về trong mảng đó.
          </p>
          <div className="mt-3 space-y-3">
            {team.tracks.map((t) => (
              <TrackBlock key={t.key} t={t} />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
            {[
              { label: "Lịch học thử đã đặt", value: team.booked },
              { label: "Học thử diễn ra", value: team.trials },
              { label: "Khách mới đóng tiền", value: team.newCustomers },
              { label: "Tỉ lệ chốt sau học thử", value: `${Math.min(100, pct(team.trialWins, team.trials))}%` },
            ].map((k) => (
              <div key={k.label} className="rounded-xl bg-ivory-100 px-3 py-2.5">
                <div className="text-xs text-ink-500">{k.label}</div>
                <div className="text-lg font-bold tabular">{k.value}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* ----------------------------- Thẻ của tôi ----------------------------- */}
        {me ? (
          <section className="order-first lg:order-none rounded-2xl bg-gradient-to-br from-navy-900 to-navy-700 text-white p-5">
            <div className="flex items-center gap-3.5">
              <Avatar name={me.name} className="w-14 h-14 text-lg ring-4 ring-wood-200" />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <b className="text-base leading-tight">
                    {me.name} · Cấp {me.level.level} “{me.level.title}”
                  </b>
                  <span className="rounded-full bg-amber-200 text-amber-700 text-xs font-bold px-2 py-0.5">
                    #{me.rank}
                  </span>
                </div>
                <div className="text-xs text-navy-200 mt-1">
                  {me.xp.toLocaleString("vi-VN")} XP · còn {me.level.toNext} XP lên cấp {me.level.level + 1}
                </div>
                <div className="mt-2 h-2.5 rounded-full bg-navy-600 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-200 to-wood-300"
                    style={{ width: `${pct(me.level.into, me.level.need)}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-4">
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <div className="text-xs text-navy-200">Doanh số khách mới</div>
                <b className="text-base tabular">{million(me.revenue)}</b>
              </div>
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <div className="text-xs text-navy-200">Chuỗi ngày</div>
                <b className="text-base">🔥 {me.streak} ngày</b>
              </div>
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <div className="text-xs text-navy-200">Thưởng team tạm tính</div>
                {team.pool > 0 ? (
                  <b className="text-base tabular">{million(me.bonus)}</b>
                ) : (
                  <b className="text-sm">Chưa tới mốc</b>
                )}
              </div>
            </div>
            <p className="text-xs text-navy-200 mt-3">
              {me.rank === 1 && me.xp > 0 ? (
                <>Bạn đang dẫn đầu 👑 Giữ vững nhé!</>
              ) : ahead ? (
                <>
                  Cần thêm <b className="text-white">{ahead.xp - me.xp + 1} XP</b> để vượt {ahead.name} lên #{ahead.rank} ⚡
                </>
              ) : (
                <>Đặt lịch học thử đầu tiên để lên bảng nhé!</>
              )}
              {me.revenue > 0 && <> · Bạn góp {Math.round(me.share * 100)}% doanh số team.</>}
            </p>
          </section>
        ) : (
          <Card>
            <h2 className="font-semibold text-ink-900 mb-2">📏 Cách tính</h2>
            <ul className="text-sm text-ink-700 space-y-1.5">
              <li>
                • <b>Doanh số</b> chỉ tính <b>khách mới</b>: tiền khách đóng trong tháng mà lần đóng đầu tiên cũng rơi
                vào tháng đó. Khách cũ gia hạn không tính.
              </li>
              <li>• Doanh số ghi cho người đặt hẹn của lớp (ô “Người đặt hẹn” ở trang lớp).</li>
              <li>
                • Thưởng team = % doanh số khách mới của cả team, vượt mốc nào cộng thêm % mốc đó; chia cho từng người
                theo phần doanh số họ mang về.
              </li>
              {leader && leader.xp > 0 && (
                <li>
                  • Đang dẫn đầu: <b>{leader.name}</b> với {leader.xp.toLocaleString("vi-VN")} XP.
                </li>
              )}
            </ul>
          </Card>
        )}
      </div>

      {board.fund.pct > 0 && (
        <Card>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-ink-900">🍻 Quỹ team ăn uống, đi chơi</h2>
            <span className="text-xs text-ink-500">
              {board.fund.pct}% doanh số khách mới mỗi tháng, tích luỹ từ tháng {Number(board.fund.start.slice(5, 7))}/
              {board.fund.start.slice(0, 4)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
            <div className="rounded-xl bg-amber-50 px-3 py-2.5">
              <div className="text-xs text-amber-700">Còn trong quỹ</div>
              <div className="text-xl font-extrabold tabular text-ink-900">{formatVND(board.fund.balance)}</div>
            </div>
            <div className="rounded-xl bg-ivory-100 px-3 py-2.5">
              <div className="text-xs text-ink-500">Góp {monthLabel}</div>
              <div className="text-lg font-bold tabular">+{formatVND(board.fund.thisMonth)}</div>
            </div>
            <div className="rounded-xl bg-ivory-100 px-3 py-2.5">
              <div className="text-xs text-ink-500">Tổng đã góp</div>
              <div className="text-lg font-bold tabular">{formatVND(board.fund.accumulated)}</div>
            </div>
            <div className="rounded-xl bg-ivory-100 px-3 py-2.5">
              <div className="text-xs text-ink-500">Đã chi</div>
              <div className="text-lg font-bold tabular">{formatVND(board.fund.spent)}</div>
            </div>
          </div>
          <p className="text-xs text-ink-400 mt-2">
            Tháng đang chạy còn tăng theo doanh số. Tiêu quỹ thì chủ trung tâm ghi ở Doanh thu → Chi phí, hạng mục “
            {FUND_EXPENSE_CATEGORY}”, số dư tự trừ.
          </p>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
        {/* ------------------------------ Xếp hạng ------------------------------ */}
        <Card padded={false}>
          <CardHeader title="Bảng xếp hạng" count={board.staff.length} />
          {board.staff.length === 0 ? (
            <EmptyState title="Chưa có thực tập sinh đặt hẹn nào" description="Thêm ở trang Nhân sự quản lý." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-ink-500 border-b border-navy-100">
                    <th className="px-4 py-2.5 w-12"></th>
                    <th className="px-2 py-2.5">Nhân viên</th>
                    <th className="px-2 py-2.5 text-right">XP</th>
                    <th className="px-2 py-2.5 text-right">Doanh số mới</th>
                    <th className="px-2 py-2.5 text-right">Đặt hẹn</th>
                    <th className="px-2 py-2.5 text-right">Học thử</th>
                    <th className="px-2 py-2.5 text-right">Khách mới</th>
                    {config.clipsPerWeek > 0 && <th className="px-2 py-2.5 text-right">Clip tuần</th>}
                    <th className="px-4 py-2.5">Huy hiệu</th>
                  </tr>
                </thead>
                <tbody>
                  {board.staff.map((s) => (
                    <tr
                      key={s.id}
                      className={`border-b border-ivory-200 last:border-0 ${s.id === session.userId ? "bg-wood-50" : ""}`}
                    >
                      <td className="px-4 py-2.5">
                        <RankBadge rank={s.rank} />
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={s.name} className="w-8 h-8 text-xs" />
                          <div className="min-w-0">
                            <b className="block truncate">
                              {s.name}
                              {s.id === session.userId ? " (bạn)" : ""}
                            </b>
                            <span className="block text-xs text-ink-500 whitespace-nowrap">
                              Cấp {s.level.level}
                              {board.isCurrentMonth && (
                                <>
                                  {" · "}
                                  <RankMove s={s} />
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-extrabold tabular">{s.xp.toLocaleString("vi-VN")}</td>
                      <td className="px-2 py-2.5 text-right tabular">
                        <b>{million(s.revenue)}</b>
                        {s.revenue > 0 && (
                          <span className="block text-[11px] text-ink-400">{Math.round(s.share * 100)}% team</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular">{s.booked}</td>
                      <td className="px-2 py-2.5 text-right tabular">{s.trials}</td>
                      <td className="px-2 py-2.5 text-right tabular font-semibold">{s.newCustomers}</td>
                      {config.clipsPerWeek > 0 && (
                        <td
                          className={`px-2 py-2.5 text-right tabular font-semibold ${
                            s.clipsWeek >= config.clipsPerWeek ? "text-mint-600" : "text-amber-700"
                          }`}
                        >
                          {s.clipsWeek}/{config.clipsPerWeek}
                        </td>
                      )}
                      <td className="px-4 py-2.5 whitespace-nowrap text-base">
                        {s.badges
                          .filter((b) => b.earned)
                          .map((b) => (
                            <span key={b.name} title={`${b.name}: ${b.hint}`}>
                              {b.icon}
                            </span>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="px-4 sm:px-5 py-4 border-t border-navy-100">
            <h3 className="font-semibold text-ink-900 mb-1.5">📣 Vừa xảy ra</h3>
            {board.feed.length === 0 ? (
              <p className="text-sm text-ink-400">Chưa có hoạt động nào trong {monthLabel}.</p>
            ) : (
              <ul className="divide-y divide-ivory-200">
                {board.feed.map((e, i) => {
                  const who = board.staff.find((s) => s.id === e.staffId)?.name ?? "";
                  const t = KIND_TEXT[e.kind];
                  return (
                    <li key={i} className="py-2 text-sm flex flex-wrap gap-x-1.5">
                      <span>{t.icon}</span>
                      <b>{who}</b>
                      <span>
                        {t.verb} {e.label}
                      </span>
                      <b className="text-wood-700">+{e.xp} XP</b>
                      <span className="text-xs text-ink-400 self-center">· {whenText(e.date)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-5">
          {quests.length > 0 && (
            <Card padded={false}>
              <CardHeader
                title="✅ Việc hôm nay của bạn"
                count={`${quests.filter((q) => q.done).length}/${quests.length}`}
              />
              <ul className="px-4 sm:px-5 py-1">
                {quests.map((q) => (
                  <li key={q.title} className="flex items-center gap-3 py-2.5 border-b border-ivory-200 last:border-0">
                    <span
                      className={`w-5 h-5 shrink-0 rounded-md border-2 flex items-center justify-center text-[11px] text-white ${
                        q.done ? "bg-mint-500 border-mint-500" : "border-ink-200"
                      }`}
                    >
                      {q.done ? "✓" : ""}
                    </span>
                    <div className="flex-1 min-w-0">
                      {q.href && !q.done ? (
                        <Link href={q.href} className="text-sm text-ink-900 hover:underline">
                          {q.title}
                        </Link>
                      ) : (
                        <span className={`text-sm ${q.done ? "line-through text-ink-400" : "text-ink-900"}`}>
                          {q.title}
                        </span>
                      )}
                      {q.detail && <span className="block text-xs text-ink-500 truncate">{q.detail}</span>}
                    </div>
                    {q.xp && <span className="text-xs font-bold text-wood-700">+{q.xp}</span>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="font-semibold text-ink-900 mb-3">🏅 Huy hiệu{me ? " của bạn" : ""}</h2>
            <div className="grid grid-cols-4 gap-2">
              {(me ?? board.staff[0])?.badges.map((b) => (
                <div
                  key={b.name}
                  title={b.hint}
                  className={`rounded-xl bg-ivory-100 px-1 py-2.5 text-center text-[11px] leading-tight text-ink-700 ${
                    me && !b.earned ? "opacity-40 grayscale" : ""
                  }`}
                >
                  <span className="block text-2xl mb-1">{b.icon}</span>
                  {b.name}
                </div>
              ))}
            </div>
            <p className="text-xs text-ink-400 mt-2">Giữ ngón tay / rê chuột lên huy hiệu để xem cách mở khoá.</p>
          </Card>

          <Card>
            <h2 className="font-semibold text-ink-900 mb-2">📏 Cách tính XP</h2>
            <ul className="text-sm divide-y divide-dashed divide-ivory-200">
              {XP_RULES.map((r) => (
                <li key={r.label} className="flex justify-between gap-3 py-1.5">
                  <span className="text-ink-700">{r.label}</span>
                  <b className="text-wood-700 tabular">+{r.xp}</b>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-400 mt-2">
              Mỗi 150 XP lên một cấp. Mỗi tháng tính lại từ đầu. Chấm công nhiều lần trong ngày vẫn chỉ cộng một lần.
            </p>
          </Card>
        </div>
      </div>

      <BillsSection bills={board.bills} monthLabel={monthLabel} viewerId={session.userId} canManage={canManage} />

      {canManage && (
        <Card>
          <h2 className="font-semibold text-ink-900 mb-1">⚙️ Mục tiêu &amp; mốc thưởng của team</h2>
          <p className="text-sm text-ink-500 mb-4">
            Chỉ tính doanh số <b>khách mới</b> của Piano Guitar Đệm Hát (không tính khách cũ gia hạn và học viên riêng của
            giáo viên). Vượt mốc nào thì cả team được thưởng thêm % của mốc đó (các mốc cộng dồn). Quỹ team trích riêng, tích
            luỹ qua các tháng.
          </p>
          <KpiForm config={config} />
        </Card>
      )}
    </div>
  );
}

/** Một mảng (Âm nhạc / Tiếng Việt): doanh số, thanh tiến độ có vạch mốc thưởng, thưởng tạm tính. */
function TrackBlock({ t }: { t: TrackStat }) {
  const p = pct(t.revenue, t.target);
  return (
    <div className="rounded-2xl border border-navy-100 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold text-ink-900">
          {t.key === "vi" ? "📚" : "🎵"} {t.label} · mục tiêu {formatVND(t.target)}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {t.pct > 0 && (
            <span className="rounded-full bg-mint-50 text-mint-700 text-xs font-bold px-2.5 py-1">
              ✅ Đang được thưởng {t.pct}%
            </span>
          )}
          {t.nextTier && (
            <span className="rounded-full bg-amber-50 text-amber-700 text-xs font-bold px-2.5 py-1">
              🎁 Vượt {million(t.nextTier.at)} → thưởng thêm {t.nextTier.pct}%
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-2 mt-1.5">
        <span className="text-2xl font-extrabold tracking-tight tabular">{formatVND(t.revenue)}</span>
        <span className="text-sm text-ink-500">
          · {p}% · {t.newCustomers} khách mới
          {t.expectedByToday != null && (
            <>
              {" "}
              · đúng tiến độ hôm nay cần {million(t.expectedByToday)} →{" "}
              {t.revenue >= t.expectedByToday ? (
                <b className="text-mint-600">vượt {million(t.revenue - t.expectedByToday)}</b>
              ) : (
                <b className="text-coral-600">thiếu {million(t.expectedByToday - t.revenue)}</b>
              )}
            </>
          )}
        </span>
      </div>

      <div className="relative mt-2.5 h-3.5 rounded-full bg-ivory-200 overflow-hidden">
        <div
          className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r ${
            t.key === "vi" ? "from-sky-600 to-sky-500" : "from-mint-600 to-mint-500"
          }`}
          style={{ width: `${Math.min(100, p)}%` }}
        />
        {t.tiers.map((x) => (
          <div
            key={x.at}
            className="absolute inset-y-0 w-0.5 bg-ink-900/40"
            style={{ left: `${Math.min(99.5, pct(x.at, t.target))}%` }}
          />
        ))}
      </div>
      <div className="relative h-5 mt-1 text-[11px] text-ink-500">
        {t.tiers.map((x) => (
          <span
            key={x.at}
            className="absolute -translate-x-full whitespace-nowrap font-semibold"
            style={{ left: `${Math.min(100, pct(x.at, t.target))}%` }}
          >
            {million(x.at)} · +{x.pct}%
          </span>
        ))}
      </div>

      <div className="mt-2 rounded-xl bg-ivory-100 px-3.5 py-2.5 text-sm">
        {t.pct > 0 && (
          <span className="block">
            💰 Thưởng {t.label} tạm tính: <b className="tabular">{formatVND(t.pool)}</b> ({t.pct}% doanh số khách mới).
          </span>
        )}
        {t.nextTier ? (
          <span className="block">
            Còn <b className="tabular">{formatVND(t.nextTier.at - t.revenue)}</b> nữa là được thưởng thêm{" "}
            <b>{t.nextTier.pct}%</b> (lên {t.pct + t.nextTier.pct}%).
          </span>
        ) : (
          t.pct === 0 && <span className="block">Chưa đặt mốc thưởng nào.</span>
        )}
        {t.unassigned > 0 && (
          <span className="block text-xs text-ink-500 mt-1">
            Trong đó {formatVND(t.unassigned)} từ lớp chưa gắn người đặt hẹn — vẫn tính cho team, chưa tính cho riêng ai.
          </span>
        )}
      </div>
    </div>
  );
}
