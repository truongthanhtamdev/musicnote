import { isClassEditor, requireRole } from "@/lib/guard";
import { listCoordinatorClasses } from "@/lib/queries";
import { ADMIN_AREA_ROLES, classStage, shortDayLabel } from "@/lib/types";
import { MetricCard, PageHeader } from "@/components/ui";
import { formatVND } from "@/lib/format";
import MyClassList from "./my-class-list";

/**
 * Lớp của nhân viên đặt hẹn: mọi khách họ đã đặt hẹn, kèm tình trạng (chờ học
 * thử, học thử xong chờ chốt, đang học, tạm nghỉ, không học), đã đóng tiền
 * chưa, đã có thưởng chưa. Mỗi người chỉ thấy khách của mình.
 */
export default async function MyClassesPage() {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const rows = listCoordinatorClasses(session.userId).map((r) => ({
    ...r,
    stageLabel: classStage(r.stage).label,
    stageClass: classStage(r.stage).className,
    trialLabel: r.trialDate ? shortDayLabel(r.trialDate) : null,
    nextLabel: r.nextDate ? shortDayLabel(r.nextDate) : null,
    lastLabel: r.lastDate ? shortDayLabel(r.lastDate) : null,
    pausedLabel: r.pausedUntil ? shortDayLabel(r.pausedUntil) : null,
    createdLabel: shortDayLabel(r.createdAt.slice(0, 10)),
  }));

  const total = rows.length;
  const tried = rows.filter((r) => r.trialDate || r.group === "studying").length;
  const converted = rows.filter((r) => r.group === "studying" || r.bonusConversion || r.paid).length;
  const rate = tried ? Math.round((converted / tried) * 100) : 0;
  const collected = rows.reduce((s, r) => s + r.paidAmount, 0);
  const todo = rows.filter((r) => r.todos.length > 0).length;
  const unpaid = rows.filter((r) => !r.paid && (r.group === "trial_done" || r.group === "studying")).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lớp của tôi"
        subtitle="Các khách bạn đã đặt hẹn và tình trạng hiện tại — học thử chưa, có chốt lớp không, đã đóng tiền chưa. Khách đóng học phí thì bấm “Thu tiền” trên thẻ khách để ghi lại. Khách đang học thì hỏi thăm 5–10 buổi một lần, còn 3 buổi thì nhắc gia hạn."
      />
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricCard label="Khách đã đặt hẹn" value={total} unit="khách" />
        <MetricCard label="Việc cần làm" value={todo} unit="khách" tone={todo ? "amber" : "navy"} hint="chốt, thu tiền, gia hạn, hỏi thăm" />
        <MetricCard label="Đã chốt lớp" value={converted} unit="khách" tone="mint" />
        <MetricCard label="Tỉ lệ chốt" value={`${rate}%`} hint={`trên ${tried} khách đã học thử`} />
        <MetricCard
          label="Tiền đã thu"
          value={collected >= 1_000_000 ? `${(collected / 1_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}tr` : formatVND(collected)}
          tone="mint"
          hint="tổng khách của bạn đã đóng"
        />
        <MetricCard label="Chưa đóng tiền" value={unpaid} unit="khách" tone={unpaid ? "amber" : "navy"} hint="đã học thử / đang học" />
      </div>
      <MyClassList rows={rows} canEdit={isClassEditor(session)} staffName={session.name} />
    </div>
  );
}
