import { getSession } from "@/lib/auth";
import { requireRole } from "@/lib/guard";
import { MANAGE_ROLES } from "@/lib/types";
import TeachersImportForm from "./teachers-import-form";
import ClassesImportForm from "./classes-import-form";
import CenterSheetImportForm from "./center-sheet-form";

export default async function ImportPage() {
  // Trang lớp học: nhân viên đặt hẹn không vào, chỉ Quản lý trở lên.
  await requireRole(MANAGE_ROLES);
  const session = await getSession();
  const isAdmin = session?.role === "admin" || session?.role === "manager";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Nhập dữ liệu hàng loạt</h1>
        <p className="text-ink-500 text-sm mt-1">
          Dùng khi cần đưa nhiều giáo viên/lớp học có sẵn (VD từ Excel) vào hệ thống một lần,
          thay vì thêm tay từng dòng.
        </p>
      </div>

      {isAdmin && (
        <div className="bg-white rounded-2xl border-2 border-wood-300 p-4 max-w-3xl">
          <h2 className="font-semibold text-ink-900">
            Nhập bảng Excel của trung tâm (QUANLY_HV_GIAOVIEN)
          </h2>
          <p className="text-sm text-ink-500 mt-1 mb-3">
            Nhận thẳng file .xlsx đang dùng tay: tự khớp giáo viên theo tên và giao lớp cho họ,
            đọc 3 cột lịch trong tuần, trạng thái lớp, gói học và số tiết đã học. Luôn bấm
            &ldquo;Xem trước&rdquo; để soát trước khi ghi.
          </p>
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-3">
            Khách giáo viên đã rà ở trang Cập nhật lớp được giữ nguyên khi nhập file (file cũ không ghi đè); khách đã xoá hoặc đã gộp cũng không bị tạo lại. Chỉ khách chưa rà mới cập nhật theo file.
            Tải file mới nhất ở{" "}
            <a href="/admin/dong-bo" className="font-semibold underline">
              GV cập nhật học viên
            </a>{" "}
            rồi sửa tiếp trên file đó.
          </p>
          <CenterSheetImportForm />
        </div>
      )}

      {isAdmin && (
        <div className="bg-white rounded-2xl border border-navy-100 p-4 max-w-2xl">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-ink-900">Nhập giáo viên từ CSV</h2>
            <a
              href="/admin/import/templates/teachers"
              className="text-sm text-wood-600 hover:underline"
            >
              Tải file mẫu
            </a>
          </div>
          <TeachersImportForm />
        </div>
      )}

      <div className="bg-white rounded-2xl border border-navy-100 p-4 max-w-2xl">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-ink-900">Nhập lớp học từ CSV</h2>
          <a
            href="/admin/import/templates/classes"
            className="text-sm text-wood-600 hover:underline"
          >
            Tải file mẫu
          </a>
        </div>
        <ClassesImportForm />
      </div>
    </div>
  );
}
