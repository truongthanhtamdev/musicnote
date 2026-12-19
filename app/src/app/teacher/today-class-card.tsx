"use client";

import { useState } from "react";
import { Modal } from "@/components/modal";
import { IconAlert, IconCheckCircle, SubjectIcon } from "@/components/icons";
import { UsedSessionsEditor } from "@/components/used-sessions-editor";
import { JoinClassLink } from "@/components/join-class-link";
import { Avatar, CustomerName, ProgressBar, StatusChip, btn, packageTone } from "@/components/ui";
import { formatTimeRange } from "@/lib/format";
import type { PackageProgress } from "@/lib/queries";
import AttendanceForm from "./attendance-form";
import { ContactLinks } from "@/components/contact-links";

export interface TodayClass {
  id: number;
  student_name: string;
  guardian_name: string | null;
  facebook_url: string | null;
  subject: string;
  level: string | null;
  language: string;
  start_time: string;
  duration_minutes: number;
  trial_pending: number;
  meeting_url: string | null;
  messenger_url?: string | null;
  /** SĐT khách — gọi / nhắn Zalo, WhatsApp khi khách chưa vào lớp đúng giờ. */
  student_phone?: string | null;
}

export default function TodayClassCard({
  cls,
  sessionDate,
  progress,
  sessionNumber,
  overdue,
  confirmed,
}: {
  cls: TodayClass;
  sessionDate: string;
  progress: PackageProgress | null;
  /** Buổi thứ mấy điền sẵn — 0 khi lớp còn chờ buổi học thử. */
  sessionNumber?: number;
  /** Đã qua giờ kết thúc mà chưa điểm danh. */
  overdue: boolean;
  /** Học viên đã báo trước là sẽ tham gia buổi hôm nay. */
  confirmed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isTrial = !!cls.trial_pending;
  // Names of other students on the same package — a customer who enrolled two
  // of their kids on one gói, so the remaining count below is shared.
  const sharedStudents = [
    ...new Set(
      (progress?.sharedWith ?? [])
        .map((s) => s.teacher_label || s.student_name)
        .filter((name) => name !== cls.student_name)
    ),
  ];

  return (
    <li className="relative pl-6 sm:pl-8">
      {/* Trục thời gian */}
      <span
        className={`absolute left-0 top-6 w-3 h-3 rounded-full border-2 border-white ring-2 ${
          overdue ? "bg-wood-500 ring-wood-100" : "bg-amber-500 ring-amber-100"
        }`}
        aria-hidden="true"
      />
      <span
        className="absolute left-[5px] top-9 bottom-0 w-px bg-navy-100 last:hidden"
        aria-hidden="true"
      />

      <div
        className={`bg-white rounded-2xl border p-4 mb-3 transition ${
          overdue ? "border-wood-200 bg-wood-50/40" : "border-navy-100"
        }`}
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-[62px] shrink-0">
            <p className="text-base font-bold text-ink-900 tabular leading-tight">
              {cls.start_time}
            </p>
            <p className="text-xs text-ink-400 tabular">
              – {formatTimeRange(cls.start_time, cls.duration_minutes).split(" - ")[1]}
            </p>
          </div>

          <Avatar name={cls.student_name} className="w-10 h-10 text-xs" />

          <div className="min-w-[140px] flex-1">
            <p className="font-semibold text-ink-900 truncate">
              {cls.student_name}
              {cls.language === "en" && (
                <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-navy-50 text-navy-700 align-middle">
                  EN
                </span>
              )}
            </p>
            <p className="text-sm text-ink-500 flex items-center gap-1.5 mt-0.5">
              <SubjectIcon subject={cls.subject} className="w-4 h-4 text-wood-500" />
              <span className="truncate">
                {cls.subject}
                {cls.level ? ` · ${cls.level}` : ""}
              </span>
              {(cls.guardian_name || cls.facebook_url) && (
                <span className="flex items-center gap-1 min-w-0">
                  <span className="shrink-0">· KH:</span>
                  <CustomerName
                    name={cls.guardian_name}
                    facebookUrl={cls.facebook_url}
                    className="truncate"
                  />
                </span>
              )}
            </p>
            {cls.student_phone && (
              <div className="mt-1">
                <ContactLinks phone={cls.student_phone} />
              </div>
            )}

            {progress && (
              <div className="mt-2 w-full max-w-[260px]">
                <div className="flex items-center justify-between text-xs mb-1 gap-2">
                  <span className="text-ink-500">
                    <UsedSessionsEditor progress={progress} size="xs" readOnly />
                  </span>
                  <span
                    className={`font-semibold tabular shrink-0 ${
                      progress.remaining <= 3
                        ? "text-coral-600"
                        : progress.remaining <= 5
                          ? "text-amber-700"
                          : "text-ink-500"
                    }`}
                  >
                    còn {progress.remaining}
                  </span>
                </div>
                <ProgressBar
                  value={progress.used}
                  max={progress.total}
                  tone={packageTone(progress.remaining)}
                />
                {sharedStudents.length > 0 && (
                  <p className="text-[11px] text-ink-400 mt-1 truncate">
                    Gói chung của khách hàng · học cùng {sharedStudents.join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="w-full sm:w-auto sm:ml-auto shrink-0 flex flex-wrap sm:flex-col items-center sm:items-end justify-between gap-2 min-w-0">
            {confirmed && (
              <StatusChip tone="mint" icon={<IconCheckCircle className="w-3.5 h-3.5" />}>
                HV đã xác nhận
              </StatusChip>
            )}
            {isTrial ? (
              <StatusChip tone="wood">Buổi học thử</StatusChip>
            ) : sessionNumber !== undefined ? (
              <StatusChip tone="navy">Hôm nay là buổi {sessionNumber}</StatusChip>
            ) : null}
            {overdue && (
              <StatusChip tone="wood" icon={<IconAlert className="w-3.5 h-3.5" />}>
                Đã học xong — điểm danh trong hôm nay
              </StatusChip>
            )}
            <span className="ml-auto sm:ml-0 flex items-center gap-2">
              <JoinClassLink url={cls.meeting_url} />
              <button
                type="button"
                onClick={() => setOpen(true)}
                className={`${btn.primary} ${overdue ? "" : "bg-mint-500 hover:bg-mint-600"} px-3.5 py-2`}
              >
                Điểm danh
              </button>
            </span>
          </div>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Điểm danh buổi học"
        subtitle={`${cls.student_name} · ${formatTimeRange(cls.start_time, cls.duration_minutes)} · ${cls.subject}`}
      >
        <AttendanceForm
          classId={cls.id}
          sessionDate={sessionDate}
          sessionNumber={sessionNumber}
          messengerUrl={cls.messenger_url}
          studentName={cls.student_name}
          course={progress?.courseCount}
          onSuccess={() => setOpen(false)}
        />
      </Modal>
    </li>
  );
}
