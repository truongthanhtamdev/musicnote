/**
 * Mở link Zalo bằng APP Zalo trên điện thoại thay vì trang web zalo.me.
 * Dùng được ở trình duyệt (gắn vào onClick của thẻ <a>).
 *  - Android: dùng intent để Android mở thẳng app Zalo; máy chưa cài Zalo thì
 *    tự quay về trang zalo.me.
 *  - iPhone: mở link zalo.me ngay trong tab hiện tại — iOS chỉ chuyển sang app
 *    Zalo khi link không mở trong cửa sổ mới.
 *  - Máy tính: giữ nguyên (trang zalo.me có nút "Mở Zalo PC").
 */
export function isZaloUrl(href: string | null | undefined): boolean {
  if (!href) return false;
  try {
    return /(^|\.)zalo\.me$/i.test(new URL(href).hostname);
  } catch {
    return false;
  }
}

export function openZaloApp(e: { preventDefault(): void }, href: string): void {
  if (typeof navigator === "undefined" || !isZaloUrl(href)) return;
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) {
    e.preventDefault();
    const u = new URL(href);
    window.location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.zing.zalo;S.browser_fallback_url=${encodeURIComponent(href)};end`;
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    e.preventDefault();
    window.location.href = href;
  }
}

/** Đang mở web bên trong app khác (Zalo, Facebook, Messenger, Instagram…)? */
export function inAppBrowserName(ua: string): string | null {
  if (/Zalo/i.test(ua)) return "Zalo";
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua)) return "Facebook";
  if (/Instagram/i.test(ua)) return "Instagram";
  if (/TikTok|musical_ly|Bytedance/i.test(ua)) return "TikTok";
  return null;
}

/** Mở link (không qua thẻ <a>): link Zalo trên điện thoại thì mở app Zalo, còn lại mở tab mới. */
export function openLink(href: string): void {
  let prevented = false;
  openZaloApp({ preventDefault: () => (prevented = true) }, href);
  if (!prevented) window.open(href, "_blank", "noopener");
}
