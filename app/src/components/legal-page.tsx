import Link from "next/link";
import type { ReactNode } from "react";

/** Khung chung cho trang Chính sách bảo mật / Xoá tài khoản (Google Play yêu cầu). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <Link href="/" className="text-sm font-semibold text-wood-700 hover:underline">
        ← Piano Guitar Đệm Hát
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink-900">{title}</h1>
      <p className="mt-1 text-sm text-ink-500">Cập nhật lần cuối: {updated}</p>
      <div className="mt-8 space-y-6 text-[15px] leading-7 text-ink-700 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink-900 [&_h2]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_a]:text-wood-700 [&_a]:underline">
        {children}
      </div>
    </main>
  );
}
