"use client";

import { useActionState, useState } from "react";
import { teacherSaveClassInfoAction } from "@/actions/classes";
import type { FormState } from "@/actions/teachers";
import { CLASS_STAGES, DAY_LABELS, DAY_ORDER, TEACHER_STAGES, classStage } from "@/lib/types";
import { foldVietnamese } from "@/lib/format";
import { CustomerActions, DeletedList } from "./customer-actions";

export interface InfoRow {
  mainId: number;
  ids: number[];
  code: string | null;
  customer: string;
  child: string | null;
  subject: string;
  flexible: boolean;
  slots: { id: number; day: number; time: string }[];
  courseCount: number | null;
  total: number | null;
  bonus: number;
  used: number | null;
  stage: string;
  stageLabel: string;
  stageClass: string;
  pausedUntil: string | null;
  link: string | null;
  /** Link Facebook cá nhân của khách. */
  personal: string | null;
  /** "YYYY-MM-DD HH:MM" giờ trung tâm. */
  checkedAt: string | null;
  scheduleFixedAt: string | null;
}

const initialState: FormState = {};
const input =
  "w-full rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-sm tabular focus:border-wood-400 focus:outline-none";
const lbl = "block text-[11px] font-semibold text-ink-500 mb-0.5";
const dmhm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;

type Slot = { key: string; id: number | null; day: number; time: string };

type Other = { mainId: number; ids: number[]; label: string; dupe: boolean };

