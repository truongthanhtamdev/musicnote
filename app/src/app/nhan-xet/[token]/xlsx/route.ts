import { getReport } from "@/lib/report";
import { reportXlsx } from "@/lib/report-export";
import { foldVietnamese } from "@/lib/format";

/** Tải Excel lịch sử học của học viên (mọi tháng). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = getReport(token);
  if (!r) return new Response("Not found", { status: 404 });
  const name = foldVietnamese(r.studentName).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "hoc-vien";
  return new Response(new Uint8Array(await reportXlsx(r)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="lich-su-hoc_${name}.xlsx"`,
      "X-Robots-Tag": "noindex",
    },
  });
}
