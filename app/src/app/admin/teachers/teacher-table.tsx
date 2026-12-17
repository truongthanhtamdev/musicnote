"use client";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { deleteTeacherAction, type FormState } from "@/actions/teachers";
import { foldVietnamese, formatVND } from "@/lib/format";
import { IconSearch, IconTeacher } from "@/components/icons";
import { Avatar, EmptyState, StatusChip, TableShell, Th, field } from "@/components/ui";
import StarPicker from "./star-picker";

export interface TeacherLine {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  subjects: string[];
  languages: string[];
  classCount: number;
  payPerSession: number | null;
  active: boolean;
  /** Điểm quản lý chấm 1–5; null là chưa chấm. */
  score: number | null;
  /** Điểm hệ thống tự tính (tham khảo): chốt lớp mới + giữ lớp cũ. */
  auto: { score: number | null; conv: number | null; trials: number; keep: number | null } | null;
}

/** "Dương Ngọc Thảo Vy" → { given: "Vy", family: "Dương Ngọc Thảo" } — người Việt gọi nhau bằng tên. */
function splitName(name: string): { given: string; family: string } {
  const parts = name.trim().split(/\s+/);
  const given = parts.pop() ?? "";
  return { given, family: parts.join(" ") };
}

/**
 * Danh sách giáo viên, lọc ngay trên máy khi gõ vào ô tìm.
 *
 * Trung tâm đang có vài chục giáo viên nên dò bằng mắt là cực; dữ liệu đã nằm
 * sẵn trên trang nên gõ tới đâu lọc tới đó, không phải gọi lại server. Bỏ dấu
 * khi so nên gõ "thang" vẫn ra "GV THẮNG".
 */
