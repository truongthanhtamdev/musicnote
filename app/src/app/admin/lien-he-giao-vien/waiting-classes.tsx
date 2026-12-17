"use client";

import { openLink } from "@/lib/open-app";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { coordinatorAssignTeacherAction } from "@/actions/classes";
import type { RankedTeacher } from "@/lib/assign-suggest";

export interface WaitingItem {
  ids: number[];
  name: string;
  guardian: string | null;
  subject: string;
  schedule: string[];
  /** "Hôm nay · T2 14/12" */
  firstLabel: string | null;
  urgent: boolean;
  teachers: RankedTeacher[];
}

const zaloOf = (t: RankedTeacher) => {
  if (t.zalo) return t.zalo;
  const raw = (t.phone ?? "").replace(/[^\d+]/g, "");
  if (!raw) return null;
  return `https://zalo.me/${raw.startsWith("+84") ? `0${raw.slice(3)}` : raw.replace(/^\+/, "")}`;
};

/**
 * Lớp giáo vụ tự tạo đang chờ giáo viên: giáo viên đề xuất từ trên xuống
 * (rảnh giờ đó + đúng môn trước). Chọn một giáo viên → chép tin mời nhận lớp
 * và mở nhóm Zalo để hỏi; giáo viên đồng ý thì bấm Giao lớp.
 */
export default function WaitingClasses({ items }: { items: WaitingItem[] }) {
  if (!items.length)
    return (
      <p className="rounded-2xl border border-navy-100 bg-white px-4 py-5 text-sm text-ink-500">
        ✓ Không có lớp nào bạn tạo đang chờ giáo viên.
      </p>
    );
  return (
    <ul className="space-y-3">
      {items.map((it) => (
        <WaitingCard key={it.ids.join("-")} item={it} />
      ))}
    </ul>
  );
}

function WaitingCard({ item }: { item: WaitingItem }) {
  const [picked, setPicked] = useState<RankedTeacher | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const main = item.teachers.filter((t) => t.teachesSubject && t.speaksLanguage);
  const rest = item.teachers.filter((t) => !(t.teachesSubject && t.speaksLanguage));
  // Không ai khai dạy môn này (thường do tên môn ghi khác) thì hiện hết.
  const shown = main.length && !showAll ? main : item.teachers;
  const customer = item.guardian && item.guardian !== item.name ? `${item.name} (PH ${item.guardian})` : item.name;
  const invite = (t: RankedTeacher) =>
    `Dạ ${t.name} ơi, trung tâm có lớp ${item.subject} cho ${customer}: ${item.schedule.join(", ")}${
      item.firstLabel ? `, buổi đầu ${item.firstLabel.replace(/^.*· /, "")}` : ""
    }. Mình nhận lớp được không ạ? 🎵`;

  return (
    <li className="rounded-2xl border border-navy-100 bg-white p-4 space-y-3">
      <div>
        <p className="font-semibold text-ink-900">{customer}</p>
        <p className="text-sm text-ink-500">
          {item.subject} · {item.schedule.join(", ")}
          {item.firstLabel && (
            <b className={`ml-1.5 ${item.urgent ? "text-coral-600" : "text-ink-700"}`}>· Buổi đầu {item.firstLabel}</b>
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {shown.map((t, i) => {
          const reason = !t.teachesSubject
            ? `chưa dạy ${item.subject}`
            : !t.speaksLanguage
              ? "chưa dạy tiếng Anh"
              : t.available
                ? "rảnh giờ này"
                : "bận giờ này";
          const active = picked?.id === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setPicked(active ? null : t);
                setMsg("");
              }}
              className={`rounded-xl border px-3 py-1.5 text-sm font-medium transition ${
                active
                  ? "border-navy-700 bg-navy-700 text-white"
                  : t.fits
                    ? "border-mint-300 bg-mint-50 text-mint-800 hover:bg-mint-100"
                    : "border-navy-200 bg-white text-ink-600 hover:bg-ivory-100"
              }`}
            >
              {i === 0 && t.fits && !active && (
                <span className="mr-1 rounded-md bg-wood-500 px-1.5 py-0.5 text-[10px] font-bold text-white">Đề xuất #1</span>
              )}
              {t.name}
              <span className={`ml-1 text-xs ${active ? "text-white/80" : t.fits ? "text-mint-700" : "text-ink-400"}`}>
                · {reason}
              </span>
            </button>
          );
        })}
        {main.length > 0 && rest.length > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold text-wood-700 hover:underline"
          >
            {showAll ? "Thu gọn" : `+ ${rest.length} giáo viên khác (chưa dạy môn này)`}
          </button>
        )}
      </div>

      {picked && (
        <div className="rounded-xl border border-navy-100 bg-ivory-50 p-3 space-y-2">
          <p className="text-xs text-ink-500">Tin nhắn mời nhận lớp (tự chép khi bấm nút Zalo):</p>
          <p className="text-sm text-ink-800">{invite(picked)}</p>
          <div className="flex flex-wrap gap-2">
            {zaloOf(picked) ? (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(invite(picked));
                    setMsg("✓ Đã chép tin — dán vào Zalo rồi gửi");
                  } catch {
                    setMsg("Trình duyệt không cho chép tự động — bôi đen tin ở trên để chép");
                  }
                  openLink(zaloOf(picked)!);
                }}
                className="rounded-xl bg-[#0068ff] hover:bg-[#0056d6] px-3.5 py-2 text-sm font-semibold text-white"
              >
                💬 Chép tin & mở {picked.zalo ? "nhóm Zalo" : "Zalo"} {picked.name}
              </button>
            ) : (
              <span className="text-xs text-ink-500">Giáo viên chưa có Zalo / SĐT — nhờ quản lý bổ sung.</span>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!confirm(`Giao ${customer} (${item.schedule.join(", ")}) cho ${picked.name}?`)) return;
                startTransition(async () => {
                  const res = await coordinatorAssignTeacherAction(item.ids, picked.id);
                  if (res.error) setMsg(res.error);
                  else router.refresh();
                });
              }}
              className="rounded-xl bg-mint-600 hover:bg-mint-700 px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {pending ? "Đang giao..." : `✓ ${picked.name} nhận — Giao lớp`}
            </button>
          </div>
          {msg && <p className={`text-xs ${msg.startsWith("✓") ? "text-mint-700" : "text-coral-700"}`}>{msg}</p>}
        </div>
      )}
    </li>
  );
}
