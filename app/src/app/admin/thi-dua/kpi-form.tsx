"use client";

import { useActionState } from "react";
import { saveKpiConfigAction } from "@/actions/settings";
import type { FormState } from "@/actions/teachers";
import type { KpiConfig } from "@/lib/thi-dua";
import { btn, field, label } from "@/components/ui";

const initialState: FormState = {};
const toMillion = (n: number) =>
  String(Math.round((n / 1_000_000) * 100) / 100);

export default function KpiForm({ config }: { config: KpiConfig }) {
  const [state, formAction, pending] = useActionState(
    saveKpiConfigAction,
    initialState,
  );
  const rows = [0, 1, 2].map((i) => config.tiers[i]);

  return (
    <form action={formAction} className="space-y-4 max-w-2xl">
      <div>
        <label className={label} htmlFor="kpi-target">
          Mục tiêu doanh số khách mới cả team mỗi tháng (triệu đồng)
        </label>
        <div className="w-40">
          <input
            id="kpi-target"
            name="target"
            inputMode="decimal"
            defaultValue={toMillion(config.target)}
            className={`${field} tabular`}
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <span className={label}>
          Mốc thưởng cho cả team — vượt mốc nào cộng thêm % mốc đó (để trống mốc không dùng)
        </span>
        {rows.map((t, i) => (
          <div
            key={i}
            className="flex flex-wrap items-center gap-2 text-sm text-ink-700"
          >
            <span className="w-14 text-ink-500">Mốc {i + 1}</span>
            <span>Vượt</span>
            <span className="w-28">
              <input
                name={`tier${i + 1}_at`}
                inputMode="decimal"
                defaultValue={t ? toMillion(t.at) : ""}
                aria-label={`Mốc ${i + 1}: doanh số (triệu)`}
                className={`${field} tabular`}
              />
            </span>
            <span>triệu → thưởng thêm</span>
            <span className="w-20">
              <input
                name={`tier${i + 1}_pct`}
                inputMode="decimal"
                defaultValue={t ? String(t.pct) : ""}
                aria-label={`Mốc ${i + 1}: % thưởng`}
                className={`${field} tabular`}
              />
            </span>
            <span>% doanh số</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className={label} htmlFor="kpi-fund-pct">
            Quỹ team ăn uống, đi chơi (% doanh số khách mới)
          </label>
          <div className="w-28">
            <input
              id="kpi-fund-pct"
              name="fund_pct"
              inputMode="decimal"
              defaultValue={String(config.fundPct)}
              className={`${field} tabular`}
            />
          </div>
        </div>
        <div>
          <label className={label} htmlFor="kpi-fund-start">
            Tích luỹ từ tháng
          </label>
          <div className="w-44">
            <input
              id="kpi-fund-start"
              name="fund_start"
              type="month"
              defaultValue={config.fundStart}
              className={field}
            />
          </div>
        </div>
      </div>

      <div>
        <label className={label} htmlFor="kpi-clips">
          Nhiệm vụ tuần: số clip mỗi thực tập sinh phải nộp (0 = tắt)
        </label>
        <div className="w-28">
          <input
            id="kpi-clips"
            name="clips_per_week"
            inputMode="numeric"
            defaultValue={String(config.clipsPerWeek)}
            className={`${field} tabular`}
          />
        </div>
      </div>

      {state.error && <p className="text-sm text-coral-600">{state.error}</p>}
      {state.success && (
        <p className="text-sm text-mint-600">Đã lưu mục tiêu.</p>
      )}

      <button type="submit" disabled={pending} className={btn.primary}>
        {pending ? "Đang lưu..." : "Lưu mục tiêu"}
      </button>
    </form>
  );
}
