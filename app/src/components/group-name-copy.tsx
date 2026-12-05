"use client";

import { useEffect, useState } from "react";

type Title = "MS" | "MR";
const KEY = "pgdh-group-title";

/** MR/MS đã chọn cho từng nhóm, nhớ trên máy này để lần sau khỏi chọn lại. */
function readTitle(name: string): Title {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, Title>;
    return saved[name] === "MR" ? "MR" : "MS";
  } catch {
    return "MS";
  }
}
function saveTitle(name: string, title: Title) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}") as Record<string, Title>;
    saved[name] = title;
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* trình duyệt chặn lưu thì thôi */
  }
}

/**
 * Tên nhóm Facebook / Messenger của lớp theo cú pháp trung tâm
 * "MR/MS Tên phụ huynh - Môn - Tên giáo viên": chọn MR hay MS rồi bấm sao chép
 * để dán thẳng khi đổi tên nhóm. `name` là phần sau MR/MS (facebookGroupName).
 */
export function GroupNameCopy({ name, compact = false }: { name: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [title, setTitle] = useState<Title>("MS");
  // Đọc lựa chọn đã nhớ sau khi trang hiện ra (máy chủ không biết localStorage).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- đồng bộ một lần từ localStorage
    setTitle(readTitle(name));
  }, [name]);
  const full = `${title} ${name}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(full);
    } catch {
      // Trình duyệt chặn clipboard: chọn sẵn chữ để người dùng tự sao chép.
      window.prompt("Sao chép tên nhóm:", full);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <span className={`inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 ${compact ? "text-xs" : "text-sm"}`}>
      <span className="text-ink-500 shrink-0">Tên nhóm FB:</span>
      <span className="inline-flex shrink-0 rounded-md border border-navy-200 overflow-hidden" role="group" aria-label="Phụ huynh là MR hay MS">
        {(["MS", "MR"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTitle(t);
              saveTitle(name, t);
            }}
            aria-pressed={title === t}
            className={`px-1.5 py-0.5 font-semibold ${title === t ? "bg-wood-500 text-white" : "bg-white text-ink-500"}`}
          >
            {t}
          </button>
        ))}
      </span>
      <code className="min-w-0 break-words rounded-md bg-ivory-100 px-2 py-0.5 font-sans font-semibold text-ink-800">
        {full}
      </code>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 rounded-md border border-navy-200 px-2 py-0.5 font-semibold text-wood-700 hover:bg-ivory-100"
      >
        {copied ? "✓ Đã chép" : "Sao chép"}
      </button>
    </span>
  );
}
