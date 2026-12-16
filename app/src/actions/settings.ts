"use server";

import { revalidatePath } from "next/cache";
import { assertRole } from "@/lib/guard";
import { MANAGE_ROLES } from "@/lib/types";
import { formatVND, normalizeFacebookUrl } from "@/lib/format";
import { CONTACT_KEYS, LATE_CHECKIN_QUOTA_KEY, setSetting } from "@/lib/queries";
import { AI_KNOWLEDGE_KEY } from "@/lib/ai-chat";
import { setBonusRates } from "@/lib/bonus";
import { setLeadSources } from "@/lib/leads";
import { setKpiConfig, type KpiTier } from "@/lib/thi-dua";
import { logAudit } from "@/lib/audit";
import type { FormState } from "./teachers";

/** Chỉ giữ chữ số để làm link zalo.me — khách hay gõ "0965 817 021" hoặc "+84...". */
function cleanZalo(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, 15);
}

/**
 * Facebook + Zalo của trung tâm, hiện thành nút liên hệ ở trang chủ và trang
 * học viên. Để trong cài đặt thay vì viết cứng trong code để đổi được ngay
 * trên web, và để nút chỉ hiện khi đã khai đúng.
 */
export async function saveContactSettingsAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await assertRole(MANAGE_ROLES);

  const facebookRaw = String(formData.get("contact_facebook") || "").trim().slice(0, 300);
  const zaloRaw = String(formData.get("contact_zalo") || "").trim().slice(0, 30);

  const facebook = facebookRaw ? normalizeFacebookUrl(facebookRaw) : null;
  const zalo = cleanZalo(zaloRaw);
  if (zaloRaw && zalo.length < 8) {
    return { error: "Số Zalo chưa hợp lệ" };
  }

  setSetting(CONTACT_KEYS.facebook, facebook || "");
  setSetting(CONTACT_KEYS.zalo, zalo);

  revalidatePath("/");
  revalidatePath("/student");
  revalidatePath("/admin/settings");
  return { success: true };
}

/**
 * Số lần điểm danh bù được tha trong mỗi kỳ tính lương. Vượt hạn mức thì buổi
 * đó không tính công — đây là con số tiền bạc nên để chủ trung tâm tự đặt.
 */
export async function saveLateCheckinQuotaAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  await assertRole(MANAGE_ROLES);

  const raw = String(formData.get("late_checkin_free_quota") || "").trim();
  const quota = Number(raw);
  if (!Number.isInteger(quota) || quota < 0 || quota > 99) {
    return { error: "Nhập số lần từ 0 đến 99" };
  }

  setSetting(LATE_CHECKIN_QUOTA_KEY, String(quota));

  revalidatePath("/admin/settings");
  revalidatePath("/admin/payroll");
  revalidatePath("/teacher");
  revalidatePath("/teacher/attendance");
  return { success: true };
}

/**
 * Mức thưởng giáo vụ. Sửa mức chỉ ảnh hưởng khoản ghi nhận từ lúc này về sau
 * — những khoản đã ghi giữ nguyên số tiền cũ, vì chúng đã vào sổ của kỳ trước.
 */
export async function saveBonusRatesAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const trial = Number(formData.get("bonus_trial_amount") || 0);
  const conversion = Number(formData.get("bonus_conversion_amount") || 0);
  if (!Number.isFinite(trial) || !Number.isFinite(conversion) || trial < 0 || conversion < 0) {
    return { error: "Mức thưởng phải là số không âm" };
  }

  setBonusRates(trial, conversion);
  logAudit(
    session,
    "luong",
    `Đổi mức thưởng giáo vụ: học thử ${formatVND(trial)}, chốt lớp ${formatVND(conversion)}`
  );
  revalidatePath("/admin/settings");
  revalidatePath("/admin/thuong");
  return { success: true };
}

/**
 * Danh sách nguồn khách, mỗi dòng một nguồn.
 *
 * Để chủ trung tâm tự khai vì mỗi nơi chạy quảng cáo một kiểu, và fanpage thì
 * mở thêm đóng bớt liên tục — viết cứng trong mã là vài tuần lại phải sửa.
 */
export async function saveLeadSourcesAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);
  const raw = String(formData.get("lead_sources") || "");
  const list = raw
    .split("\n")
    .map((s) => s.trim().slice(0, 60))
    .filter(Boolean);
  if (list.length === 0) return { error: "Cần ít nhất một nguồn" };

  setLeadSources(list);
  logAudit(session, "he_thong", `Cập nhật danh sách nguồn khách (${list.length} nguồn)`);
  revalidatePath("/admin/settings");
  revalidatePath("/admin/tiem-nang");
  return { success: true };
}

