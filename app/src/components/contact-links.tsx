import { ZaloLink } from "./zalo-link";

/**
 * SĐT khách kèm ba nút liên hệ nhanh: Gọi, Zalo, WhatsApp. Khách ở nước ngoài
 * hay dùng WhatsApp / Zalo hơn gọi thường; khách chưa kết bạn hay không vào
 * nhóm lớp thì vẫn liên lạc được bằng số này.
 */
export function ContactLinks({ phone, className = "" }: { phone: string | null; className?: string }) {
  if (!phone) return null;
  const raw = phone.replace(/[^\d+]/g, "");
  // Số Việt Nam viết kiểu 09xx → đổi sang 849xx cho Zalo / WhatsApp quốc tế.
  const intl = raw.startsWith("+") ? raw.slice(1) : raw.startsWith("0") ? `84${raw.slice(1)}` : raw;
  const zalo = raw.startsWith("+84") ? `0${raw.slice(3)}` : raw.startsWith("+") ? raw.slice(1) : raw;
  const chip =
    "rounded-md border border-navy-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold hover:bg-ivory-100 whitespace-nowrap";
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <a href={`tel:${raw}`} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline tabular">
        📞 {phone}
      </a>
      <ZaloLink href={`https://zalo.me/${zalo}`} className={`${chip} text-[#0068ff]`}>
        Zalo
      </ZaloLink>
      <a href={`https://wa.me/${intl}`} target="_blank" rel="noopener noreferrer" className={`${chip} text-[#128c4a]`}>
        WhatsApp
      </a>
    </span>
  );
}
