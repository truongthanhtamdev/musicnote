import type { MetadataRoute } from "next";

/**
 * Tệp mô tả app (PWA): điện thoại dựa vào đây để "cài" web thành app có icon,
 * mở toàn màn hình — và là nền để đóng gói lên CH Play (Trusted Web Activity).
 * Mở app là vào trang đăng nhập; đã đăng nhập thì tự chuyển về trang của mình.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    // Tên app trên CH Play và dưới icon trên điện thoại.
    name: "Trung Tâm OT",
    short_name: "Trung Tâm OT",
    description: "Trung Tâm OT — lịch học, điểm danh, học phí và tiến độ học Piano, Guitar, Đệm hát.",
    lang: "vi",
    start_url: "/login?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#000000",
    theme_color: "#142d4b",
    categories: ["education", "music"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
