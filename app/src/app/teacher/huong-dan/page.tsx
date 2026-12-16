import { Card, PageHeader } from "@/components/ui";
import { GuideView } from "@/components/guide-view";
import { getGuide } from "@/lib/guide";
import { localFromSqlUtc } from "@/lib/format";

export const dynamic = "force-dynamic";

const when = (sql: string) => {
  const s = localFromSqlUtc(sql);
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
};

export default function TeacherGuidePage() {
  const g = getGuide();
  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader
        title="Hướng dẫn điểm danh & quy định"
        subtitle={
          <>
            Quy trình nhận lớp, cách điểm danh trên web và trong group học.
            {g.updatedAt && <span className="text-ink-400"> · Cập nhật {when(g.updatedAt)}</span>}
          </>
        }
      />
      <Card>
        <GuideView content={g.content} />
      </Card>
    </div>
  );
}
