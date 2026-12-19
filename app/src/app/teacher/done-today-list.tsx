"use client";

import { useState } from "react";
import { Modal } from "@/components/modal";
import { IconCheckCircle } from "@/components/icons";
import { Card, CardHeader, StatusChip } from "@/components/ui";
import type { AttendanceRow } from "@/lib/types";
import AttendanceForm from "./attendance-form";

export interface DoneTodayItem {
  classId: number;
  studentName: string;
  timeRange: string;
  statusLabel: string;
  sessionNumber?: number;
  messengerUrl: string | null;
  course?: number;
  existing: AttendanceRow;
}

/**
 * Lớp đã điểm danh hôm nay — vẫn hiện ngay ở trang Hôm nay để giáo viên bấm
 * "Sửa" khi lỡ ghi sai (giáo viên tự sửa được trong ngày).
 */
export default function DoneTodayList({ items }: { items: DoneTodayItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const active = openIndex === null ? null : items[openIndex];

  return (
    <Card padded={false} className="border-mint-200">
      <CardHeader
        title="Đã điểm danh hôm nay"
        count={items.length}
        icon={<IconCheckCircle className="w-5 h-5 text-mint-500" />}
      />
      <ul className="divide-y divide-navy-100">
        {items.map((it, i) => (
          <li key={it.classId} className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-ink-900 truncate">{it.studentName}</p>
              <p className="text-xs text-ink-500 tabular">
                {it.timeRange}
                {it.sessionNumber ? ` · Buổi ${it.sessionNumber}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <StatusChip tone={it.existing.status === "completed" ? "mint" : "amber"}>{it.statusLabel}</StatusChip>
              <button
                type="button"
                onClick={() => setOpenIndex(i)}
                className="rounded-xl border border-wood-300 bg-white hover:bg-wood-50 text-wood-700 font-semibold px-4 py-2 text-sm transition"
              >
                Sửa
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="px-4 sm:px-5 py-2.5 border-t border-navy-100 text-xs text-ink-400">
        Bạn tự sửa được trong ngày (lớp khuya tới 12h trưa hôm sau). Qua ngày thì nhắn quản lý sửa giúp.
      </p>

      <Modal
        open={active !== null}
        onClose={() => setOpenIndex(null)}
        title="Sửa điểm danh"
        subtitle={active ? `${active.studentName} · ${active.timeRange}` : undefined}
      >
        {active && (
          <AttendanceForm
            classId={active.classId}
            sessionDate={active.existing.session_date}
            existing={active.existing}
            sessionNumber={active.sessionNumber}
            messengerUrl={active.messengerUrl}
            course={active.course}
            studentName={active.studentName}
            onSuccess={() => setOpenIndex(null)}
          />
        )}
      </Modal>
    </Card>
  );
}
