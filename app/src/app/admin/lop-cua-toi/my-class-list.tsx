"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { foldVietnamese } from "@/lib/format";
import { facebookGroupName } from "@/lib/types";
import { GroupNameCopy } from "@/components/group-name-copy";
import { GroupLinkEditor } from "@/components/group-link-editor";
import type { CoordinatorClass, CoordinatorGroup } from "@/lib/queries";
import { IconSearch, IconUsers, SubjectIcon } from "@/components/icons";
import { Card, EmptyState, field } from "@/components/ui";
import CollectPayment from "./collect-payment";
import StageButtons from "./stage-buttons";
import PauseButtons from "./pause-buttons";
import { ContactLinks } from "@/components/contact-links";
import CarePanel from "./care-panel";
import { CARE_TODO_TEXT, type CareTodo } from "@/lib/care";

/**
 * Khách đang học mà đã đóng tiền là xong việc của người đặt hẹn — gom riêng
 * vào mục "Đã xong" cho khỏi lẫn vào việc cần làm.
 */
type Tab = CoordinatorGroup | "done" | "todo";

const TODO_ORDER: CareTodo[] = ["close", "collect", "renew", "checkin", "remind_trial"];
const urgency = (r: CoordinatorClass) =>
  r.todos.length ? Math.min(...r.todos.map((t) => TODO_ORDER.indexOf(t))) : 99;

const tabOf = (r: CoordinatorClass): Tab =>
  r.group === "studying" && r.paid ? "done" : r.group;

type Row = CoordinatorClass & {
  stageLabel: string;
  stageClass: string;
  trialLabel: string | null;
  nextLabel: string | null;
  lastLabel: string | null;
  pausedLabel: string | null;
  createdLabel: string;
};

const TABS: { value: Tab; label: string; hint: string }[] = [
  {
    value: "todo",
    label: "🔔 Việc cần làm",
    hint: "Khách cần bạn liên hệ hôm nay: chốt khóa, thu tiền, nhắc gia hạn (còn 3 buổi), hỏi thăm (5–10 buổi một lần), nhắc học thử.",
  },
  {
    value: "trial_upcoming",
    label: "Chờ học thử",
    hint: "Đã xếp lịch học thử, chưa tới buổi — nhắc khách vào học đúng giờ.",
  },
  {
    value: "trial_done",
    label: "Học thử xong",
    hint: "Đã học thử, chưa chốt — gọi / nhắn chăm khách đăng ký khóa và thu tiền.",
  },
  {
    value: "studying",
    label: "💰 Đang học · chưa đóng tiền",
    hint: "Khách đã vào học nhưng chưa đóng tiền — nhắn khách đóng học phí rồi bấm Thu tiền để ghi lại.",
  },
  {
    value: "done",
    label: "💚 Đang học · chăm sóc",
    hint: "Khách đã đóng tiền. Cứ 5–10 buổi hỏi thăm khách 1 lần, gói còn 3 buổi thì nhắc gia hạn rồi thu tiền khóa mới ngay trên thẻ.",
  },
  {
    value: "paused",
    label: "Tạm nghỉ",
    hint: "Khách tạm OFF: không nằm trong lịch dạy nhưng vẫn giữ lịch sử học, học phí, số buổi còn lại. Khách quay lại thì bấm “Cho học lại”.",
  },
  {
    value: "ended",
    label: "Xong / Không học",
    hint: "Khách đã học xong (DONE) hoặc không học tiếp — lịch sử vẫn giữ để xem lại.",
  },
];

