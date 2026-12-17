// ====================================================================
// MENU TRAI CUA TOAN BO TRANG KHO VAN HCM
// Them dong cong viec moi: them 1 nhom { ten, icon, moTa, trangThai, muc: [...] }
// vao mang ben duoi, va tao trang tuong ung (copy thu muc bao-cao-giao-hang/).
// Moi "muc" la 1 dau muc trong menu con; href tinh tu thu muc goc cua trang.
// ====================================================================
window.KVH_ICONS = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  truck: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4"/><path d="M12 11v10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M8 13h2M14 13h2M8 17h2"/>',
  doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
  bag: '<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><path d="M4 7.5V18a2 2 0 0 0 2 2h14V8H6.5A2.5 2.5 0 0 1 4 5.5"/><circle cx="16.5" cy="14" r="1.3"/>',
  award: '<circle cx="12" cy="9" r="6"/><path d="M8.6 13.9L7 22l5-3 5 3-1.6-8.1"/><path d="M12 6.5l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z"/>',
};

window.KVH_MENU = [
  { ten: 'Trang chủ', icon: 'home', href: '' },
  {
    ten: 'Báo cáo giao hàng', icon: 'truck', trangThai: 'Đang chạy',
    moTa: 'Tính điểm giao hàng, định mức và hệ số lương theo tháng; tự gửi dashboard cho từng nhân viên.',
    muc: [
      { ten: 'Tổng quan', href: 'bao-cao-giao-hang/#tong-quan' },
      { ten: 'Chuẩn bị dữ liệu', href: 'bao-cao-giao-hang/#chuan-bi' },
      { ten: 'Chấm công & ghi chú', href: 'bao-cao-giao-hang/#cham-cong' },
      { ten: 'Cập nhật dữ liệu', href: 'bao-cao-giao-hang/#cap-nhat' },
      { ten: 'Kết quả tính', href: 'bao-cao-giao-hang/#ket-qua' },
      { ten: 'Ngoài giờ', href: 'bao-cao-giao-hang/#ngoai-gio' },
      { ten: 'Chi tiết giao hàng ngày', href: 'bao-cao-giao-hang/#chi-tiet-ngay' },
      { ten: 'Gửi báo cáo', href: 'bao-cao-giao-hang/#gui-bao-cao' },
      { ten: 'Nhân viên & mail', href: 'bao-cao-giao-hang/#nhan-vien' },
      { ten: 'Xác nhận số liệu', href: 'bao-cao-giao-hang/#xac-nhan' },
      { ten: 'Lưu trữ & tra cứu', href: 'bao-cao-giao-hang/#luu-tru' },
      { ten: 'Quy tắc tính', href: 'bao-cao-giao-hang/#quy-tac' },
    ],
  },
  {
    ten: 'Báo Cáo Cận Date & Chậm Luân Chuyển', icon: 'clock', trangThai: 'Theo kỳ',
    moTa: 'Từ báo cáo nhập xuất tồn theo lô: lọc hàng chậm luân chuyển và cận date, tuổi thuốc tô màu, dashboard, xuất Excel theo mẫu.',
    muc: [
      { ten: 'Dashboard', href: 'ton-kho/#dashboard' },
      { ten: 'Chậm luân chuyển', href: 'ton-kho/#cham-luan-chuyen' },
      { ten: 'Cận date', href: 'ton-kho/#can-date' },
      { ten: 'Tồn theo lô', href: 'ton-kho/#ton-theo-lo' },
      { ten: 'Nạp file kỳ', href: 'ton-kho/#nap-du-lieu' },
      { ten: 'Cài đặt', href: 'ton-kho/#cai-dat' },
    ],
  },
  {
    ten: 'Thưởng kho HCM', icon: 'box', trangThai: 'Theo quý',
    moTa: 'Thưởng đóng gói kiện hàng: cộng Tạo kiện + Bốc + Đóng hàng mỗi ngày, vượt 20 lượt được 2.000đ/lượt; thưởng quý = trung bình 3 tháng.',
    muc: [
      { ten: 'Thưởng quý', href: 'thuong-kho/#thuong-quy' },
      { ten: 'Theo tháng', href: 'thuong-kho/#theo-thang' },
      { ten: 'Đóng cặp', href: 'thuong-kho/#dong-cap' },
      { ten: 'Nạp file quý', href: 'thuong-kho/#nap-du-lieu' },
      { ten: 'Ghi chú & quy tắc', href: 'thuong-kho/#huong-dan' },
    ],
  },
  {
    ten: 'Thưởng sàn HCM', icon: 'bag', trangThai: 'Theo quý',
    moTa: 'Thưởng đóng hàng sàn: cộng Bốc + Đóng hàng mỗi ngày, vượt 80 lượt được 2.000đ/lượt; thưởng quý = trung bình 3 tháng.',
    muc: [
      { ten: 'Thưởng quý', href: 'thuong-san/#thuong-quy' },
      { ten: 'Theo tháng', href: 'thuong-san/#theo-thang' },
      { ten: 'Đóng cặp', href: 'thuong-san/#dong-cap' },
      { ten: 'Nạp file quý', href: 'thuong-san/#nap-du-lieu' },
      { ten: 'Ghi chú & quy tắc', href: 'thuong-san/#huong-dan' },
    ],
  },
  {
    ten: 'Đánh Giá CL NS', icon: 'award', trangThai: 'Hằng tháng',
    moTa: 'Đánh giá chất lượng – năng suất nhân viên kho vận mỗi tháng: thả file kho (như Thưởng kho) + file sàn (như Thưởng sàn) → lượt quy đổi / ngày công, điểm Năng suất – Ổn định – Chất lượng, xếp loại A/B/C/D, xu hướng các tháng, xuất Excel.',
    muc: [
      { ten: 'Bảng đánh giá', href: 'danh-gia/#bang-danh-gia' },
      { ten: 'Nhận xét từng người', href: 'danh-gia/#nhan-xet' },
      { ten: 'So sánh văn phòng', href: 'danh-gia/#so-sanh-vp' },
      { ten: 'Dashboard', href: 'danh-gia/#dashboard' },
      { ten: 'Theo ngày', href: 'danh-gia/#theo-ngay' },
      { ten: 'Đóng cặp', href: 'danh-gia/#dong-cap' },
      { ten: 'Xu hướng các tháng', href: 'danh-gia/#xu-huong' },
      { ten: 'Chất lượng & ghi chú', href: 'danh-gia/#chat-luong' },
      { ten: 'Danh sách & nhóm', href: 'danh-gia/#danh-sach' },
      { ten: 'Nạp file tháng', href: 'danh-gia/#nap-du-lieu' },
      { ten: 'Tiêu chí đánh giá', href: 'danh-gia/#tieu-chi' },
    ],
  },
  {
    ten: 'Thưởng quý GH', icon: 'truck', trangThai: 'Theo quý',
    moTa: 'Thưởng giao hàng theo quý: thả 3 file (check kiện giao hàng, bảng check kiện hàng, đơn ngoài giờ) → thưởng đơn hàng (trên 8 đơn/ngày × 10.000đ) và thưởng theo KM (trên 40 km/ngày × 1.000đ).',
    muc: [
      { ten: 'Thưởng quý', href: 'thuong-gh/#thuong-quy' },
      { ten: 'Thưởng đơn hàng', href: 'thuong-gh/#thuong-don' },
      { ten: 'Thưởng theo KM', href: 'thuong-gh/#thuong-km' },
      { ten: 'Chi tiết theo ngày', href: 'thuong-gh/#chi-tiet' },
      { ten: 'Danh sách tính thưởng', href: 'thuong-gh/#danh-sach' },
      { ten: 'Nạp file quý', href: 'thuong-gh/#nap-du-lieu' },
      { ten: 'Quy tắc', href: 'thuong-gh/#huong-dan' },
    ],
  },
  {
    ten: 'Thưởng bốc hàng quý', icon: 'box', trangThai: 'Theo quý',
    moTa: 'Thưởng bốc hàng (nhập hàng) theo quý: thả file nhập hàng của các văn phòng HCM, Cần Thơ, Tây Nguyên, Khánh Hòa → bảng tổng thưởng (trên 18 kiện/người × 2.000đ mỗi đợt).',
    muc: [
      { ten: 'Bảng tổng thưởng', href: 'thuong-boc/#bang-tong' },
      { ten: 'Theo văn phòng', href: 'thuong-boc/#van-phong' },
      { ten: 'Chi tiết từng đợt', href: 'thuong-boc/#chi-tiet' },
      { ten: 'Nạp file văn phòng', href: 'thuong-boc/#nap-du-lieu' },
      { ten: 'Quy tắc', href: 'thuong-boc/#huong-dan' },
    ],
  },
  {
    ten: 'Tổng Hợp KPIs', icon: 'chart', trangThai: 'Hằng tháng',
    moTa: 'Tổng hợp điểm KPIs từng nhân viên (file Excel Kho, PDF Kế toán), điểm trừ, xếp loại, mức thưởng; xuất Excel theo mẫu VP.HCM.',
    muc: [
      { ten: 'Bảng tổng hợp', href: 'kpi/#tong-hop' },
      { ten: 'Tổng hợp quý', href: 'kpi/#tong-hop-quy' },
      { ten: 'Dashboard', href: 'kpi/#dashboard' },
      { ten: 'File KPIs đã nạp', href: 'kpi/#file-kpi' },
      { ten: 'Trừ điểm đi muộn', href: 'kpi/#di-muon' },
      { ten: 'Danh sách NV', href: 'kpi/#danh-sach' },
      { ten: 'Nạp file', href: 'kpi/#nap-du-lieu' },
      { ten: 'Quy tắc', href: 'kpi/#cai-dat' },
    ],
  },
  {
    ten: 'Đề Nghị Thanh Toán', icon: 'doc', trangThai: 'Khi cần',
    moTa: 'Lập Giấy đề nghị thanh toán (BM-01/KT) từ mẫu đơn vị nhận tiền có sẵn, tự tính tổng + bằng chữ; đề nghị hỗ trợ chế độ Công đoàn (BM-03/HC). In A5/A4, xuất Excel.',
    muc: [
      { ten: 'Lập phiếu thanh toán', href: 'de-nghi-thanh-toan/#lap-phieu' },
      { ten: 'Chế độ Công đoàn', href: 'de-nghi-thanh-toan/#cong-doan' },
      { ten: 'Mẫu đơn vị nhận tiền', href: 'de-nghi-thanh-toan/#mau' },
      { ten: 'Phiếu đã lập', href: 'de-nghi-thanh-toan/#da-lap' },
      { ten: 'Nạp file mẫu Excel', href: 'de-nghi-thanh-toan/#nap-mau' },
      { ten: 'Mức chi Công đoàn', href: 'de-nghi-thanh-toan/#muc-chi' },
    ],
  },
  {
    ten: 'Chấm Công', icon: 'calendar', trangThai: 'Hằng tháng',
    moTa: 'Thả file BCC xuất từ hệ thống mỗi tháng: tự dựng sheet "Chấm công Tm.yy" theo mẫu tháng trước (công thức, phép tồn), sửa trên web, xuất Excel đủ các tháng.',
    muc: [
      { ten: 'Bảng công', href: 'cham-cong/#bang-cong' },
      { ten: 'Phép tồn', href: 'cham-cong/#phep' },
      { ten: 'Danh sách NV', href: 'cham-cong/#nhan-vien' },
      { ten: 'Nạp file', href: 'cham-cong/#nap-du-lieu' },
      { ten: 'Hướng dẫn & mã công', href: 'cham-cong/#huong-dan' },
    ],
  },
  {
    ten: 'Lương Thưởng', icon: 'wallet', trangThai: 'Hằng tháng',
    moTa: 'Gom hồ sơ lương thưởng mỗi tháng vào 1 chỗ: thả file thưởng, KPIs, bảng bốc hàng, ngoài giờ… → kiểm tra đủ chưa → gửi mail kèm file cho sếp và HCNS.',
    muc: [
      { ten: 'Hồ sơ tháng', href: 'luong-thuong/#ho-so' },
      { ten: 'Gửi mail sếp & HCNS', href: 'luong-thuong/#gui-mail' },
      { ten: 'Lịch sử gửi', href: 'luong-thuong/#lich-su' },
      { ten: 'Cài đặt', href: 'luong-thuong/#cai-dat' },
    ],
  },
  // Vi du dong cong viec tiep theo (bo "//" khi co trang):
  // { ten: 'Nhập kho', icon: 'box', trangThai: 'Đang chạy', moTa: '...', muc: [
  //   { ten: 'Tổng quan', href: 'nhap-kho/#tong-quan' },
  // ] },
];
