import { courseByClass, listMissedCheckins, nextSessionNumbers } from "@/lib/queries";
import { formatTimeRange, inNightGrace } from "@/lib/format";
import { DAY_LABELS } from "@/lib/types";
import type { MissedRow } from "./missed-checkin-panel";

/** Buổi giáo viên còn nợ điểm danh, đã định dạng sẵn cho MissedCheckinPanel. */
export function missedRowsForTeacher(teacherId: number): MissedRow[] {
  const missed = listMissedCheckins({ teacherId });
  if (missed.length === 0) return [];

  const nextNumbers = nextSessionNumbers(missed.map((m) => m.cls));
  const courses = courseByClass([...new Set(missed.map((m) => m.cls.id))]);

  return missed.map((m) => {
    const [, month, day] = m.date.split("-");
    return {
      classId: m.cls.id,
      studentName: m.cls.teacher_label || m.cls.student_name,
      subject: m.cls.subject,
      date: m.date,
      dayLabel: `${DAY_LABELS[new Date(`${m.date}T00:00:00`).getDay()]} ${day}/${month}`,
      timeRange: formatTimeRange(m.cls.start_time, m.cls.duration_minutes),
      daysLate: m.daysLate,
      nightGrace: inNightGrace(m.date, m.cls.start_time, m.cls.duration_minutes),
      sessionNumber: nextNumbers.get(m.cls.id),
      messengerUrl: m.cls.messenger_url ?? null,
      course: courses.get(m.cls.id),
    };
  });
}
