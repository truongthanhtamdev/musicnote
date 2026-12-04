import { requireRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { ADMIN_AREA_ROLES, MANAGE_ROLES } from "@/lib/types";
import { localFromSqlUtc } from "@/lib/format";
import { clipWeekProgress, getKpiConfig } from "@/lib/thi-dua";
import { HOME_CLIP_LIMIT, getCenterChannels, listClips } from "@/lib/clips";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { IconVideo } from "@/components/icons";
import AddClipForm from "./add-clip-form";
import ChannelsForm from "./channels-form";
import ClipItem from "./clip-item";

export default async function ClipAdminPage() {
  const session = await requireRole(ADMIN_AREA_ROLES);
  const canManage = MANAGE_ROLES.includes(session.role);
  const clips = listClips();
  const shown = clips.filter((c) => c.is_public).length;
  const names = new Map(
    (db.prepare("SELECT id, name FROM users").all() as { id: number; name: string }[]).map((u) => [u.id, u.name])
  );
  const byLine = (c: (typeof clips)[number]) => {
    const local = localFromSqlUtc(c.created_at);
    const date = `${local.slice(8, 10)}/${local.slice(5, 7)}`;
    const who = c.created_by ? names.get(c.created_by) : null;
    return who ? `${who} · ${date}` : date;
  };
  const week = !canManage ? clipWeekProgress(session.userId) : null;
  const target = getKpiConfig().clipsPerWeek;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Clip học viên"
        subtitle="Đăng clip lên YouTube / TikTok / Facebook như bình thường, rồi dán link vào đây — clip hiện ngay ở trang chủ, ngay trên nút đăng ký học thử."
      />

      {week && target > 0 && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm border ${
            week.count >= target ? "bg-mint-50 border-mint-100 text-mint-700" : "bg-amber-50 border-amber-100 text-amber-700"
          }`}
        >
          🎬 Nhiệm vụ tuần này ({week.label}): <b>{week.count}/{target} clip</b>
          {week.count >= target ? " — đã xong, giỏi lắm!" : ` — còn ${target - week.count} clip nữa.`} Mỗi clip +10 XP ở
          Bảng thi đua.
        </div>
      )}

      <Card padded={false}>
        <CardHeader title="Thêm clip" icon={<IconVideo className="w-5 h-5" />} />
        <div className="p-4 sm:p-5">
          <AddClipForm canPublish={canManage} />
        </div>
      </Card>

      <Card padded={false}>
        <CardHeader title="Clip đã thêm" count={clips.length} />
        {clips.length === 0 ? (
          <EmptyState
            icon={<IconVideo className="w-7 h-7" />}
            title="Chưa có clip nào"
            description="Dán link clip đầu tiên ở trên — trang chủ chỉ hiện mục clip khi đã có ít nhất một clip được bật hiện."
          />
        ) : (
          <div className="p-4 sm:p-5">
            <p className="text-sm text-ink-500 mb-4">
              Trang chủ hiện <b>{HOME_CLIP_LIMIT} clip mới nhất</b> đang bật &quot;Hiện trên trang chủ&quot; (đang bật: {shown}).
            </p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 [&>*]:min-w-0 gap-4 items-start">
              {clips.map((c) => (
                <ClipItem
                  key={c.id}
                  clip={c}
                  canPublish={canManage}
                  canEdit={canManage || c.created_by === session.userId}
                  byLine={byLine(c)}
                />
              ))}
            </ul>
          </div>
        )}
      </Card>

      {MANAGE_ROLES.includes(session.role) && (
        <Card padded={false}>
          <CardHeader title="Kênh của trung tâm" />
          <div className="p-4 sm:p-5">
            <ChannelsForm channels={getCenterChannels()} />
          </div>
        </Card>
      )}
    </div>
  );
}