/** Thông tin thêm cho AI tư vấn (khuyến mãi, lịch nghỉ lễ, câu hỏi hay gặp…) — chủ trung tâm tự sửa. */
export async function saveAiKnowledgeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);
  const text = String(formData.get("ai_knowledge") || "").trim().slice(0, 6000);
  setSetting(AI_KNOWLEDGE_KEY, text);
  logAudit(session, "he_thong", "Sửa thông tin cho AI tư vấn");
  revalidatePath("/admin/settings");
  return { success: true };
}

/**
 * Mục tiêu doanh số khách mới của cả team và các mốc thưởng % (trang Bảng thi
 * đua). Nhập theo triệu đồng cho đỡ gõ nhầm số 0.
 */
export async function saveKpiConfigAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const session = await assertRole(MANAGE_ROLES);

  const million = (name: string) => Number(String(formData.get(name) ?? "").replace(",", "."));
  const target = million("target");
  if (!Number.isFinite(target) || target <= 0) return { error: "Nhập mục tiêu doanh số (triệu đồng)" };

  // Hai mảng tính riêng: Âm nhạc (ô không tiền tố) và Tiếng Việt (tiền tố "vi_").
  const readTiers = (prefix: string, name: string): KpiTier[] | string => {
    const out: KpiTier[] = [];
    for (const i of [1, 2, 3]) {
      const atRaw = String(formData.get(`${prefix}tier${i}_at`) ?? "").trim();
      const pctRaw = String(formData.get(`${prefix}tier${i}_pct`) ?? "").trim();
      if (!atRaw && !pctRaw) continue;
      const at = million(`${prefix}tier${i}_at`);
      const pct = Number(pctRaw.replace(",", "."));
      if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
        return `${name} — mốc ${i}: nhập đủ số triệu và % thưởng (0–100)`;
      }
      out.push({ at: Math.round(at * 1_000_000), pct });
    }
    return out.sort((a, b) => a.at - b.at);
  };
  const tiers = readTiers("", "Âm nhạc");
  if (typeof tiers === "string") return { error: tiers };
  const viTarget = million("vi_target");
  if (!Number.isFinite(viTarget) || viTarget <= 0) return { error: "Nhập mục tiêu doanh số Tiếng Việt (triệu đồng)" };
  const viTiers = readTiers("vi_", "Tiếng Việt");
  if (typeof viTiers === "string") return { error: viTiers };

  const fundPct = Number(String(formData.get("fund_pct") ?? "0").replace(",", ".") || 0);
  if (!Number.isFinite(fundPct) || fundPct < 0 || fundPct > 100) return { error: "% quỹ team phải từ 0 đến 100" };
  const fundStart = String(formData.get("fund_start") ?? "");
  if (!/^\d{4}-\d{2}$/.test(fundStart)) return { error: "Chọn tháng bắt đầu tích luỹ quỹ" };

  const clipsPerWeek = Number(String(formData.get("clips_per_week") ?? "0").trim() || 0);
  if (!Number.isInteger(clipsPerWeek) || clipsPerWeek < 0 || clipsPerWeek > 50) {
    return { error: "Số clip mỗi tuần phải là số nguyên từ 0 đến 50" };
  }

  const cfg = {
    target: Math.round(target * 1_000_000),
    tiers,
    vi: { target: Math.round(viTarget * 1_000_000), tiers: viTiers },
    fundPct,
    fundStart,
    clipsPerWeek,
  };
  setKpiConfig(cfg);
  logAudit(
    session,
    "luong",
    `Đổi KPI team: Âm nhạc mục tiêu ${formatVND(cfg.target)} (${
      tiers.map((t) => `vượt ${formatVND(t.at)} +${t.pct}%`).join(", ") || "không mốc"
    }); Tiếng Việt mục tiêu ${formatVND(cfg.vi.target)} (${
      viTiers.map((t) => `vượt ${formatVND(t.at)} +${t.pct}%`).join(", ") || "không mốc"
    }); quỹ team ${fundPct}% từ tháng ${fundStart}; ${clipsPerWeek} clip/tuần`
  );
  revalidatePath("/admin/thi-dua");
  return { success: true };
}
