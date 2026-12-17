"use client";

import { useEffect, useState } from "react";
import { inAppBrowserName } from "@/lib/open-app";

/**
 * Link web gửi qua Zalo / Facebook mở trong trình duyệt riêng của app đó: dễ mất
 * đăng nhập và không "Thêm vào màn hình chính" được. Phát hiện trường hợp này
 * và chỉ cách mở bằng Chrome (Android) / Safari (iPhone).
 */
export function InAppBrowserBanner() {
  const [app, setApp] = useState<string | null>(null);
  const [os, setOs] = useState<"android" | "ios" | "other">("other");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    const name = inAppBrowserName(ua);
    let hidden = false;
    try {
      hidden = sessionStorage.getItem("hide_inapp_banner") === "1";
    } catch {}
    if (!name || hidden) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chỉ biết được trình duyệt sau khi chạy ở máy người dùng
    setApp(name);
    setOs(/Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "ios" : "other");
  }, []);

  if (!app) return null;
  const url = typeof window !== "undefined" ? window.location.href : "";
  const chrome = (() => {
    try {
      const u = new URL(url);
      return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    } catch {
      return url;
    }
  })();

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] p-3 print:hidden">
      <div className="mx-auto max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-3.5 shadow-lg text-sm text-ink-800">
        <p className="font-bold text-ink-900">Bạn đang mở trang trong {app}</p>
        <p className="mt-1">
          Để đăng nhập ổn định và <b>cài app lên màn hình điện thoại</b>, hãy mở bằng{" "}
          {os === "ios" ? "Safari" : "Chrome"}:
        </p>
        {os === "ios" ? (
          <p className="mt-1.5 rounded-lg bg-white px-2.5 py-1.5">
            Bấm dấu <b>•••</b> (góc trên/dưới bên phải) → chọn <b>Mở bằng trình duyệt / Mở trong Safari</b>.
          </p>
        ) : null}
        <div className="mt-2.5 flex flex-wrap gap-2">
          {os === "android" && (
            <a href={chrome} className="rounded-xl bg-navy-800 px-3.5 py-2 font-semibold text-white">
              Mở bằng Chrome
            </a>
          )}
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                window.prompt("Sao chép link rồi dán vào Chrome / Safari:", url);
              }
            }}
            className="rounded-xl border border-navy-200 bg-white px-3.5 py-2 font-semibold text-ink-700"
          >
            {copied ? "✓ Đã sao chép link" : "Sao chép link"}
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                sessionStorage.setItem("hide_inapp_banner", "1");
              } catch {}
              setApp(null);
            }}
            className="ml-auto px-2 py-2 text-ink-500"
          >
            Để sau
          </button>
        </div>
      </div>
    </div>
  );
}
