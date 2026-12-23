import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getTuitionStatusForClasses } from "@/lib/queries";
import { classStage, formatClassSchedule, MANAGE_ROLES } from "@/lib/types";
import { todayISO } from "@/lib/format";
import { filterPackageRows, listPackageRows, type PackageSP } from "../filters";

/** Wraps a value so Excel keeps it as one field even with commas/quotes/newlines inside. */
function cell(value: string | number | null | undefined): string {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) {
    return new Response("Forbidden", { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const sp: PackageSP = {
    q: searchParams.get("q") || undefined,
    subject: searchParams.get("subject") || undefined,
    teacherId: searchParams.get("teacherId") || undefined,
    pkg: searchParams.get("pkg") || undefined,
    remaining: searchParams.get("remaining") || undefined,
    over: searchParams.get("over") || undefined,
    done: searchParams.get("done") || undefined,
    stage: searchParams.get("stage") || undefined,
    from: searchParams.get("from") || undefined,
    to: searchParams.get("to") || undefined,
  };
  const rows = filterPackageRows(listPackageRows(), sp);
  const tuition = getTuitionStatusForClasses(rows.map((r) => r.cls));

  const header = [
    "STT",
    "Hoc vien",
    "Khach hang",
    "SDT",
    "Facebook",
    "Link nhom",
    "Bo mon",
    "Giao vien",
    "Lich hoc",
    "Khoa",
    "Goi hoc (tiet)",
    "Da hoc",
    "Con lai",
    "Hoc vuot",
    "Da thu (VND)",
    "Con thieu (VND)",
    "Trang thai",
    "DONE",
  ];

  const lines = [header.join(",")];
  for (const [i, { cls, progress, looseUsed, slots }] of rows.entries()) {
    const owed = tuition.get(cls.id);
    lines.push(
      [
        i + 1,
        cell(cls.student_name),
        cell(cls.guardian_name),
        cell(cls.student_phone),
        cell(cls.facebook_url),
        // Link nhóm lớp (Messenger / Zalo) — buổi nào trong gói có thì lấy.
        cell(slots.find((c) => c.messenger_url)?.messenger_url ?? cls.messenger_url),
        cell(cls.subject),
        cell([...new Set(slots.map((c) => c.teacher_name).filter(Boolean))].join(", ") || "Chưa xếp GV"),
        cell(slots.map((c) => formatClassSchedule(c)).join(" · ")),
        progress ? progress.courseCount || 1 : "",
        progress ? progress.total : cell("Chưa có gói"),
        progress ? progress.used : (looseUsed ?? ""),
        progress ? progress.remaining : "",
        progress ? Math.max(0, progress.used - progress.total) : "",
        owed?.paid ?? 0,
        owed?.outstanding ?? 0,
        cell(classStage(cls.stage).label),
        cls.stage === "done" ? "x" : "",
      ].join(",")
    );
  }

  const csv = "﻿" + lines.join("\n") + "\n";

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hoc_vien_goi_hoc_${todayISO()}.csv"`,
    },
  });
}
