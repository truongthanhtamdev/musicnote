import { requireRole } from "@/lib/guard";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { Card, PageHeader } from "@/components/ui";
import { GuideView } from "@/components/guide-view";
import { DEFAULT_GUIDE, GUIDE_SYNTAX, getGuide } from "@/lib/guide";
import { localFromSqlUtc } from "@/lib/format";
import GuideEditor from "./guide-editor";

export const dynamic = "force-dynamic";

export default async function AdminGuidePage() {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const canManage = MANAGE_ROLES.includes(session.role);
  const g = getGuide();
  const updated = g.updatedAt
    ? `${localFromSqlUtc(g.updatedAt).slice(0, 16).replace("T", " ")}${g.updatedBy ? ` · ${g.updatedBy}` : ""}`
    : null;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Hướng dẫn điểm danh & quy định giáo viên"
        subtitle={
          canManage ? (
            <>
              Giáo viên đọc ở mục <b>Hướng dẫn</b> trong trang giáo viên. Sửa bên trái, xem trước bên phải, bấm Lưu là giáo
              viên thấy ngay.
              {updated ? <span className="text-ink-400"> · Lưu lần cuối {updated}</span> : <span className="text-ink-400"> · Đang dùng bản gốc</span>}
            </>
          ) : (
            "Quy trình nhận lớp và quy định điểm danh mà giáo viên đang theo."
          )
        }
      />
      {canManage ? (
        <GuideEditor initial={g.content} defaultContent={DEFAULT_GUIDE} syntax={GUIDE_SYNTAX} />
      ) : (
        <Card className="max-w-3xl">
          <GuideView content={g.content} />
        </Card>
      )}
    </div>
  );
}
