import Link from "next/link";
import { requireRole } from "@/lib/guard";
import { listTeachers } from "@/lib/queries";
import { vnDate, nameGivenFirst, sortByGivenName } from "@/lib/format";
import { filterPackageRows, listPackageRows, type PackageSP } from "./filters";
import { AutoSubmitSelect } from "./auto-submit-select";
import DoneCheckbox from "./done-checkbox";
import { GroupLinkChips } from "@/components/group-link-chips";
import ClassStatusBadge from "../classes/status-badge";
import { CLASS_STAGES, PACKAGE_OPTIONS, SUBJECT_SUGGESTIONS, childName, formatClassSchedule, MANAGE_ROLES, parentName } from "@/lib/types";
import { IconDownload, IconPackage, IconSearch, SubjectIcon } from "@/components/icons";
import {
  Avatar,
  Card,
  EmptyState,
  MetricCard,
  PageHeader,
  StatusChip,
  TableShell,
  Th,
  btn,
  field,
  packageTone,
} from "@/components/ui";

const PAGE_SIZE = 10;

type SP = PackageSP;

/** Đường dẫn giữ nguyên các bộ lọc khác, chỉ đổi một tham số (dùng cho filter chip). */
function urlWith(sp: SP, key: keyof SP, value: string | null): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v && k !== "page") params.set(k, String(v));
  }
  if (value === null) params.delete(key);
  else params.set(key, value);
  const qs = params.toString();
  return qs ? `/admin/packages?${qs}` : "/admin/packages";
}

function Chip({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`text-sm font-medium rounded-full border px-3.5 py-1.5 whitespace-nowrap transition ${
        active
          ? "border-wood-400 bg-wood-50 text-wood-700"
          : "border-navy-200 bg-white text-ink-600 hover:border-navy-300"
      }`}
    >
      {children}
    </Link>
  );
}

