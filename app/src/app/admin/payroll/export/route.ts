import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { MANAGE_ROLES } from "@/lib/types";
import { computePayroll } from "@/lib/queries";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !MANAGE_ROLES.includes(session.role)) {
    return new Response("Forbidden", { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const rows = computePayroll(from, to);

  const header =
    "STT,Giao vien,So buoi da day,Buoi thu,Diem danh bu,Buoi khong tinh cong,Tien bi tru,Don gia 60 phut,Buoi theo thoi luong,Tien cong buoi,Thuong/tip,Thanh tien\n";
  const body = rows
    .map((r, i) =>
      [
        i + 1,
        `"${r.teacher_name.replace(/"/g, '""')}"`,
        r.completed_sessions,
        r.trial_sessions,
        r.late_sessions,
        r.unpaid_late_sessions,
        r.late_deduction,
        r.pay_per_session || 0,
        `"${r.by_duration.map((d) => `${d.count}x${d.minutes}p@${d.unit}`).join(" ")}"`,
        r.session_pay,
        r.adjustment_total,
        r.total_pay,
      ].join(",")
    )
    .join("\n");

  const csv = "﻿" + header + body + "\n";

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="luong_${from}_${to}.csv"`,
    },
  });
}