export default function TeacherTable({
  teachers,
  isAdmin,
  canScore = false,
}: {
  teachers: TeacherLine[];
  isAdmin: boolean;
  /** Chỉ chủ trung tâm thấy và chấm điểm giáo viên. */
  canScore?: boolean;
}) {
  const [q, setQ] = useState("");

  const haystacks = useMemo(
    () =>
      teachers.map((t) =>
        foldVietnamese([t.name, t.email, t.phone ?? "", ...t.subjects].join(" "))
      ),
    [teachers]
  );

  const searching = q.trim() !== "";
  // Xếp theo TÊN (chữ cuối) A→Z, không theo họ. Khi tìm: ai có tên bắt đầu bằng
  // chữ vừa gõ lên đầu, rồi tới tên đệm / họ, cuối cùng là khớp email, SĐT, môn.
  const matched = useMemo(() => {
    const needle = foldVietnamese(q.trim());
    const key = (t: TeacherLine) => foldVietnamese(splitName(t.name).given);
    const rank = (t: TeacherLine) => {
      if (!needle) return 0;
      if (key(t).startsWith(needle)) return 0;
      if (foldVietnamese(t.name).split(/\s+/).some((w) => w.startsWith(needle))) return 1;
      return 2;
    };
    return teachers
      .filter((_, i) => !needle || haystacks[i].includes(needle))
      .map((t) => ({ t, r: rank(t), k: key(t) }))
      .sort((a, b) => a.r - b.r || a.k.localeCompare(b.k, "vi") || a.t.name.localeCompare(b.t.name, "vi"))
      .map((x) => x.t);
  }, [teachers, haystacks, q]);
  // Giáo viên đã nghỉ gom xuống cuối, gập lại — chỉ hiện khi bấm mở hoặc khi tìm kiếm.
  const [showRetired, setShowRetired] = useState(false);
  const retired = teachers.filter((t) => !t.active);
  const rows = (searching || showRetired ? matched : matched.filter((t) => t.active))
    .slice()
    .sort((a, b) => Number(b.active) - Number(a.active)); // sort ổn định: giữ thứ tự theo tên

  return (
    <div>
      <div className="p-4 border-b border-navy-100 relative">
        <IconSearch className="w-4 h-4 absolute left-7 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Gõ tên giáo viên (VD: Vy, Hân…), email, SĐT hoặc bộ môn..."
          aria-label="Tìm giáo viên"
          className={`${field} pl-9`}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={<IconTeacher className="w-6 h-6" />}
          title="Không tìm thấy giáo viên nào"
          description={`Không có ai khớp với "${q}".`}
        />
      ) : (
        <TableShell stackOnMobile>
          <thead>
            <tr>
              {canScore && <Th>Chấm điểm</Th>}
              <Th>Giáo viên</Th>
              <Th>Email</Th>
              <Th>SĐT</Th>
              <Th>Chuyên môn</Th>
              <Th>Ngôn ngữ</Th>
              <Th className="text-right">Số lớp</Th>
              {isAdmin && <Th className="text-right">Lương 60 phút</Th>}
              <Th>Trạng thái</Th>
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {rows.map((t) => (
              <tr key={t.id} className="hover:bg-ivory-50">
                {canScore && (
                  <td className="px-4 py-3 align-middle whitespace-nowrap">
                    <StarPicker teacherId={t.id} score={t.score} name={t.name} />
                    <span
                      className="block text-[10px] text-ink-400"
                      title="Hệ thống tự chấm từ % chốt lớp mới (khách học thử với GV này rồi đóng tiền) và % giữ lớp cũ — để tham khảo"
                    >
                      {t.auto?.score
                        ? `HT ${t.auto.score}★${t.auto.conv != null ? ` · chốt ${t.auto.conv}%` : ""}${
                            t.auto.keep != null ? ` · giữ ${t.auto.keep}%` : ""
                          }`
                        : "HT: chưa đủ dữ liệu"}
                    </span>
                  </td>
                )}
                <td className="px-4 py-3 align-middle">
                  <Link
                    href={`/admin/teachers/${t.id}`}
                    title="Xem lịch tuần & chi tiết giáo viên"
                    className="flex items-center gap-2.5 text-ink-900 hover:text-wood-700 min-w-[170px]"
                  >
                    <Avatar name={t.name} className="w-9 h-9 text-[11px] shrink-0" />
                    <span className="min-w-0">
                      <span className="block font-semibold text-[15px] leading-tight">{splitName(t.name).given}</span>
                      <span className="block text-xs text-ink-500 whitespace-nowrap">{t.name}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-3 text-ink-600 align-middle">
                  <span className="block max-w-[200px] truncate" title={t.email}>
                    {t.email}
                  </span>
                </td>
                <td className="px-4 py-3 text-ink-600 tabular whitespace-nowrap align-middle">{t.phone || "–"}</td>
                <td className="px-4 py-3 text-ink-600 align-middle">{t.subjects.join(", ") || "–"}</td>
                <td className="px-4 py-3 text-ink-600 whitespace-nowrap">
                  {t.languages.join(", ")}
                </td>
                <td className="px-4 py-3 text-right tabular text-ink-900 font-medium">
                  {t.classCount}
                </td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right tabular text-ink-700 whitespace-nowrap">
                    {t.payPerSession ? formatVND(t.payPerSession) : "–"}
                  </td>
                )}
                <td className="px-4 py-3">
                  <StatusChip tone={t.active ? "mint" : "neutral"}>
                    {t.active ? "Hoạt động" : "Ngừng"}
                  </StatusChip>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end">
                    {isAdmin && <DeleteTeacher teacher={t} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
      {!searching && retired.length > 0 && (
        <div className="px-4 py-3 border-t border-navy-100">
          <button
            type="button"
            onClick={() => setShowRetired((v) => !v)}
            className="text-sm font-semibold text-ink-500 hover:text-ink-900"
          >
            {showRetired ? "▲ Ẩn giáo viên đã nghỉ" : `▼ Xem ${retired.length} giáo viên đã nghỉ`}
          </button>
        </div>
      )}
    </div>
  );
}

const initialState: FormState = {};

/**
 * Nút xoá của một dòng. Lỗi (VD giáo viên đã có buổi dạy nên không xoá được)
 * hiện ngay dưới nút, khỏi phải dò lên đầu bảng tìm thông báo.
 */
function DeleteTeacher({ teacher }: { teacher: TeacherLine }) {
  const [state, formAction, pending] = useActionState(deleteTeacherAction, initialState);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        const warning =
          teacher.classCount > 0
            ? `Xoá giáo viên ${teacher.name}? ${teacher.classCount} lớp đang dạy sẽ chuyển về "Chưa xếp giáo viên".`
            : `Xoá giáo viên ${teacher.name}?`;
        if (!confirm(warning)) e.preventDefault();
      }}
    >
      <input type="hidden" name="teacher_id" value={teacher.id} />
      <button
        type="submit"
        disabled={pending}
        className="text-sm border border-coral-100 text-coral-600 hover:bg-coral-50 rounded-lg px-2.5 py-1 disabled:opacity-50"
      >
        {pending ? "..." : teacher.active ? "Xoá" : "Xoá hẳn"}
      </button>
      {state.notice && (
        <p className="mt-1 text-xs text-mint-700 text-left max-w-[260px] whitespace-normal">{state.notice}</p>
      )}
      {state.error && (
        <p className="mt-1 text-xs text-coral-600 text-left max-w-[260px] whitespace-normal">
          {state.error}
        </p>
      )}
    </form>
  );
}
