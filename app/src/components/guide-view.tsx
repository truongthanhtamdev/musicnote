import type { ReactNode } from "react";

/**
 * Hiển thị nội dung Hướng dẫn & quy định (cú pháp ở lib/guide.ts GUIDE_SYNTAX).
 * Không dùng hook nên dùng được ở cả trang máy chủ lẫn khung xem trước khi sửa.
 * Mọi chữ đều render dạng text — không chèn HTML — nên dán gì vào cũng an toàn.
 */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <b key={i} className="font-semibold text-ink-900">
        {part.slice(2, -2)}
      </b>
    ) : (
      part
    )
  );
}

type Block =
  | { kind: "h1" | "h2" | "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "msg" | "note"; lines: string[] }
  | { kind: "flow"; steps: FlowStep[] };

type FlowStep = { who: string; what: string; note: string } | { loop: string };

/** Màu chip theo người làm: giáo vụ / TTS xanh, giáo viên nâu gỗ, còn lại xanh navy. */
function roleTone(who: string): string {
  const f = who.toLowerCase();
  if (/giáo vụ|tts|thực tập/.test(f)) return "bg-sky-50 text-sky-700 ring-sky-200";
  if (/^gv\b|giáo viên/.test(f)) return "bg-wood-50 text-wood-700 ring-wood-200";
  return "bg-navy-50 text-navy-700 ring-navy-200";
}

function parse(src: string): Block[] {
  const blocks: Block[] = [];
  const last = () => blocks[blocks.length - 1];
  for (const raw of src.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t) {
      blocks.push({ kind: "p", text: "" });
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^##\s+(.*)$/))) blocks.push({ kind: "h2", text: m[1] });
    else if ((m = t.match(/^#\s+(.*)$/))) blocks.push({ kind: "h1", text: m[1] });
    else if ((m = t.match(/^=>\s*(.*)$/)) || (m = t.match(/^<=\s*(.*)$/))) {
      const isLoop = t.startsWith("<=");
      const [who = "", what = "", ...rest] = m[1].split("|").map((x) => x.trim());
      const step: FlowStep = isLoop ? { loop: m[1].trim() } : what ? { who, what, note: rest.join(" | ") } : { who: "", what: who, note: "" };
      const b = last();
      if (b?.kind === "flow") b.steps.push(step);
      else blocks.push({ kind: "flow", steps: [step] });
    } else if ((m = t.match(/^>\s?(.*)$/))) {
      const b = last();
      if (b?.kind === "msg") b.lines.push(m[1]);
      else blocks.push({ kind: "msg", lines: [m[1]] });
    } else if ((m = t.match(/^!\s?(.*)$/))) {
      const b = last();
      if (b?.kind === "note") b.lines.push(m[1]);
      else blocks.push({ kind: "note", lines: [m[1]] });
    } else if ((m = t.match(/^[-•]\s+(.*)$/))) {
      const b = last();
      if (b?.kind === "ul") b.items.push(m[1]);
      else blocks.push({ kind: "ul", items: [m[1]] });
    } else if (/^\d+[.)]\s+/.test(t)) {
      const b = last();
      if (b?.kind === "ol") b.items.push(t);
      else blocks.push({ kind: "ol", items: [t] });
    } else blocks.push({ kind: "p", text: t });
  }
  return blocks.filter((b) => !(b.kind === "p" && !b.text));
}

export function GuideView({ content }: { content: string }) {
  const blocks = parse(content);
  return (
    <div className="space-y-2.5 text-[15px] leading-relaxed text-ink-700">
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "h1":
            return (
              <h2 key={i} className={`text-lg font-bold text-navy-800 tracking-tight ${i ? "pt-5 mt-2 border-t border-ivory-200" : ""}`}>
                {inline(b.text)}
              </h2>
            );
          case "h2":
            return (
              <h3 key={i} className="pt-2 font-bold text-ink-900">
                {inline(b.text)}
              </h3>
            );
          case "ul":
            return (
              <ul key={i} className="list-disc pl-5 space-y-1">
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <div key={i} className="space-y-1.5">
                {b.items.map((it, j) => {
                  const m = it.match(/^(\d+)[.)]\s+(.*)$/)!;
                  return (
                    <div key={j} className="flex gap-2.5">
                      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-wood-100 text-xs font-bold text-wood-700">
                        {m[1]}
                      </span>
                      <span>{inline(m[2])}</span>
                    </div>
                  );
                })}
              </div>
            );
          case "msg":
            return (
              <div key={i} className="ml-1 max-w-xl rounded-2xl rounded-tl-md border border-navy-100 bg-ivory-50 px-3.5 py-2.5 text-sm text-ink-800 shadow-sm">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Tin nhắn mẫu</p>
                {b.lines.map((l, j) => (
                  <p key={j} className="whitespace-pre-wrap">
                    {inline(l)}
                  </p>
                ))}
              </div>
            );
          case "flow": {
            let n = 0;
            return (
              <ol key={i} className="max-w-xl">
                {b.steps.map((st, j) => {
                  const lastStep = j === b.steps.length - 1;
                  if ("loop" in st)
                    return (
                      <li key={j} className="flex items-center gap-2 rounded-xl border-2 border-dashed border-mint-300 bg-mint-50 px-3.5 py-2 text-sm font-medium text-mint-700">
                        <span className="text-lg leading-none">↺</span>
                        {inline(st.loop)}
                      </li>
                    );
                  n++;
                  return (
                    <li key={j}>
                      <div className="flex gap-3 rounded-2xl border border-navy-100 bg-white px-3.5 py-3 shadow-sm">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-navy-800 text-xs font-bold text-white">
                          {n}
                        </span>
                        <div className="min-w-0">
                          {st.who && (
                            <span className={`mr-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${roleTone(st.who)}`}>
                              {st.who}
                            </span>
                          )}
                          <span className="font-semibold text-ink-900">{inline(st.what)}</span>
                          {st.note && <p className="mt-0.5 text-sm text-ink-500">{inline(st.note)}</p>}
                        </div>
                      </div>
                      {!lastStep && (
                        <div className="ml-[15px] flex h-6 w-7 justify-center" aria-hidden>
                          <span className="relative w-0.5 bg-navy-200">
                            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[10px] leading-none text-navy-400">▼</span>
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            );
          }
          case "note":
            return (
              <div key={i} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
                {b.lines.map((l, j) => (
                  <p key={j}>⚠️ {inline(l)}</p>
                ))}
              </div>
            );
          default:
            return <p key={i}>{inline(b.text)}</p>;
        }
      })}
    </div>
  );
}