/** Hai thẻ cùng môn, cùng mã HV hoặc cùng tên khách → nhiều khả năng là một khách bị ghi thành hai lớp. */
function sameCustomer(a: InfoRow, b: InfoRow): boolean {
  if (a.subject !== b.subject) return false;
  // Trùng mã HV, hoặc trùng tên (file cũ hay ghi mỗi buổi một mã khác nhau cho cùng một khách).
  if (a.code && b.code && a.code.trim().toUpperCase() === b.code.trim().toUpperCase()) return true;
  const name = (r: InfoRow) => foldVietnamese(`${r.customer}|${r.child ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim());
  return name(a) === name(b);
}

function RowForm({ row, others }: { row: InfoRow; others: Other[] }) {
  const [state, formAction, pending] = useActionState(teacherSaveClassInfoAction, initialState);
  const [slots, setSlots] = useState<Slot[]>(() =>
    row.slots.map((s) => ({ key: `s${s.id}`, id: s.id, day: s.day, time: s.time }))
  );
  const [removed, setRemoved] = useState<number[]>([]);
  const [stage, setStage] = useState(row.stage);
  const [dirty, setDirty] = useState(false);

  // Lưu xong: lấy lại lịch mới từ máy chủ (trang tự tải lại dữ liệu), bỏ đánh dấu đã sửa.
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.success) {
      setDirty(false);
      setRemoved([]);
    }
  }
  const [lastSlots, setLastSlots] = useState(row.slots);
  if (row.slots !== lastSlots) {
    setLastSlots(row.slots);
    setSlots(row.slots.map((s) => ({ key: `s${s.id}`, id: s.id, day: s.day, time: s.time })));
  }

  const paused = classStage(stage).paused;
  const scheduleChangedToday =
    row.scheduleFixedAt && row.checkedAt && row.scheduleFixedAt.slice(0, 10) === row.checkedAt.slice(0, 10);

  return (
    <li
      className={`rounded-2xl border p-4 space-y-3 ${
        row.scheduleFixedAt ? "bg-amber-50 border-amber-300" : "bg-white border-navy-100"
      }`}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink-900">
            {row.customer}
            <span className="ml-2 text-xs font-normal text-ink-500">{row.subject}</span>
          </p>
          {row.child && <p className="text-xs text-ink-500">Tên bé: {row.child}</p>}
        </div>
        <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${row.stageClass}`}>
          {row.stageLabel}
        </span>
      </div>

      <form
        action={formAction}
        onChange={() => setDirty(true)}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0"
      >
        <input type="hidden" name="main_id" value={row.mainId} />
        {row.ids.map((id) => (
          <input key={id} type="hidden" name="class_ids" value={id} />
        ))}
        {removed.map((id) => (
          <input key={id} type="hidden" name="remove_id" value={id} />
        ))}

        <div className="sm:col-span-2 lg:col-span-2">
          <label className={lbl}>Tên HV / Phụ huynh</label>
          <input name="customer" defaultValue={row.customer} placeholder="VD MS Trần Thị Thủy" className={input} />
        </div>
        <div>
          <label className={lbl}>Tên bé (nếu có)</label>
          <input name="child" defaultValue={row.child ?? ""} placeholder="Để trống nếu học viên là người lớn" className={input} />
        </div>
        <div>
          <label className={lbl}>Mã HV</label>
          <input name="code" defaultValue={row.code ?? ""} placeholder="Để trống — tự tạo khi Lưu" className={input} />
        </div>

        <div className="sm:col-span-2 lg:col-span-4">
          <label className={lbl}>Lịch học (thứ + giờ)</label>
          {(
            <div className="flex flex-wrap items-center gap-2">
              {slots.length === 0 && (
                <span className="text-sm text-amber-700">
                  {row.flexible ? "Chưa có lịch cố định (lịch linh động / lớp nhập từ file)." : "Chưa có lịch."}{" "}
                  {paused ? "Khách học lại thì bấm “+ Thêm lịch”." : ""}
                </span>
              )}
              {slots.map((s, i) => (
                <span key={s.key} className="inline-flex items-center gap-1 rounded-lg bg-ivory-50 border border-ivory-200 p-1">
                  <span className="text-[10px] font-bold text-ink-400 px-0.5">L{i + 1}</span>
                  <input type="hidden" name="slot_id" value={s.id ?? "new"} />
                  <select
                    name="slot_day"
                    value={s.day}
                    onChange={(e) =>
                      setSlots((cur) => cur.map((x) => (x.key === s.key ? { ...x, day: Number(e.target.value) } : x)))
                    }
                    aria-label={`Thứ lịch ${i + 1}`}
                    className="rounded-md border border-navy-200 bg-white px-1.5 py-1 text-sm"
                  >
                    {DAY_ORDER.map((d) => (
                      <option key={d} value={d}>
                        {DAY_LABELS[d]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    name="slot_time"
                    step={300}
                    required
                    value={s.time}
                    onChange={(e) =>
                      setSlots((cur) => cur.map((x) => (x.key === s.key ? { ...x, time: e.target.value } : x)))
                    }
                    aria-label={`Giờ lịch ${i + 1}`}
                    className="rounded-md border border-navy-200 bg-white px-1.5 py-1 text-sm tabular"
                  />
                  {slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSlots((cur) => cur.filter((x) => x.key !== s.key));
                        if (s.id) setRemoved((r) => [...r, s.id!]);
                        setDirty(true);
                      }}
                      className="px-1 text-coral-600 text-sm font-bold"
                      aria-label="Bỏ lịch này"
                      title="Bỏ lịch này"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
              {slots.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    const last = slots[slots.length - 1];
                    setSlots((cur) => [
                      ...cur,
                      { key: `n${Date.now()}`, id: null, day: last ? (last.day + 2) % 7 : 1, time: last?.time ?? "19:00" },
                    ]);
                    setDirty(true);
                  }}
                  className="rounded-lg border border-dashed border-navy-300 px-2.5 py-1.5 text-xs font-semibold text-wood-700 hover:bg-ivory-100"
                >
                  + Thêm lịch
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:col-span-2 lg:col-span-2">
          <div>
            <label className={lbl}>Khóa HT</label>
            <input name="course_count" type="number" min={1} defaultValue={row.courseCount ?? ""} className={input} />
          </div>
          <div>
            <label className={lbl}>Số tiết ĐK</label>
            <input name="total_sessions" type="number" min={1} defaultValue={row.total ?? ""} className={input} />
          </div>
          <div>
            <label className={lbl}>Đã học</label>
            <input name="used_sessions" type="number" min={0} defaultValue={row.used ?? ""} className={input} />
          </div>
          {row.bonus > 0 && <p className="col-span-3 text-[11px] text-ink-400">+ {row.bonus} tiết tặng</p>}
        </div>

        <div className={paused ? "grid grid-cols-2 gap-2" : ""}>
          <div>
            <label className={lbl}>Trạng thái</label>
            <select name="stage" value={stage} onChange={(e) => setStage(e.target.value)} className={input}>
              {CLASS_STAGES.filter((s) => TEACHER_STAGES.includes(s.value) || s.value === row.stage).map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {paused && (
            <div>
              <label className={lbl}>Dự kiến học lại</label>
              <input name="paused_until" type="date" defaultValue={row.pausedUntil ?? ""} className={input} />
            </div>
          )}
        </div>

        <div>
          <label className={lbl}>Link lớp học (nhóm Messenger / Zalo)</label>
          <div className="flex gap-1.5">
            <input name="messenger_url" defaultValue={row.link ?? ""} placeholder="Dán link nhóm" className={input} />
            {row.link && (
              <a
                href={row.link}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg border border-navy-200 px-2 py-1.5 text-xs font-semibold text-mint-700"
              >
                Mở
              </a>
            )}
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className={lbl}>Link Facebook của khách</label>
          <div className="flex gap-1.5">
            <input
              name="facebook_url"
              defaultValue={row.personal ?? ""}
              placeholder="Dán link Facebook — khách dùng Zalo thì để trống"
              className={input}
            />
            {row.personal && (
              <a
                href={row.personal}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg border border-navy-200 px-2 py-1.5 text-xs font-semibold text-mint-700"
              >
                Mở
              </a>
            )}
          </div>
        </div>

        <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
              dirty ? "bg-wood-500 hover:bg-wood-600" : "bg-navy-700 hover:bg-navy-800"
            }`}
          >
            {pending ? "Đang lưu..." : dirty ? "Lưu thay đổi" : row.checkedAt ? "Lưu lại" : "✓ Thông tin đúng — xác nhận"}
          </button>
          {state.error && <span className="text-xs text-coral-700">{state.error}</span>}
          {state.success && !dirty && <span className="text-xs text-mint-700">✓ Đã lưu vào hệ thống</span>}
          <span className="ml-auto text-[11px] text-ink-400">
            {row.checkedAt ? `Đã rà ${dmhm(row.checkedAt)}` : "Chưa rà"}
            {row.scheduleFixedAt && (
              <b className="ml-2 text-amber-700">
                🟨 Đã sửa lịch {scheduleChangedToday ? "" : dmhm(row.scheduleFixedAt)}
              </b>
            )}
          </span>
        </div>
      </form>
      <CustomerActions
        ids={row.ids}
        mainId={row.mainId}
        name={row.customer}
        paused={classStage(row.stage).paused}
        others={others}
      />
    </li>
  );
}

type Filter = "all" | "todo" | "dupe";

type Deleted = { ids: number[]; name: string; subject: string; schedule: string[]; at: string };

export default function InfoTable({ rows: allRows, deleted = [] }: { rows: InfoRow[]; deleted?: Deleted[] }) {
  // Khách đã bỏ khỏi lịch (Tạm OFF / Hẹn học sau) không nằm trong danh sách
  // đang dạy — gấp gọn ở mục riêng cuối trang, bấm mới mở để cho học lại.
  const rows = allRows.filter((r) => !classStage(r.stage).paused);
  const offRows = allRows.filter((r) => classStage(r.stage).paused);
  const labelOf = (r: InfoRow) =>
    `${r.customer}${r.child ? ` (${r.child})` : ""} · ${r.subject}${
      r.slots.length ? ` · ${r.slots.map((s) => `${DAY_LABELS[s.day]} ${s.time}`).join(", ")}` : ""
    }`;
  const done = rows.filter((r) => r.checkedAt).length;
  const othersOf = (r: InfoRow): Other[] =>
    allRows
      .filter((o) => o.mainId !== r.mainId)
      .map((o) => ({ mainId: o.mainId, ids: o.ids, label: labelOf(o), dupe: sameCustomer(r, o) }))
      .sort((a, b) => Number(b.dupe) - Number(a.dupe));
  const dupeIds = new Set(rows.filter((r) => rows.some((o) => o.mainId !== r.mainId && sameCustomer(r, o))).map((r) => r.mainId));
  const [filter, setFilter] = useState<Filter>("all");
  const shown = rows.filter((r) =>
    filter === "todo" ? !r.checkedAt : filter === "dupe" ? dupeIds.has(r.mainId) : true
  );
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white border border-navy-100 px-4 py-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-ink-800">
            Đã rà {done}/{rows.length} khách
          </span>
          <span className="text-xs text-ink-500">Khách chưa rà xếp lên đầu</span>
        </div>
        <div className="mt-2 h-2 rounded-full bg-ivory-200 overflow-hidden">
          <div
            className="h-full rounded-full bg-mint-500"
            style={{ width: `${rows.length ? Math.round((done / rows.length) * 100) : 0}%` }}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", `Tất cả ${rows.length}`],
            ["todo", `Chưa rà ${rows.length - done}`],
            ...(dupeIds.size ? ([["dupe", `🔗 Trùng khách ${dupeIds.size}`]] as [Filter, string][]) : []),
          ] as [Filter, string][]
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            onClick={() => setFilter(v)}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
              filter === v ? "bg-wood-500 border-wood-500 text-white" : "bg-white border-navy-200 text-ink-700"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {dupeIds.size > 0 && filter !== "dupe" && (
        <button
          type="button"
          onClick={() => setFilter("dupe")}
          className="w-full text-left rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800"
        >
          🔗 Có <b>{dupeIds.size} thẻ</b> trùng tên / mã HV cùng môn — có thể là 1 khách bị ghi thành nhiều lớp.{" "}
          <span className="font-semibold underline">Bấm để xem và gộp lại</span>
        </button>
      )}
      {filter === "dupe" && (
        <p className="text-xs text-ink-500 -mt-1">
          Các thẻ cùng môn và trùng mã HV hoặc trùng tên khách. Đúng là 1 khách học nhiều buổi/tuần thì bấm “Gộp thành 1 khách”:
          các buổi về chung 1 thẻ, dùng chung gói, số buổi đếm liền nhau. Điểm danh và học phí đã ghi giữ nguyên. Nếu là 2 khách khác
          nhau thật thì không cần làm gì.
        </p>
      )}
      {shown.length === 0 ? (
        <p className="text-sm text-ink-500">Không có khách nào ở mục này.</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((r) => (
            <RowForm
              key={r.mainId}
              row={r}
              others={othersOf(r)}
            />
          ))}
        </ul>
      )}
      {offRows.length > 0 && (
        <details className="rounded-2xl border border-navy-100 bg-white">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink-700">
            ⏸ Khách đã bỏ khỏi lịch ({offRows.length}) — đã ẩn khỏi lịch dạy, bấm để xem / cho học lại
          </summary>
          <div className="border-t border-ivory-200 p-3 space-y-3">
            <p className="text-xs text-ink-500">
              Khách Tạm OFF / Hẹn học sau không hiện ở Hôm nay, Lịch dạy, Lịch tuần. Khách học lại: thêm lịch (nếu chưa có) rồi
              đổi Trạng thái sang Đang học và bấm Lưu — khách quay lại lịch dạy. Lịch sử điểm danh vẫn xem ở Điểm danh và Học viên.
            </p>
            <ul className="space-y-3">
              {offRows.map((r) => (
                <RowForm key={r.mainId} row={r} others={othersOf(r)} />
              ))}
            </ul>
          </div>
        </details>
      )}
      <DeletedList items={deleted} />
    </div>
  );
}
