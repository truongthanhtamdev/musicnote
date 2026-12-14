/**
 * Digital Asset Links: chứng minh với Android rằng app trên CH Play và web
 * pianoguitardemhat.com là của cùng một chủ — có tệp này thì app mở toàn màn
 * hình, không hiện thanh địa chỉ trình duyệt.
 *
 * Mã vân tay (SHA-256) lấy ở Play Console → app → Kiểm thử và phát hành →
 * Thiết lập → Tính toàn vẹn của ứng dụng → "Chứng chỉ khoá ký ứng dụng". Ghi
 * vào app/.env.local trên máy chủ:
 *   TWA_SHA256=AA:BB:CC:...      (nhiều mã thì cách nhau dấu phẩy)
 *   TWA_PACKAGE=com.pianoguitardemhat.app   (không ghi thì dùng tên này)
 */
export const dynamic = "force-dynamic";

export function GET() {
  const fingerprints = (process.env.TWA_SHA256 || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const body = fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: process.env.TWA_PACKAGE || "com.pianoguitardemhat.app",
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]
    : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=300" } });
}