export default function MyClassList({
  rows,
  canEdit = false,
  staffName,
}: {
  rows: Row[];
  canEdit?: boolean;
  staffName: string;
}) {
  const counts = useMemo(() => {
    const m: Record<Tab, number> = {
      todo: 0,
      trial_upcoming: 0,
      trial_done: 0,
      studying: 0,
      done: 0,
      paused: 0,
      ended: 0,
    };
    for (const r of rows) {
      m[tabOf(r)]++;
      if (r.todos.length) m.todo++;
    }
    return m;
  }, [rows]);
  // Mở sẵn mục cần làm nhất đang có khách.
  const [tab, setTab] = useState<Tab>(
    () =>
      (
        [
          "todo",
          "trial_done",
          "studying",
          "trial_upcoming",
          "done",
          "paused",
          "ended",
        ] as Tab[]
      ).find((g) => counts[g] > 0) ?? "trial_done",
  );
  const [q, setQ] = useState("");
  const needle = foldVietnamese(q.trim().toLowerCase());
  const shown = rows
    .filter((r) =>
      needle
        ? foldVietnamese(
            `${r.name} ${r.guardian ?? ""} ${r.phone ?? ""}`.toLowerCase(),
          ).includes(needle)
        : tab === "todo"
          ? r.todos.length > 0
          : tabOf(r) === tab,
    )
    // Có lịch sắp tới thì buổi gần nhất lên trước; còn lại khách mới đặt lên trước.
    .sort((a, b) =>
      tab === "todo" && !needle && urgency(a) !== urgency(b)
        ? urgency(a) - urgency(b)
        : a.nextDate && b.nextDate
        ? a.nextDate.localeCompare(b.nextDate)
        : a.nextDate
          ? -1
          : b.nextDate
            ? 1
            : b.createdAt.localeCompare(a.createdAt),
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => {
              setTab(t.value);
              setQ("");
            }}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold border transition ${
              tab === t.value && !needle
                ? "bg-wood-500 border-wood-500 text-white"
                : "bg-white border-navy-200 text-ink-700 hover:border-navy-300"
            }`}
          >
            {t.label}{" "}
            <span className="tabular opacity-80">{counts[t.value]}</span>
          </button>
        ))}
        <label className="relative ml-auto w-full sm:w-64">
          <IconSearch className="w-4 h-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm tên, SĐT..."
            className={`${field} pl-9 py-2`}
          />
        </label>
      </div>
      {!needle && (
        <p className="text-xs text-ink-500 -mt-1">
          {TABS.find((t) => t.value === tab)!.hint}
        </p>
      )}

      {shown.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<IconUsers className="w-6 h-6" />}
            title={
              needle
                ? "Không tìm thấy khách nào"
                : "Chưa có khách nào ở mục này"
            }
            description={needle ? "Thử gõ tên khác hoặc số điện thoại." : ""}
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((r) => (
            <li
              key={r.classId}
              className="bg-white rounded-2xl border border-navy-100 p-4 space-y-2 min-w-0"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {canEdit ? (
                    <Link
                      href={`/admin/classes/${r.classId}`}
                      className="block font-semibold text-ink-900 truncate hover:text-wood-700 hover:underline"
                    >
                      {r.name}
                    </Link>
                  ) : (
                    <p className="font-semibold text-ink-900 truncate">
                      {r.name}
                    </p>
                  )}
                  {r.guardian && r.guardian !== r.name && (
                    <p className="text-xs text-ink-500 truncate">
                      Phụ huynh: {r.guardian}
                    </p>
                  )}
                </div>
                <span
                  className={`shrink-0 inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-semibold ${r.stageClass}`}
                >
                  {r.stageLabel}
                </span>
              </div>

              {r.todos.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {r.todos.map((t) => (
                    <span
                      key={t}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${CARE_TODO_TEXT[t].className}`}
                    >
                      🔔 {CARE_TODO_TEXT[t].label}
                    </span>
                  ))}
                </div>
              )}

              <p className="text-sm text-ink-600 flex items-center gap-1.5 flex-wrap">
                <SubjectIcon
                  subject={r.subject}
                  className="w-4 h-4 text-wood-500"
                />
                {r.subject}
                {r.schedule && <span className="tabular">· {r.schedule}</span>}
                {r.teacherName ? (
                  <span className="text-ink-400">· GV {r.teacherName}</span>
                ) : (
                  <Link href="/admin/lien-he-giao-vien" className="font-semibold text-coral-600 hover:underline">
                    · Chưa xếp GV — sắp ngay →
                  </Link>
                )}
              </p>

              <GroupNameCopy
                compact
                name={facebookGroupName({
                  subject: r.subject,
                  guardian_name: r.guardian,
                  student_name: r.name,
                  teacher_name: r.teacherName,
                })}
              />
              <GroupLinkEditor classId={r.classId} url={r.groupUrl} />

              <ul className="text-xs text-ink-600 space-y-0.5 tabular">
                <li>Đặt hẹn: {r.createdLabel}</li>
                <li>
                  Quốc gia:{" "}
                  {r.country ? (
                    <b className="text-ink-800">{r.country}</b>
                  ) : (
                    <span className="text-amber-700">
                      chưa ghi — bấm Sửa lớp để ghi
                    </span>
                  )}
                </li>
                <li>
                  Kênh:{" "}
                  {r.channel ? (
                    <b className="text-ink-800">{r.channel}</b>
                  ) : (
                    <span className="text-amber-700">
                      chưa ghi — bấm Sửa lớp để ghi
                    </span>
                  )}
                </li>
                {r.group === "trial_upcoming" && (
                  <li>
                    {r.nextLabel ? (
                      <>
                        Học thử: <b className="text-ink-800">{r.nextLabel}</b>
                      </>
                    ) : (
                      "Chưa có lịch học thử"
                    )}
                  </li>
                )}
                {r.trialLabel && (
                  <li>
                    Đã học thử: <b className="text-ink-800">{r.trialLabel}</b>
                  </li>
                )}
                {r.regularSessions > 0 && (
                  <li>
                    Đã học {r.regularSessions} buổi chính thức
                    {r.lastLabel ? ` · gần nhất ${r.lastLabel}` : ""}
                  </li>
                )}
                {r.group === "studying" && r.nextLabel && (
                  <li>Buổi tới: {r.nextLabel}</li>
                )}
                {r.group === "paused" && r.pausedLabel && (
                  <li>Dự kiến học lại: {r.pausedLabel}</li>
                )}
              </ul>

              {r.group === "studying" && <CarePanel row={r} staffName={staffName} />}
              {(r.group === "studying" || r.group === "paused") && (
                <PauseButtons classId={r.classId} name={r.name} paused={r.group === "paused"} />
              )}
              {tabOf(r) === "done" ? (
                <CollectPayment
                  classId={r.classId}
                  name={r.name}
                  subject={r.subject}
                  packageTotal={r.packageTotal}
                  paidAmount={r.paidAmount}
                  payments={r.payments}
                  hasAccount={r.hasAccount}
                  loginPhone={r.loginPhone}
                  existingAccountName={r.existingAccountName}
                />
              ) : (
                <>
                  {(r.group === "trial_done" ||
                    r.group === "trial_upcoming") && (
                    <StageButtons classId={r.classId} name={r.name} />
                  )}
                  <CollectPayment
                    classId={r.classId}
                    name={r.name}
                    subject={r.subject}
                    packageTotal={r.packageTotal}
                    paidAmount={r.paidAmount}
                    payments={r.payments}
                    hasAccount={r.hasAccount}
                    loginPhone={r.loginPhone}
                    existingAccountName={r.existingAccountName}
                  />
                </>
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    r.paid
                      ? "bg-mint-50 text-mint-700"
                      : "bg-ivory-100 text-ink-500"
                  }`}
                >
                  {r.paid ? "✓ Đã đóng tiền" : "Chưa đóng tiền"}
                </span>
                {r.bonusTrial && (
                  <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-wood-50 text-wood-700">
                    ✓ Thưởng học thử
                  </span>
                )}
                {r.bonusConversion && (
                  <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-mint-50 text-mint-700">
                    ✓ Thưởng chốt lớp
                  </span>
                )}
                {canEdit && (
                  <Link
                    href={`/admin/classes/${r.classId}`}
                    className="rounded-lg border border-navy-200 px-2.5 py-1 text-xs font-semibold text-wood-700 hover:bg-ivory-100"
                  >
                    Sửa lớp
                  </Link>
                )}
                {r.phone ? (
                  <ContactLinks phone={r.phone} className="ml-auto" />
                ) : (
                  <span className="ml-auto text-xs font-semibold text-amber-700">
                    Chưa có SĐT — xin khách để gọi khi khách không vào nhóm / không vào lớp
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
