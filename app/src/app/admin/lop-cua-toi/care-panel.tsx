"use client";

import { useActionState, useState } from "react";
import { logCareAction, type CareState } from "@/actions/care";
import {
  CARE_CHECKIN_DUE,
  CARE_CHECKIN_OVERDUE,
  CARE_KIND_LABEL,
  CARE_RESULTS,
  RENEW_AT_REMAINING,
  type CareKind,
} from "@/lib/care";
import { getSuggestedPackagePrice } from "@/lib/types";
import type { CoordinatorClass } from "@/lib/queries";

const initialState: CareState = {};

/** "2026-12-03" → "03/12". */
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const tr = (n: number | null) =>
  n ? `${(n / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr` : "";

/**
 * Chăm khách đang học: gói còn bao nhiêu buổi, lần hỏi thăm gần nhất, tới hạn
 * hỏi thăm / nhắc gia hạn chưa — kèm tin nhắn mẫu để sao chép và nút ghi lại
 * kết quả. Quy trình: 5–10 buổi hỏi thăm một lần, còn 3 buổi thì nhắc gia hạn.
 */
export default function CarePanel({ row, staffName }: { row: CoordinatorClass; staffName: string }) {
  const [kind, setKind] = useState<CareKind | null>(null);
  const [result, setResult] = useState("");
  const [copied, setCopied] = useState<CareKind | null>(null);
  const [state, formAction, pending] = useActionState(logCareAction, initialState);

  // Lưu xong thì đóng form (điều chỉnh ngay lúc render, không dùng effect).
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.success) {
      setKind(null);
      setResult("");
    }
  }

  const { pkg, sinceCheckin, careLogs } = row;
  const lastCheckin = careLogs.find((l) => l.kind === "checkin");
  const renewSoon = !!pkg && pkg.remaining <= RENEW_AT_REMAINING && !pkg.queued;
  const parent = row.guardian && row.guardian !== row.name ? row.guardian : null;
  const teacher = row.teacherName ? `thầy/cô ${row.teacherName}` : "giáo viên";
  const me = staffName.split(" ").pop() || "em";
  const p20 = getSuggestedPackagePrice(row.subject, 20);
  const p50 = getSuggestedPackagePrice(row.subject, 50);

  const messages: Record<CareKind, string> = {
    checkin: `Dạ em chào anh/chị${parent ? ` ${parent}` : ""}, em là ${me} bên Piano Guitar Đệm Hát ạ. Bạn ${row.name} đã học được ${row.sessionsDone} buổi ${row.subject} với ${teacher} rồi, anh/chị thấy bạn học thế nào ạ? Lịch học và cách dạy có ổn không, anh/chị cần trung tâm hỗ trợ gì thêm cứ nhắn em nhé 🥰`,
    renewal: `Dạ em chào anh/chị${parent ? ` ${parent}` : ""}, khóa ${row.subject} của bạn ${row.name} còn ${pkg?.remaining ?? 0} buổi nữa là hoàn thành rồi ạ. Để bạn học liên tục, không bị ngắt quãng, anh/chị muốn đăng ký tiếp khóa 20 buổi${p20 ? ` (${tr(p20)})` : ""} hay 50 buổi${p50 ? ` (${tr(p50)}, tặng thêm 5 buổi)` : " (tặng thêm 5 buổi)"} ạ?`,
  };

  async function copy(k: CareKind) {
    try {
      await navigator.clipboard.writeText(messages[k]);
      setCopied(k);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* trình duyệt chặn sao chép thì thôi */
    }
  }

  const dueTone =
    sinceCheckin >= CARE_CHECKIN_OVERDUE
      ? "text-coral-700"
      : sinceCheckin >= CARE_CHECKIN_DUE
        ? "text-amber-700"
        : "text-ink-500";
  const dueText =
    sinceCheckin >= CARE_CHECKIN_OVERDUE
      ? `Trễ hỏi thăm: đã học thêm ${sinceCheckin} buổi`
      : sinceCheckin >= CARE_CHECKIN_DUE
        ? `Đến hạn hỏi thăm (đã học thêm ${sinceCheckin} buổi)`
        : `Hỏi thăm lần tới sau ${CARE_CHECKIN_DUE - sinceCheckin} buổi nữa`;

  return (
    <div className="rounded-xl border border-navy-100 bg-white px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-ink-700">💚 Chăm sóc khách</span>
        {pkg && (
          <span className={`ml-auto text-xs tabular ${renewSoon ? "font-bold text-amber-700" : "text-ink-500"}`}>
            Gói: {pkg.used}/{pkg.total} buổi · còn {pkg.remaining}
          </span>
        )}
      </div>
      {pkg && pkg.queued > 0 && (
        <p className="text-[11px] font-semibold text-mint-700">
          ✓ Đã đăng ký khóa mới {pkg.queued} buổi — hết khóa này tự đếm lại từ buổi 1
        </p>
      )}
      {pkg && (
        <div className="h-1.5 rounded-full bg-ivory-200 overflow-hidden">
          <div
            className={`h-full rounded-full ${renewSoon ? "bg-amber-500" : "bg-mint-500"}`}
            style={{ width: `${Math.min(100, Math.round((pkg.used / Math.max(1, pkg.total)) * 100))}%` }}
          />
        </div>
      )}

      <p className={`text-xs font-semibold ${dueTone}`}>{dueText}</p>
      <p className="text-[11px] text-ink-500">
        {lastCheckin ? (
          <>
            Hỏi thăm gần nhất {dm(lastCheckin.date)} (buổi {lastCheckin.sessionNo})
            {lastCheckin.result ? ` · ${lastCheckin.result}` : ""}
          </>
        ) : (
          "Chưa hỏi thăm lần nào"
        )}
      </p>

      {renewSoon && (
        <p className="text-xs rounded-lg bg-amber-50 border border-amber-100 text-amber-800 px-2.5 py-1.5">
          {row.renewalReminded ? "✓ Đã nhắc gia hạn — " : "🔔 "}
          Gói còn <b>{pkg!.remaining}</b> buổi.{" "}
          {row.renewalReminded
            ? "Khách đóng tiền thì bấm Thu tiền bên dưới, chọn khóa mới."
            : `Nhắn khách gia hạn: 20 buổi ${tr(p20)} / 50 buổi ${tr(p50)} tặng 5.`}
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {(["checkin", ...(renewSoon ? ["renewal"] : [])] as CareKind[]).map((k) => (
          <span key={k} className="inline-flex gap-1.5">
            <button
              type="button"
              onClick={() => copy(k)}
              className="rounded-lg border border-navy-200 bg-white px-2.5 py-1 text-xs font-semibold text-ink-700 hover:bg-ivory-100"
            >
              {copied === k ? "✓ Đã chép" : `📋 Tin nhắn ${CARE_KIND_LABEL[k].toLowerCase()}`}
            </button>
            <button
              type="button"
              onClick={() => {
                setKind(kind === k ? null : k);
                setResult("");
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                kind === k ? "bg-navy-700 text-white" : "bg-navy-50 text-navy-700 hover:bg-navy-100"
              }`}
            >
              ✍️ Ghi {CARE_KIND_LABEL[k].toLowerCase()}
            </button>
          </span>
        ))}
      </div>

      {kind && (
        <form action={formAction} className="space-y-2 rounded-lg bg-ivory-50 border border-ivory-200 p-2.5">
          <input type="hidden" name="class_id" value={row.classId} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="session_no" value={row.sessionsDone} />
          <input type="hidden" name="result" value={result} />
          <p className="text-[11px] text-ink-500">Khách trả lời thế nào?</p>
          <div className="flex flex-wrap gap-1.5">
            {CARE_RESULTS[kind].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setResult(result === r ? "" : r)}
                className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
                  result === r ? "border-wood-500 bg-wood-50 text-wood-700" : "border-navy-200 bg-white text-ink-600"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            name="note"
            placeholder="Ghi chú (VD: muốn dời sang tối thứ 5, khen GV dạy dễ hiểu...)"
            className="w-full rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm"
          />
          {state.error && <p className="text-xs text-coral-600">{state.error}</p>}
          <button
            type="submit"
            disabled={pending}
            className="w-full rounded-lg bg-navy-700 hover:bg-navy-800 disabled:opacity-60 text-white text-sm font-semibold py-2"
          >
            {pending ? "Đang lưu..." : `Lưu ${CARE_KIND_LABEL[kind].toLowerCase()}`}
          </button>
        </form>
      )}

      {careLogs.length > 0 && (
        <ul className="text-[11px] text-ink-600 divide-y divide-ivory-200 border-t border-ivory-200">
          {careLogs.map((l) => (
            <li key={l.id} className="py-1 flex gap-2">
              <span className="tabular text-ink-400 shrink-0">{dm(l.date)}</span>
              <span className="min-w-0">
                <b>{CARE_KIND_LABEL[l.kind as CareKind] ?? l.kind}</b>
                {l.sessionNo ? ` · buổi ${l.sessionNo}` : ""}
                {l.result ? ` · ${l.result}` : ""}
                {l.note ? <span className="text-ink-500"> — {l.note}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
