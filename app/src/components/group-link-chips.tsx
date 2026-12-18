"use client";

import { openZaloApp } from "@/lib/open-app";
import { normalizeFacebookUrl } from "@/lib/format";

/** Chỉ nhận link http(s) — link nhập tay có thể là chữ bất kỳ. */
function httpUrl(url: string | null | undefined): string | null {
  const v = url?.trim();
  return v && /^https?:\/\//i.test(v) ? v : null;
}

/** Nút mở nhóm / Facebook khách ở tab mới (điện thoại mở thẳng app); chưa có link thì hiện mờ để biết còn thiếu. */
export function OpenLinkChip({
  href,
  label,
  title,
  tone,
}: {
  href: string | null;
  label: string;
  title: string;
  tone: "sky" | "wood";
}) {
  const cls =
    tone === "sky"
      ? "bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100"
      : "bg-wood-50 text-wood-700 ring-wood-200 hover:bg-wood-100";
  if (!href)
    return (
      <span
        className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-ink-400 opacity-50 ring-1 ring-ivory-200"
        title={`${title} — chưa có link`}
      >
        {label}
      </span>
    );
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      onClick={(e) => openZaloApp(e, href)}
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}
    >
      {label}
    </a>
  );
}

/** Cặp nút "💬 Nhóm" (nhóm Zalo/Messenger của lớp) + "👤 Khách" (Facebook cá nhân của khách). */
export function GroupLinkChips({
  groupUrl,
  facebookUrl,
}: {
  groupUrl: string | null | undefined;
  facebookUrl: string | null | undefined;
}) {
  return (
    <>
      <OpenLinkChip href={httpUrl(groupUrl)} label="💬 Nhóm" title="Mở nhóm Zalo/Messenger của lớp" tone="sky" />
      <OpenLinkChip
        href={facebookUrl ? httpUrl(normalizeFacebookUrl(facebookUrl)) : null}
        label="👤 Khách"
        title="Mở Facebook cá nhân của khách"
        tone="wood"
      />
    </>
  );
}
