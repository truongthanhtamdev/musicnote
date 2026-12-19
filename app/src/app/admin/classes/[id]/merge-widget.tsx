"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { mergeClassIntoAction } from "@/actions/classes";
import { foldVietnamese } from "@/lib/format";

/**
 * Hai lớp ghi thành hai khách khác tên nhưng thật ra là một khách học nhiều
 * buổi/tuần (VD "Bún Đậu" và "2 bé Mia và Phoebe nhà anh Thiện"): chọn lớp kia
 * để gộp. Lớp này lấy tên khách, gói học, trạng thái của lớp được chọn.
 */
export default function MergeWidget({
  classId,
  name,
  candidates,
}: {
  classId: number;
  name: string;
  candidates: { id: number; label: string }[];
}) {
  const [target, setTarget] = useState("");
  const [q, setQ] = useState("");
  const fq = foldVietnamese(q.trim());
  const shown = fq ? candidates.filter((c) => foldVietnamese(c.label).includes(fq)) : candidates;
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const picked = candidates.find((c) => String(c.id) === target);

  return (
    <div className="p-5 space-y-2.5">
      <p className="text-sm text-ink-600">
        Lớp này thật ra là <b>buổi khác của một khách đã có</b>? Chọn lớp đó để gộp thành một khách (học nhiều buổi/tuần, dùng
        chung gói). Lịch sử điểm danh và học phí của từng buổi giữ nguyên.
      </p>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Gõ tên phụ huynh, tên bé hoặc mã HV để tìm..."
        className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
      />
      <select
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        className="w-full rounded-xl border border-navy-200 bg-white px-3 py-2 text-sm"
      >
        <option value="">-- Chọn khách để gộp ({shown.length}) --</option>
        {shown.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      {picked && (
        <p className="text-xs text-ink-500">
          Sau khi gộp, lớp <b>{name}</b> sẽ mang tên khách, gói học và trạng thái của <b>{picked.label}</b>.
        </p>
      )}
      {error && <p className="text-xs text-coral-700">{error}</p>}
      <button
        type="button"
        disabled={!picked || pending}
        onClick={() => {
          if (!picked || !confirm(`Gộp "${name}" vào khách "${picked.label}"?`)) return;
          startTransition(async () => {
            const res = await mergeClassIntoAction(classId, picked.id);
            if (res.error) setError(res.error);
            else router.refresh();
          });
        }}
        className="rounded-xl bg-navy-700 hover:bg-navy-800 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2"
      >
        {pending ? "Đang gộp..." : "Gộp vào khách này"}
      </button>
    </div>
  );
}
