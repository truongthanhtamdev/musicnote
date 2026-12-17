"use client";

import type { ReactNode } from "react";
import { openZaloApp } from "@/lib/open-app";

/** Thẻ <a> tới zalo.me — trên điện thoại bấm là mở thẳng app Zalo. */
export function ZaloLink({ href, className, title, children }: { href: string; className?: string; title?: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={className} onClick={(e) => openZaloApp(e, href)}>
      {children}
    </a>
  );
}
