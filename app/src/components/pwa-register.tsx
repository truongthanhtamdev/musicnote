"use client";

import { useEffect } from "react";

/** Đăng ký phần chạy ngầm của app (chỉ bản chạy thật, không chạy lúc phát triển). */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* không đăng ký được thì web vẫn chạy bình thường */
    });
  }, []);
  return null;
}