export default async function PackagesPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole(MANAGE_ROLES);
  const sp = await searchParams;
  const teachers = listTeachers(true);

  const everything = listPackageRows();
  // Lớp đã tick DONE thì thôi theo dõi — không tính vào các ô số liệu.
  const doneCount = everything.filter((r) => r.cls.stage === "done").length;
  const stageCounts = new Map<string, number>();
  for (const r of everything) stageCounts.set(r.cls.stage, (stageCounts.get(r.cls.stage) ?? 0) + 1);
  const all = everything.filter((r) => r.progress !== null && r.cls.stage !== "done");
  const noPackageCount = everything.filter((r) => r.progress === null && r.cls.stage !== "done").length;
  const filtered = filterPackageRows(everything, sp);

  const page = Math.max(1, Number(sp.page || 1));
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const hasFilter = Boolean(
    sp.q || sp.subject || sp.teacherId || sp.pkg || sp.remaining || sp.over || sp.done || sp.stage || sp.from || sp.to
  );
  const overCount = all.filter((r) => r.progress!.used > r.progress!.total).length;
  const exportQuery = new URLSearchParams(
    Object.entries(sp).filter(([k, v]) => v && k !== "page") as [string, string][]
  ).toString();
  const endingSoon = all.filter((r) => r.progress!.remaining <= 5).length;
  const critical = all.filter((r) => r.progress!.remaining <= 3).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Học viên & gói học"
        subtitle="Theo dõi tiến độ 20/50/100 tiết của từng học viên và nhắc gia hạn đúng lúc."
        action={
          <a
            href={`/admin/packages/export${exportQuery ? `?${exportQuery}` : ""}`}
            className={btn.secondary}
          >
            <IconDownload className="w-4 h-4" />
            Xuất CSV ({filtered.length} lớp)
          </a>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          label="Gói đang theo dõi"
          value={all.length}
          unit="lớp"
          icon={<IconPackage className="w-5 h-5" />}
        />
        <MetricCard
          label="Sắp hết khóa"
          value={endingSoon}
          unit="lớp"
          hint="Còn 5 tiết trở xuống"
          tone="amber"
          icon={<IconPackage className="w-5 h-5" />}
        />
        <MetricCard
          label="Cần gia hạn gấp"
          value={critical}
          unit="lớp"
          hint="Còn 3 tiết trở xuống"
          tone="coral"
          icon={<IconPackage className="w-5 h-5" />}
        />
        <MetricCard
          label="Tổng tiết đã dạy"
          value={all.reduce((s, r) => s + r.progress!.used, 0)}
          unit="tiết"
          tone="mint"
          icon={<IconPackage className="w-5 h-5" />}
        />
      </div>

      <Card padded={false}>
        {/* Bộ lọc */}
        <div className="p-4 border-b border-navy-100 space-y-3">
          <form className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <IconSearch className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                name="q"
                defaultValue={sp.q || ""}
                placeholder="Tìm kiếm học viên..."
                className={`${field} pl-9`}
                aria-label="Tìm kiếm học viên"
              />
            </div>
            <AutoSubmitSelect
              name="subject"
              defaultValue={sp.subject || ""}
              className={`${field} w-auto`}
              aria-label="Lọc theo bộ môn"
            >
              <option value="">Tất cả bộ môn</option>
              {SUBJECT_SUGGESTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </AutoSubmitSelect>
            <AutoSubmitSelect
              name="teacherId"
              defaultValue={sp.teacherId || ""}
              className={`${field} w-auto`}
              aria-label="Lọc theo giáo viên"
            >
              <option value="">Tất cả giáo viên</option>
              {sortByGivenName(teachers).map((t) => (
                <option key={t.id} value={t.id}>
                  {nameGivenFirst(t.name)}
                </option>
              ))}
            </AutoSubmitSelect>
            <AutoSubmitSelect
              name="stage"
              defaultValue={sp.stage || ""}
              className={`${field} w-auto`}
              aria-label="Lọc theo trạng thái học"
            >
              <option value="">Tất cả trạng thái</option>
              {CLASS_STAGES.filter((st) => st.value !== "done").map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label} ({stageCounts.get(st.value) ?? 0})
                </option>
              ))}
            </AutoSubmitSelect>
            <div className="flex w-full flex-wrap items-center gap-2 text-sm text-ink-600">
              <span>Bắt đầu khóa từ</span>
              <div className="w-44">
                <input id="pk-from" type="date" name="from" defaultValue={sp.from || ""} aria-label="Bắt đầu khóa từ ngày" className={field} />
              </div>
              <span>đến</span>
              <div className="w-44">
                <input id="pk-to" type="date" name="to" defaultValue={sp.to || ""} aria-label="Bắt đầu khóa đến ngày" className={field} />
              </div>
            </div>
            <button type="submit" className={btn.primary}>
              Tìm
            </button>
          </form>

          <div className="flex flex-wrap gap-2 items-center">
            {PACKAGE_OPTIONS.map((n) => (
              <Chip
                key={n}
                href={urlWith(sp, "pkg", sp.pkg === String(n) ? null : String(n))}
                active={sp.pkg === String(n)}
              >
                Gói {n}
              </Chip>
            ))}
            <span className="w-px h-5 bg-navy-100" aria-hidden="true" />
            {["5", "3", "1"].map((n) => (
              <Chip
                key={n}
                href={urlWith(sp, "remaining", sp.remaining === n ? null : n)}
                active={sp.remaining === n}
              >
                Còn ≤ {n} tiết
              </Chip>
            ))}
            <span className="w-px h-5 bg-navy-100" aria-hidden="true" />
            <Chip href={urlWith(sp, "over", sp.over ? null : "1")} active={!!sp.over}>
              <span className={overCount ? "text-coral-600" : ""}>Học vượt ({overCount})</span>
            </Chip>
            <Chip
              href={urlWith(sp, "pkg", sp.pkg === "none" ? null : "none")}
              active={sp.pkg === "none"}
            >
              Chưa có gói ({noPackageCount})
            </Chip>
            <Chip href={urlWith(sp, "done", sp.done ? null : "1")} active={!!sp.done}>
              ✓ Đã DONE ({doneCount})
            </Chip>
            {hasFilter && (
              <Link href="/admin/packages" className={`${btn.ghost} text-coral-600`}>
                Xoá lọc
              </Link>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={<IconPackage className="w-6 h-6" />}
            title="Không có gói học nào khớp bộ lọc"
            description="Thử bỏ bớt điều kiện lọc hoặc kiểm tra lại từ khoá tìm kiếm."
            action={
              hasFilter ? (
                <Link href="/admin/packages" className={btn.secondary}>
                  Xoá bộ lọc
                </Link>
              ) : undefined
            }
          />
        ) : (
          <TableShell stackOnMobile>
            <thead>
              <tr>
                <Th>Phụ huynh / Học viên</Th>
                <Th>Bộ môn</Th>
                <Th>Giáo viên</Th>
                <Th className="text-center">Khóa</Th>
                <Th className="text-right">Gói</Th>
                <Th className="text-right">
                  Số tiết
                  <br />
                  đã học
                </Th>
                <Th className="text-right">
                  Số tiết
                  <br />
                  còn lại
                </Th>
                <Th className="text-right">
                  Số tiết
                  <br />
                  học vượt
                </Th>
                <Th>Trạng thái</Th>
                <Th className="text-center">DONE</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {rows.map(({ cls, progress, looseUsed, slots }) => {
                const tone = progress ? packageTone(progress.remaining) : "navy";
                // Học quá số tiết của gói (chưa gia hạn) — cần thu thêm học phí.
                const over = progress ? Math.max(0, progress.used - progress.total) : 0;
                return (
                  <tr
                    key={cls.id}
                    className={
                      tone === "coral"
                        ? "bg-coral-50/40"
                        : progress
                          ? "hover:bg-ivory-50"
                          : "bg-amber-50/40"
                    }
                  >
                    <td className="px-3 py-3">
                      <Link
                        href={`/admin/classes/${cls.id}`}
                        title="Mở hồ sơ học viên để điền gói học & học phí"
                        className="flex items-center gap-2.5 group max-w-[240px]"
                      >
                        <Avatar name={parentName(cls)} className="w-8 h-8 text-[11px] shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-ink-900 group-hover:text-wood-700 truncate">
                            {parentName(cls)}
                          </p>
                          <p className="text-xs text-ink-400 tabular">
                            {(() => {
                              const kids = [...new Set(slots.map((c) => childName(c)).filter(Boolean))];
                              return kids.length ? `HV: ${kids.join(", ")} · ` : "";
                            })()}
                            {slots.map((c) => formatClassSchedule(c)).join(" · ")}
                          </p>
                        </div>
                      </Link>
                      <div className="mt-1.5 ml-[42px] flex gap-1.5">
                        <GroupLinkChips groupUrl={cls.messenger_url} facebookUrl={cls.facebook_url} />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-ink-700">
                      <span className="flex items-center gap-1.5">
                        <SubjectIcon subject={cls.subject} className="w-4 h-4 text-wood-500" />
                        {cls.subject}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-ink-700 whitespace-nowrap">
                      {[...new Set(slots.map((c) => c.teacher_name).filter(Boolean))].join(", ") || (
                        <span className="text-amber-700">Chưa xếp GV</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {progress ? (
                        <span className="rounded-md bg-navy-700 px-1.5 py-0.5 text-xs font-bold text-white whitespace-nowrap">
                          Khóa {progress.courseCount || 1}
                        </span>
                      ) : null}
                      {progress ? (
                        <span className="block mt-1 text-[11px] text-ink-500 tabular whitespace-nowrap" title="Ngày bắt đầu khóa">
                          từ {vnDate(progress.startedAt)}
                        </span>
                      ) : (
                        <span className="text-ink-400">–</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right text-ink-700 tabular whitespace-nowrap">
                      {progress ? `${progress.total} tiết` : <span className="text-ink-400">–</span>}
                    </td>
                    <td className="px-3 py-3 text-right tabular text-ink-900 font-medium">
                      {progress ? (
                        progress.used
                      ) : looseUsed ? (
                        <span title="Chưa đăng ký gói — số buổi chính thức đã điểm danh">{looseUsed}</span>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td
                      className={`px-3 py-3 text-right tabular font-semibold ${
                        tone === "coral"
                          ? "text-coral-600"
                          : tone === "amber"
                            ? "text-amber-700"
                            : "text-ink-900"
                      }`}
                    >
                      {progress ? progress.remaining : "–"}
                    </td>
                    <td
                      className={`px-3 py-3 text-right tabular font-bold ${over > 0 ? "text-coral-600" : "text-ink-300"}`}
                      title={over > 0 ? `Đã học vượt ${over} tiết so với gói — cần thu thêm học phí / gia hạn` : undefined}
                    >
                      {progress ? over : "–"}
                    </td>
                    <td className="px-3 py-3">
                      {/* Trạng thái theo bảng màu trung tâm (Đang học, chưa đóng HP…). */}
                      <ClassStatusBadge stage={cls.stage} wrap />
                      {!progress && (
                        <span className="block mt-1">
                          <StatusChip tone="amber">Chưa có gói</StatusChip>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <DoneCheckbox
                        classId={cls.id}
                        done={cls.stage === "done"}
                        remaining={progress?.remaining ?? 0}
                        name={cls.student_name}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
        )}

        {/* Phân trang */}
        {filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-navy-100 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-500">
            <span className="tabular">
              Hiển thị {(page - 1) * PAGE_SIZE + 1} – {Math.min(page * PAGE_SIZE, filtered.length)}{" "}
              của {filtered.length} lớp
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <Link
                    key={p}
                    href={`${urlWith(sp, "page", String(p))}`}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center font-medium tabular ${
                      p === page
                        ? "bg-navy-800 text-white"
                        : "text-ink-600 hover:bg-ivory-100 border border-navy-100"
                    }`}
                  >
                    {p}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
