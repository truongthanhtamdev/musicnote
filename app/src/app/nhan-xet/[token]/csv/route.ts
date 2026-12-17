import { getReport } from "@/lib/report";
import { reportCsv } from "@/lib/report-export";

/** CSV lịch sử học — Google Sheets đọc bằng =IMPORTDATA("…/nhan-xet/<mã>/csv"). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = getReport(token);
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(reportCsv(r), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
