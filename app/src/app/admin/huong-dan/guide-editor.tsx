"use client";

import { useState, useTransition } from "react";
import { GuideView } from "@/components/guide-view";
import { Card, btn, field } from "@/components/ui";
import { saveGuideAction } from "@/actions/guide";

/** Sửa Hướng dẫn & quy định: ô chữ bên trái, xem trước đúng như giáo viên thấy bên phải. */
export default function GuideEditor({
  initial,
  defaultContent,
  syntax,
}: {
  initial: string;
  defaultContent: string;
  syntax: { mark: string; meaning: string }[];
}) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [notify, setNotify] = useState(true);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = text !== saved;

  const save = () =>
    start(async () => {
      const r = await saveGuideAction(text, notify, note);
      if (r.error) return setMsg({ ok: false, text: r.error });
      setSaved(text);
      setNote("");
      setMsg({ ok: true, text: notify ? `Đã lưu và báo cho ${r.notified ?? 0} giáo viên.` : "Đã lưu — giáo viên thấy bản mới ngay." });
    });

  return (
    <div className="grid gap-5 xl:grid-cols-2 items-start">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-ink-900">Nội dung</h2>
          <button
            type="button"
            className={btn.ghost}
            onClick={() => {
              if (confirm("Thay toàn bộ nội dung bằng bản gốc? (chưa lưu thì vẫn bấm Huỷ thay đổi được)")) setText(defaultContent);
            }}
          >
            Khôi phục bản gốc
          </button>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={28}
          spellCheck={false}
          aria-label="Nội dung hướng dẫn"
          className={`${field} font-mono text-[13px] leading-relaxed min-h-[50vh]`}
        />
        <details className="rounded-xl bg-ivory-50 px-3 py-2 text-xs text-ink-600">
          <summary className="cursor-pointer font-semibold text-ink-700">Cách gõ định dạng</summary>
          <table className="mt-2 w-full">
            <tbody>
              {syntax.map((s) => (
                <tr key={s.mark} className="align-top">
                  <td className="py-0.5 pr-3 font-mono text-ink-900 whitespace-nowrap">{s.mark}</td>
                  <td className="py-0.5">{s.meaning}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <label className="flex items-center gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="h-4 w-4 accent-wood-500" />
          Báo cho tất cả giáo viên (web + Telegram)
        </label>
        {notify && (
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Thay đổi gì? (không bắt buộc) — VD: thêm quy định điểm danh lớp bù"
            className={field}
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={save} disabled={pending || !dirty} className={btn.primary}>
            {pending ? "Đang lưu…" : "Lưu hướng dẫn"}
          </button>
          {dirty && (
            <button type="button" onClick={() => setText(saved)} className={btn.secondary}>
              Huỷ thay đổi
            </button>
          )}
          {msg && <span className={`text-sm ${msg.ok ? "text-mint-700" : "text-coral-600"}`}>{msg.text}</span>}
        </div>
      </Card>
      <Card className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Xem trước — giáo viên thấy như này</p>
        <GuideView content={text} />
      </Card>
    </div>
  );
}
