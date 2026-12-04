import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { canAccessPayment, readBillPhoto } from "@/lib/bills";

/** Ảnh bill của một khoản thu — Quản lý trở lên, hoặc thực tập sinh phụ trách khách đó. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response("Forbidden", { status: 403 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !canAccessPayment(session, id)) return new Response("Forbidden", { status: 403 });
  const row = db.prepare("SELECT bill_photo FROM payments WHERE id = ?").get(id) as
    | { bill_photo: string | null }
    | undefined;
  const buf = row?.bill_photo ? readBillPhoto(row.bill_photo) : null;
  if (!buf) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
