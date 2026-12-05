// "Thống kê báo cáo" (sheet "BC Tm.yy HCM"): đọc tin nhắn báo cáo trong nhóm Viber (ảnh chụp màn hình / chữ copy),
// nhận ra người gửi + loại báo cáo + ngày báo cáo, xếp vào tuần của tháng, đếm số lần nộp từng loại theo tuần;
// rồi đổi nhãn tuần, xóa số cũ và ghi số đếm vào sheet BC khi xuất Excel.
(function (root) {
  'use strict';
  const boDau = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const iso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

  // ------------------------------------------------------------ loại báo cáo
  // khóa, tên ngắn (hiển thị), từ khóa (chữ đã bỏ dấu). Thứ tự = ưu tiên khi một tin khớp nhiều loại
  // (vd "báo cáo tồn kho SS-TT" là BCCL chứ không phải BC tồn kho cuối tháng).
  // (chữ đã bỏ dấu, "_" "." thành khoảng trắng: "BCCL_TonKho.xlsx" -> "bccl tonkho xlsx"); cột 4 = từ khóa hiển thị cho người dùng xem
  const LOAI = [
    ['bccl', 'BCCL tồn kho SS-TT', /\bbccl|chenh lech|\bss\s*[-–\/&]?\s*tt\b|\btt\s*[-–\/&]?\s*ss\b/, 'BCCL, chênh lệch, SS-TT, TT-SS'],
    ['thuTien', 'Thu tiền ngay', /thu tien ngay/, 'thu tiền ngay'],
    ['tdv', 'Báo lỗi / đơn hàng TDV', /khong phat sinh|bao loi|\btdv\b/, 'không phát sinh, báo lỗi, TDV'],
    ['ctkm', 'CTKM', /ctkm|\bct\s?km\b|khuyen mai/, 'CTKM, CT KM, khuyến mãi'],
    ['quy', 'Kiểm kê quỹ / sao kê', /kiem ke quy|sao ke|ton quy|quy tien mat/, 'kiểm kê quỹ, sao kê, tồn quỹ, quỹ tiền mặt'],
    ['chamCong', 'Chấm công / PC', /cham cong|cham pc|phu cap|ngoai gio/, 'chấm công, chấm PC, phụ cấp, ngoài giờ'],
    ['kkKho', 'Kiểm kê kho', /kiem ke kho/, 'kiểm kê kho'],
    ['congNo', 'Công nợ giao ban', /cong no|giao ban/, 'công nợ, giao ban'],
    ['vat', 'VAT đầu ra-vào', /\bvat\b|dau ra|dau vao/, 'VAT, đầu ra, đầu vào'],
    ['ksdb', 'Hàng KSĐB', /ksdb|kiem soat dac biet/, 'KSĐB, kiểm soát đặc biệt'],
    ['tinhTrang', 'Tình trạng giao hàng', /tinh trang giao/, 'tình trạng giao'],
    ['bangKe', 'Bảng kê vận chuyển', /bang ke|van chuyen/, 'bảng kê, vận chuyển'],
    ['canHan', 'Hàng cận hạn', /can han|can date|hang can\b/, 'cận hạn, cận date, hàng cận'],
    ['huy', 'Hàng hủy', /hang huy|huy hang|xuat huy/, 'hàng hủy, hủy hàng, xuất hủy'],
    ['khoAo', 'Kho ảo', /kho ao/, 'kho ảo'],
    ['tonKho', 'BC tồn kho', /ton kho/, 'tồn kho'],
  ];
  const TEN_LOAI = {}, TU_KHOA = {}; LOAI.forEach(([k, t, , kw]) => { TEN_LOAI[k] = t; TU_KHOA[k] = kw; });
  // Loại báo cáo NGÀY: đếm số ngày có gửi trong tuần (mẫu T10: thu tiền ngay 6/tuần, chấm công 2).
  // Mọi loại khác là báo cáo TUẦN: gửi thứ 6 rồi gửi lại thứ 7 vẫn chỉ tính 1 cho tuần đó.
  const DEM_NGAY = { thuTien: 1, chamCong: 1 };
  const chuanHoa = text => boDau(text).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ');
  // từ khóa người dùng thêm: { loai: 'ctkm cnhcm, km hcm' } -> { loai: [RegExp] }
  const reThem = {};
  function tuThem(them) {
    const out = {};
    Object.keys(them || {}).forEach(k => {
      const ds = String(them[k] || '').split(/[,;\n]+/).map(x => chuanHoa(x).trim()).filter(x => x.length >= 2);
      if (ds.length) out[k] = ds.map(x => reThem[x] || (reThem[x] = new RegExp('(?<![a-z0-9])' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*') + '(?![a-z0-9])')));
    });
    return out;
  }
  function loaiCua(text) {
    const s = chuanHoa(text);
    for (const [k, , re] of LOAI) if (re.test(s)) return k;
    return '';
  }
  // mọi loại báo cáo nhắc trong 1 tin (vd "gửi tồn kho … và hàng cận xin xuất hủy" -> tồn kho + cận hạn + hàng hủy).
  // "tồn kho SS-TT" là BCCL, không tính thêm BC tồn kho; tin khớp quá 3 loại (thường là chữ đọc từ ảnh bảng) chỉ lấy loại đầu.
  function cacLoai(text, them) {
    const s = chuanHoa(text);
    let ds = LOAI.filter(([, , re]) => re.test(s)).map(([k]) => k);
    const t = tuThem(them);
    Object.keys(t).forEach(k => { if (!ds.includes(k) && t[k].some(re => re.test(s))) ds.push(k); });
    if (ds.includes('bccl')) ds = ds.filter(k => k !== 'tonKho');
    // "Em gửi tồn kho 020110 tới ngày 30.11 và hàng cận xin xuất hủy" = báo cáo HÀNG HỦY (người dùng xác nhận, T11/2026):
    // không tính BC TỒN KHO; "hàng cận (hạn/date) xin (xuất) hủy" cũng không tính thêm BC HÀNG CẬN HẠN
    if (ds.includes('huy')) {
      ds = ds.filter(k => k !== 'tonKho');
      if (/hang can\s+(?:han\s+|date\s+)?(?:xin\s+)?(?:xuat\s+)?huy/.test(s)) ds = ds.filter(k => k !== 'canHan');
    }
    return ds.length > 3 ? ds.slice(0, 1) : ds;
  }
  // khóa loại của 1 cột trong sheet (cột lạ không có trong bảng trên -> khóa theo chính tên cột)
  const loaiCot = ten => loaiCua(ten) || ('h:' + boDau(ten).replace(/[^a-z0-9]+/g, ' ').trim());

  // ------------------------------------------------------------ tuần trong tháng
  // Khối thứ 2 – thứ 7, cắt theo tháng; tuần 1 bắt đầu từ ngày 1 (vd T10/2026: 01–03, 05–10, 12–17, 19–24, 26–31).
  function tuanCua(k) {
    const y = +k.slice(0, 4), m = +k.slice(5), n = new Date(y, m, 0).getDate(), out = [];
    let cur = null;
    for (let d = 1; d <= n; d++) {
      const wd = new Date(y, m - 1, d).getDay();
      if (wd === 0 && d !== 1) continue;
      if (!cur) cur = { tu: iso(y, m, d), den: '' };
      cur.den = iso(y, m, d);
      if (wd === 6) { out.push(cur); cur = null; }
    }
    if (cur) out.push(cur);
    return out;
  }
  // số tuần (1..n) của 1 ngày trong kỳ; 0 = thuộc tháng trước, -1 = sau tháng, '' = chưa rõ ngày. Chủ nhật -> tuần vừa xong.
  function tuanSo(k, ngay) {
    if (!ngay) return '';
    const B = tuanCua(k);
    if (ngay < B[0].tu) return 0;
    if (ngay > `${k}-31` || ngay.slice(0, 7) > k) return -1;
    let t = 1; B.forEach((b, i) => { if (b.tu <= ngay) t = i + 1; });
    return t;
  }
  const dmy = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}` : '';
  const nhanTuan = (k, i) => { const b = tuanCua(k)[i]; return b ? `Tuần ${i + 1} (${dmy(b.tu)}-${dmy(b.den)})` : ''; };

  // ------------------------------------------------------------ ngày
  const THANG = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const THANG_DU = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // "November", "Nov", chữ nhận dạng sai 1–2 ký tự ("Ngvember") -> 11
  function thangChu(w) {
    w = w.replace(/\./g, ''); if (THANG[w.slice(0, 3)] && THANG_DU[THANG[w.slice(0, 3)] - 1].startsWith(w)) return THANG[w.slice(0, 3)];
    if (w.length < 5) return 0;
    let best = 0, bd = 3; THANG_DU.forEach((t, i) => { const v = lev(w, t); if (v < bd) { bd = v; best = i + 1; } });
    return bd <= 2 ? best : 0;
  }
  const homNay = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const congNgay = (s, n) => { const d = new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const hopLe = (y, m, d) => y > 2000 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
  // dòng phân cách ngày của Viber: "Saturday, 07 November 2026", "Thứ Bảy, 07 tháng 11, 2026", "07/11/2026", "Today"
  function ngayPhanCach(line) {
    const s = boDau(line).replace(/\s+/g, ' ').trim();
    let m = s.match(/(\d{1,2})\s+([a-z]{3,10})\.?,?\s+(\d{4})/);
    if (m && thangChu(m[2]) && hopLe(+m[3], thangChu(m[2]), +m[1])) return iso(+m[3], thangChu(m[2]), +m[1]);
    m = s.match(/([a-z]{3,10})\.?\s+(\d{1,2}),?\s+(\d{4})/);
    if (m && thangChu(m[1]) && hopLe(+m[3], thangChu(m[1]), +m[2])) return iso(+m[3], thangChu(m[1]), +m[2]);
    m = s.match(/(\d{1,2})\s+thang\s+(\d{1,2}),?\s+(?:nam\s+)?(\d{4})/);
    if (m && hopLe(+m[3], +m[2], +m[1])) return iso(+m[3], +m[2], +m[1]);
    m = s.match(/^[\s\[(]*(?:(?:thu\s+\w+|chu nhat|mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+)?(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})[\s\])]*$/);
    if (m && hopLe(+m[3], +m[2], +m[1])) return iso(+m[3], +m[2], +m[1]);
    if (/^\W*(today|hom nay)\W*$/.test(s)) return homNay();
    if (/^\W*(yesterday|hom qua)\W*$/.test(s)) return congNgay(homNay(), -1);
    return '';
  }
  // ngày báo cáo ghi trong tin: lấy NGÀY CUỐI của khoảng ("tuần 01-06.11/2026", "31/10-06/11/2026", "đến 06/11")
  // hoặc ngày đơn; chỉ nhận ngày gần ngày gửi (trong 45 ngày trước .. 2 ngày sau). Không có -> ''.
  function ngayTrongChu(text, k, gui) {
    const s = boDau(text), y0 = +k.slice(0, 4), m0 = +k.slice(5), cands = [];
    const nam = (v, m) => v ? (v.length === 2 ? 2000 + +v : +v) : (m0 === 1 && m === 12 ? y0 - 1 : m0 === 12 && m === 1 ? y0 + 1 : y0);
    const them = (d, m, y) => { d = +d; m = +m; const yy = nam(y, m); if (hopLe(yy, m, d)) cands.push(iso(yy, m, d)); };
    let t = s.replace(/(?<![\d.,])(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\s*(?:-\s*>|=\s*>|→|-|–|den|toi|~)\s*(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?(?![\d%])/g,
      (x, d1, m1, y1, d2, m2, y2) => { them(d2, m2, y2 || y1); return ' '; });
    t = t.replace(/(?<![\d.,\/])(\d{1,2})\s*(?:-|–|den|toi)\s*(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?(?![\d%])/g,
      (x, d1, d2, m, y) => { them(d2, m, y); return ' '; });
    t.replace(/(?<![\d.,\/])(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?(?![\d%,]|\.\d)/g, (x, d, m, y) => { them(d, m, y); return ' '; });
    const B = tuanCua(k), lo = gui ? congNgay(gui, -45) : congNgay(B[0].tu, -20), hi = gui ? gui : congNgay(B[B.length - 1].den, 10);
    const ok = cands.filter(x => x >= lo && x <= hi).sort();
    return ok.length ? ok[ok.length - 1] : '';
  }

  // ------------------------------------------------------------ người gửi
  const tenKey = s => boDau(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // tên hiển thị Viber -> mã NV trong sheet (vd "Ly võ" -> Võ Thị Ly, "Thùy Lưu KT" -> Lưu Thị Thùy). alias: { tenKey: ma } học từ lần sửa tay.
  function timNV(raw, nv, alias, chat) {
    const n = tenKey(raw); if (!n) return '';
    if (alias && alias[n]) return alias[n];
    const tk = n.split(' ').filter(t => !/^\d+$/.test(t));
    if (!tk.length) return '';
    const L = nv.filter(e => e.ma && e.ten).map(e => ({ e, t: tenKey(e.ten).split(' ') }));
    const khop = L.map(o => ({ e: o.e, ten: o.t[o.t.length - 1], n: tk.filter(t => o.t.includes(t)).length, du: tk.length - tk.filter(t => o.t.includes(t)).length }));
    let h = khop.filter(o => o.n >= 2 && o.du === 0);
    if (h.length > 1) h = h.filter(o => tk.includes(o.ten));
    if (h.length === 1) return h[0].e.ma;
    if (chat) return '';
    if (!h.length) { h = khop.filter(o => o.n >= 2 && o.du <= 1 && tk.includes(o.ten)); if (h.length === 1) return h[0].e.ma; }
    if (tk.length === 1) { h = khop.filter(o => o.ten === tk[0]); if (h.length === 1) return h[0].e.ma; }
    if (tk.length === 2) { h = khop.filter(o => o.n === 1 && tk.includes(o.ten)); if (h.length === 1) return h[0].e.ma; }
    return '';
  }
  // Biệt danh Viber lệch 1 chữ cái so với tên gọi (vd "Pông" = Đỗ Thị Bông). Chỉ dùng ở chỗ chắc chắn là tên người gửi
  // (tên cạnh ảnh đại diện, "Tên: nội dung"), không dùng cho dòng chữ bất kỳ (tránh "Đồng ý" -> Bông).
  // Tên gọi ≥ 4 chữ cái, đúng 1 người khớp; chữ còn lại (nếu có) nằm trong họ tên người đó hoặc không phải tên của ai (vd "KTCT").
  function ganDung(raw, nv) {
    const tk = tenKey(raw).split(' ').filter(t => t && !/^\d+$/.test(t));
    if (!tk.length || tk.length > 2) return '';
    const L = nv.filter(e => e.ma && e.ten).map(e => ({ e, t: tenKey(e.ten).split(' ') })), moiTen = new Set(L.flatMap(o => o.t));
    const h = L.filter(o => { const ten = o.t[o.t.length - 1]; return ten.length >= 4 && tk.some(t => t.length >= 4 && lev(t, ten) === 1 && tk.every(u => u === t || o.t.includes(u) || !moiTen.has(u))); });
    return h.length === 1 ? h[0].e.ma : '';
  }
  // dòng chỉ có tên người gửi (ảnh chụp: trước tên hay dính vài ký tự rác của ảnh đại diện, vd "Lạ 3 Ly võ", "se Hàng Thanh Nhã")
  function dongTen(line, nv, alias) {
    if (/\d{2}/.test(line)) return null;
    const tk = tenKey(line).split(' ').filter(Boolean);
    if (!tk.length || tk.length > 6) return null;
    const goc = String(line).replace(/[^\p{L}\p{N} .'-]+/gu, ' ').trim().split(/\s+/);
    for (let i = 0; i < tk.length; i++) {
      const rac = tk.slice(0, i), ten = tk.slice(i);
      if (rac.some(t => t.length > 3)) break;
      if (/^\d/.test(ten[0]) || (ten.length < 2 && !(ten.length === 1 && tk.length === 1 && alias && alias[ten[0]]))) continue;
      const ma = timNV(ten.join(' '), nv, alias, true);
      if (ma) return { ma, raw: goc.slice(-ten.length).join(' ') };
    }
    if (tk.length <= 3) { const ma = timNV(tk.join(' '), nv, alias); if (ma) return { ma, raw: goc.join(' ') }; }
    return null;
  }

  // Cùng người, cùng loại, cùng ngày gửi: ngày báo cáo trùng nhau, hoặc một tin không ghi ngày (ảnh + chú thích) -> 1 báo cáo.
  // Trả về tin đã có (đã bổ sung ngày ghi rõ nếu tin mới có) hoặc null nếu là tin mới.
  function timTrung(ds, x) {
    const ai = v => v.ma || tenKey(v.nguoi);
    return ds.find(y => ai(y) === ai(x) && ai(x) && y.loai === x.loai && (y.ngay === x.ngay || (y.ngayGui === x.ngayGui && y.ngayGui && (!x.ngayRo || !y.ngayRo)))) || null;
  }
  function gopTin(ds, x) {
    const y = timTrung(ds, x);
    if (!y) { ds.push(x); return true; }
    if (x.ngayRo && !y.ngayRo && !y.tuanTay) { y.ngay = x.ngay; y.ngayRo = true; y.tuan = x.tuan; }
    if (!y.gio && x.gio) y.gio = x.gio;
    return false;
  }

  // tên đọc từ ảnh cạnh ảnh đại diện: có thể dính rác trước / sau ("Lạ Ly võ", "Hàng Thanh Nhã ~ — ") -> {ma, raw} | {ma:'', raw}
  function tenTrongDong(line, nv, alias) {
    const goc = String(line).replace(/[^\p{L}\p{N} .'-]+/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const tk = goc.map(t => tenKey(t));
    for (let len = Math.min(5, tk.length); len >= 2; len--) for (let i = 0; i + len <= tk.length; i++) {
      if (tk.slice(0, i).some(t => t.length > 3)) break;
      if (tk.slice(i, i + len).some(t => /\d/.test(t))) continue;
      const ma = timNV(tk.slice(i, i + len).join(' '), nv, alias, true);
      if (ma) return { ma, raw: goc.slice(i, i + len).join(' ') };
    }
    const dt = dongTen(goc.slice(0, 4).join(' '), nv, alias);
    if (dt) return dt;
    const raw = goc.filter(t => !/\d/.test(t)).slice(0, 4).join(' ');
    return { ma: timNV(raw, nv, alias) || ganDung(raw, nv), raw };
  }

  // ------------------------------------------------------------ đọc đoạn chữ (copy Viber hoặc chữ nhận dạng từ ảnh)
  // ctx: { k, nv:[{ma,ten}], alias, nguoi:{raw,ma}?, ngayGui? } -> { items, khac, state }
  // Dòng đặc biệt từ phần đọc ảnh: "@@NGAY <chữ>" (dòng ngày), "@@NGUOI <tên>" (tên cạnh ảnh đại diện).
  const GIO = /(?:^|\s|,)(\d{1,2})[:.]?(\d{2})\s*([ap])\.?\s?m\.?\s*$|(?:^|\s|,)(\d{1,2}):(\d{2})\s*$/i;
  const BO_QUA = /phoi lai anh|^\W*(remix|forwarded|da chuyen tiep|tra loi|reply|edited|da chinh sua|seen|da xem)\W*$/;
  function docChu(text, ctx) {
    const nv = ctx.nv || [], alias = ctx.alias || {}, k = ctx.k;
    let ngayGui = ctx.ngayGui || '', nguoi = ctx.nguoi || null, gio = '', buf = [], coTen = false;
    const items = []; let khac = 0;
    const lay = (raw, ma) => ({ raw: String(raw || '').trim(), ma: ma || timNV(raw, nv, alias) || ganDung(raw, nv) });
    function flush() {
      const t = buf.join(' ').replace(/\s+/g, ' ').trim(); buf = [];
      const g = gio; gio = '';
      if (!t || t.length < 4) return;
      const ds = cacLoai(t, ctx.tuKhoa);
      if (!ds.length) { khac++; return; }
      // ngày báo cáo = NGÀY GỬI (dòng ngày nền xám trên ảnh / ngày trong đoạn chữ / ô Ngày gửi); ngày ghi trong nội dung tin
      // ("đến ngày 06/11", "23/11->28/11") không dùng — chỉ dùng khi hoàn toàn không biết ngày gửi.
      const ngayRo = ngayGui ? '' : ngayTrongChu(t, k, ''), ngay = ngayGui || ngayRo;
      // truocTen: tin nằm trên tên người gửi đầu tiên của đoạn (ảnh bị cắt mất tên) — nơi gọi quyết định bỏ hay giữ
      ds.forEach(loai => gopTin(items, Object.assign({ ngayGui, gio: g, nguoi: nguoi ? nguoi.raw : '', ma: nguoi ? nguoi.ma : '', loai, ngay, ngayRo: !!ngayRo, tuan: tuanSo(k, ngay), nd: t.slice(0, 220) }, coTen ? {} : { truocTen: true })));
    }
    const lines = String(text || '').split(/\r?\n/).map(s => s.replace(/[​-‏﻿]/g, '').trim()).filter(Boolean);
    for (let line of lines) {
      if (/^@@NGAY\b/.test(line)) { const d = ngayPhanCach(line.slice(6)); if (d) { flush(); ngayGui = d; } continue; }
      if (/^@@NGUOI\b/.test(line)) { const t = tenTrongDong(line.slice(7), nv, alias); if (t.raw) { flush(); nguoi = lay(t.raw, t.ma); coTen = true; } continue; }
      if (BO_QUA.test(boDau(line))) continue;
      // (dòng trước kết thúc bằng "-", "->", "," … thì dòng này là phần tiếp của tin, vd "từ ngày 23/11-" + ">28/11/2026")
      const noiTiep = buf.length && /[-–>~,\/]\s*$/.test(buf[buf.length - 1]);
      const d = !noiTiep && line.length <= 48 && !/[:@]\s*\S/.test(line.replace(/\d{1,2}:\d{2}/g, '')) ? ngayPhanCach(line) : '';
      if (d) { flush(); ngayGui = d; continue; }
      // "[07/11/2026 11:45] Ly võ: nội dung" · "07/11/2026, 11:45 - Ly võ: nội dung"
      let m = line.match(/^\[?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})?[\s,]*(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?|sa|ch)?)\s*\]?\s*[-–]?\s*([^:\[\]]{2,40}?)\s*:\s*(.*)$/i);
      if (m && (m[1] || /^\[/.test(line))) {
        flush();
        if (m[1]) { const p = m[1].split(/[\/.\-]/); const y = p[2].length === 2 ? 2000 + +p[2] : +p[2]; if (hopLe(y, +p[1], +p[0])) ngayGui = iso(y, +p[1], +p[0]); }
        nguoi = lay(m[3]); coTen = true; gio = m[2]; if (m[4]) buf.push(m[4]);
        continue;
      }
      // "Ly võ, [07/11/2026 11:45]: nội dung" · "Ly võ [11:45 AM]"
      m = line.match(/^([^:\[\]\d][^:\[\]]{1,39}?)\s*[,\-–]?\s*\[\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})?[\s,]*(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?|sa|ch)?)\s*\]\s*:?\s*(.*)$/i);
      if (m) {
        flush();
        if (m[2]) { const p = m[2].split(/[\/.\-]/); const y = p[2].length === 2 ? 2000 + +p[2] : +p[2]; if (hopLe(y, +p[1], +p[0])) ngayGui = iso(y, +p[1], +p[0]); }
        nguoi = lay(m[1]); coTen = true; gio = m[3]; if (m[4]) buf.push(m[4]);
        continue;
      }
      // "Ly võ: nội dung" (tên phải khớp danh sách)
      m = line.match(/^([^:]{2,40}?)\s*:\s*(.+)$/);
      if (m && !/\d/.test(m[1]) && m[1].split(/\s+/).length <= 5) {
        const ma = timNV(m[1], nv, alias);
        if (ma) { flush(); nguoi = lay(m[1], ma); coTen = true; buf.push(m[2]); continue; }
      }
      // dòng chỉ có tên người gửi
      const dt = dongTen(line, nv, alias);
      if (dt) { flush(); nguoi = lay(dt.raw, dt.ma); coTen = true; continue; }
      // giờ cuối dòng ("11:45 AM", "1145AM") = hết 1 tin
      const g = line.match(GIO);
      if (g) {
        const truoc = line.slice(0, g.index).trim(); if (truoc) buf.push(truoc);
        gio = g[3] ? `${g[1]}:${g[2]} ${g[3].toUpperCase()}M` : `${g[4]}:${g[5]}`;
        flush(); continue;
      }
      buf.push(line);
    }
    flush();
    return { items, khac, coTen, state: { ngayGui, nguoi } };
  }

  // ------------------------------------------------------------ cấu trúc sheet BC (ExcelJS)
  function txt(v) {
    if (v == null) return '';
    if (typeof v === 'object') {
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      if (v.richText) return v.richText.map(r => r.text).join('');
      if (v.formula || v.sharedFormula) return v.result == null ? '' : String(typeof v.result === 'object' ? '' : v.result);
      if (v.text != null) return String(v.text);
      return '';
    }
    return String(v);
  }
  // -> { hdr, typeRow, maCol, tenCol, bpCol, nhom:[{c1,c2,nhan}], cot:[{c,nhom,ten,loai}], nv:[{r,ma,ten,bp}], tongRow, tongCol, tieuDe:{r,c} }
  function cauTruc(ws) {
    let hdr = 0, maCol = 0, tenCol = 0, bpCol = 0, tongCol = 0, tieuDe = null;
    for (let r = 1; r <= 15 && !hdr; r++) ws.getRow(r).eachCell((c, ci) => { if (!hdr && /^ma\s*(nv|nhan vien)/.test(boDau(txt(c.value)).trim())) { hdr = r; maCol = ci; } });
    if (!hdr) return null;
    ws.getRow(hdr).eachCell((c, ci) => {
      const s = boDau(txt(c.value)).replace(/\s+/g, ' ').trim();
      if (/^ho( va)? ten/.test(s)) tenCol = ci; else if (/bo phan|^kv$|khu vuc/.test(s)) bpCol = ci; else if (/tong cong/.test(s)) tongCol = ci;
    });
    for (let r = 1; r < hdr && !tieuDe; r++) ws.getRow(r).eachCell((c, ci) => { if (!tieuDe && /thang/.test(boDau(txt(c.value)))) tieuDe = { r, c: ci }; });
    const dau = Math.max(maCol, tenCol, bpCol) + 1;
    const gop = (ws._merges ? Object.values(ws._merges) : []).map(m => ({ top: m.top, left: m.left, bottom: m.bottom, right: m.right }));
    const nhom = gop.filter(g => g.top === hdr && g.bottom === hdr && g.left >= dau && g.left !== tongCol).map(g => ({ c1: g.left, c2: g.right, nhan: txt(ws.getCell(hdr, g.left).value).trim() }));
    // cột đơn (nhóm 1 cột, không gộp ô)
    ws.getRow(hdr).eachCell((c, ci) => { if (ci >= dau && ci !== tongCol && !nhom.some(g => ci >= g.c1 && ci <= g.c2) && !gop.some(g => ci >= g.left && ci <= g.right && hdr >= g.top && hdr <= g.bottom) && txt(c.value).trim()) nhom.push({ c1: ci, c2: ci, nhan: txt(c.value).trim() }); });
    nhom.sort((a, b) => a.c1 - b.c1);
    const typeRow = hdr + 1, cot = [];
    nhom.forEach((g, i) => { for (let c = g.c1; c <= g.c2; c++) { const ten = txt(ws.getCell(typeRow, c).value).replace(/\s+/g, ' ').trim(); if (ten) cot.push({ c, nhom: i, ten, loai: loaiCot(ten) }); } });
    const nv = []; let tongRow = 0;
    for (let r = typeRow + 1; r <= typeRow + 300; r++) {
      const row = ws.getRow(r), dauDong = [1, 2, 3, 4].map(c => boDau(txt(row.getCell(c).value)));
      if (dauDong.some(s => /tong cong/.test(s))) { tongRow = r; break; }
      let ma = txt(row.getCell(maCol).value).replace(/\D/g, ''); if (ma && ma.length < 6) ma = ma.padStart(6, '0');
      const ten = tenCol ? txt(row.getCell(tenCol).value).trim() : '', bp = bpCol ? txt(row.getCell(bpCol).value).trim() : '';
      if (ma || ten) nv.push({ r, ma, ten, bp });
      else if (nv.length && !ws.getRow(r + 1).getCell(maCol).value && !ws.getRow(r + 2).getCell(maCol).value) break;
    }
    return { hdr, typeRow, maCol, tenCol, bpCol, nhom, cot, nv, tongRow, tongCol, tieuDe };
  }
  // Đổi tiêu đề + nhãn tuần theo kỳ k, xóa số cũ, ghi số đếm dem[ma][cột] (giữ công thức, định dạng). ws = sheet đã chép sang file xuất.
  function dien(ws, k, dem, cau) {
    if (!cau) return;
    const y = +k.slice(0, 4), m = +k.slice(5);
    if (cau.tieuDe) {
      const c = ws.getCell(cau.tieuDe.r, cau.tieuDe.c), s = txt(c.value);
      if (s) c.value = s.replace(/(TH[ÁA]NG\s*)\d{1,2}\s*[.\/\-]\s*\d{2,4}/i, `$1${m}.${String(y).slice(2)}`);
    }
    cau.nhom.forEach((g, i) => {
      const c = ws.getCell(cau.hdr, g.c1), cu = txt(c.value).trim(), moi = nhanTuan(k, i);
      c.value = !moi ? null : !cu || /tuan/i.test(boDau(cu)) ? moi : cu;
      // tuần không có trong tháng -> ẩn cả nhóm cột; tuần có dùng mà mẫu đang ẩn cả nhóm (mẫu tháng ít tuần hơn) -> hiện lại
      const cols = []; for (let x = g.c1; x <= g.c2; x++) cols.push(ws.getColumn(x));
      if (!moi) cols.forEach(col => { col.hidden = true; });
      else if (cols.every(col => col.hidden)) cols.forEach(col => { col.hidden = false; });
    });
    const so = {}; // giá trị số của từng ô sau khi ghi (để tính lại kết quả công thức SUM)
    const key = (r, c) => r + ':' + c;
    const val = (r, c) => { const v = so[key(r, c)]; if (v !== undefined) return v; const x = ws.getCell(r, c).value; return typeof x === 'number' ? x : x && typeof x === 'object' && typeof x.result === 'number' ? x.result : 0; };
    cau.nv.forEach(n => cau.cot.forEach(o => {
      const cell = ws.getCell(n.r, o.c); if (cell.formula || (cell.value && typeof cell.value === 'object' && cell.value.formula)) return;
      const v = n.ma && dem && dem[n.ma] ? Number(dem[n.ma][o.c]) || 0 : 0;
      cell.value = v > 0 ? v : null; so[key(n.r, o.c)] = v;
    }));
    const colNum = s => s.toUpperCase().split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
    const tinh = r => {
      const row = ws.getRow(r);
      for (let c = 1; c <= ws.columnCount; c++) {
        const cell = row.getCell(c), f = cell.formula || (cell.value && cell.value.formula); if (!f) continue;
        const mm = String(f).replace(/^=/, '').match(/^SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)$/i); if (!mm) continue;
        let s = 0; for (let rr = +mm[2]; rr <= +mm[4]; rr++) for (let cc = colNum(mm[1]); cc <= colNum(mm[3]); cc++) s += val(rr, cc);
        cell.value = { formula: String(f).replace(/^=/, ''), result: s }; so[key(r, c)] = s;
      }
    };
    cau.nv.forEach(n => tinh(n.r));
    if (cau.tongRow) tinh(cau.tongRow);
  }

  // ------------------------------------------------------------ đọc ảnh chụp Viber (trình duyệt): tìm dòng ngày + ảnh đại diện
  const lum = (d, i) => d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
  // dòng ngày của Viber: "viên thuốc" nền xám, chữ trắng -> khung {x1,x2,y1,y2}
  function timVien(g, w, h) {
    const d = g.getImageData(0, 0, w, h).data, rows = [];
    for (let y = 0; y < h; y++) {
      const runs = []; let s = -1, gap = 0, last = -1;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, l = lum(d, i), mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        if (l >= 160 && l <= 212 && mx - mn < 18) { if (s < 0) s = x; last = x; gap = 0; }
        else if (s >= 0 && ++gap > 14) { if (last - s >= 70) runs.push([s, last]); s = -1; gap = 0; }
      }
      if (s >= 0 && last - s >= 70) runs.push([s, last]);
      rows.push(runs);
    }
    const boxes = []; let open = [];
    for (let y = 0; y < h; y++) {
      const next = [];
      rows[y].forEach(([a, b]) => {
        const o = open.find(q => q.x1 <= b && q.x2 >= a);
        if (o) { o.x1 = Math.min(o.x1, a); o.x2 = Math.max(o.x2, b); o.y2 = y; next.push(o); open = open.filter(q => q !== o); }
        else next.push({ x1: a, x2: b, y1: y, y2: y });
      });
      open.forEach(o => boxes.push(o)); open = next;
    }
    open.forEach(o => boxes.push(o));
    return boxes.filter(o => o.y2 - o.y1 >= 10 && o.y2 - o.y1 <= 50 && o.x2 - o.x1 >= 90 && (o.x2 - o.x1) / (o.y2 - o.y1 + 1) >= 4);
  }
  // ảnh đại diện tròn ở lề trái (tin của người khác) -> [{x1,x2,y1,y2,cy}]; tên người gửi nằm ngang tâm ảnh, bên phải
  function timAvatar(g, w, h) {
    const X = Math.round(w * 0.4), S = 3, gw = Math.ceil(X / S), gh = Math.ceil(h / S);
    const d = g.getImageData(0, 0, X, h).data, cell = new Uint8Array(gw * gh);
    for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
      let n = 0, t = 0;
      for (let y = cy * S; y < Math.min(h, cy * S + S); y++) for (let x = cx * S; x < Math.min(X, cx * S + S); x++) {
        const i = (y * X + x) * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        t++; if (lum(d, i) < 200 || mx - mn > 35) n++;
      }
      cell[cy * gw + cx] = n * 3 >= t ? 1 : 0;
    }
    const seen = new Uint8Array(gw * gh), out = [];
    for (let j = 0; j < gw * gh; j++) {
      if (!cell[j] || seen[j]) continue;
      const st = [j]; seen[j] = 1; let x1 = 1e9, x2 = -1, y1 = 1e9, y2 = -1, n = 0;
      while (st.length) {
        const q = st.pop(), qx = q % gw, qy = (q - qx) / gw; n++;
        x1 = Math.min(x1, qx); x2 = Math.max(x2, qx); y1 = Math.min(y1, qy); y2 = Math.max(y2, qy);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => { const nx = qx + a, ny = qy + b; if (nx >= 0 && ny >= 0 && nx < gw && ny < gh) { const p = ny * gw + nx; if (cell[p] && !seen[p]) { seen[p] = 1; st.push(p); } } });
      }
      const bw = (x2 - x1 + 1) * S, bh = (y2 - y1 + 1) * S;
      if (bw >= 18 && bh >= 18 && bw <= 90 && bh <= 90 && bw / bh > 0.7 && bw / bh < 1.4 && n / ((x2 - x1 + 1) * (y2 - y1 + 1)) >= 0.35 && x1 * S < w * 0.3)
        out.push({ x1: x1 * S, x2: (x2 + 1) * S - 1, y1: y1 * S, y2: (y2 + 1) * S - 1, cy: Math.round((y1 + y2 + 1) * S / 2) });
    }
    return out.sort((a, b) => a.y1 - b.y1);
  }

  const api = { boDau, LOAI, TEN_LOAI, TU_KHOA, DEM_NGAY, loaiCua, cacLoai, loaiCot, tuanCua, tuanSo, nhanTuan, ngayPhanCach, ngayTrongChu, tenKey, timNV, dongTen, tenTrongDong, timTrung, gopTin, docChu, txt, cauTruc, dien, timVien, timAvatar };
  root.KPI_BC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
