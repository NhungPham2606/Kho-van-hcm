// Xuất Excel KPIs tháng bằng ExcelJS (trình bày để in & ký):
//   Sheet "VP.HCM"  : DANH SÁCH XÉT THƯỞNG KPIs theo mẫu "00 TỔNG HỢP THƯỞNG KPIS VP.HCM" — A4 ngang, vừa 1 trang bề ngang,
//                     lặp dòng tiêu đề cột mỗi trang, tổng cộng + bằng chữ + khối chữ ký.
//   Sheet "BC Tm.yy HCM": thống kê báo cáo — chép nguyên (giữ định dạng) từ file tổng hợp người dùng đã thả (o.bcSheet), nếu có.
// Ghi chú (cột Lý do): người nghỉ thai sản chỉ ghi "Thai sản" và tô màu cả dòng; nghỉ phép không bị trừ điểm thì không ghi.
// Dùng được trong trình duyệt (window.KPI_XUAT) và Node (kiểm thử).
(function (root) {
  const FONT = 'Times New Roman';
  const CONG_TY = 'Công Ty Cổ Phần Dược Phẩm CPC1 Hà Nội - CN. Thành Phố Hồ Chí Minh';
  const CS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  function doc3(n, du) {
    const tr = Math.floor(n / 100), ch = Math.floor(n % 100 / 10), dv = n % 10, out = [];
    if (tr || du) out.push(CS[tr] + ' trăm');
    if (ch === 0) { if (dv && (tr || du)) out.push('linh'); }
    else out.push(ch === 1 ? 'mười' : CS[ch] + ' mươi');
    if (dv) out.push(dv === 1 && ch > 1 ? 'mốt' : dv === 5 && ch > 0 ? 'lăm' : CS[dv]);
    return out.join(' ');
  }
  // 51500000 -> "Năm mươi mốt triệu năm trăm nghìn đồng"
  function docSo(so) {
    let n = Math.round(Math.abs(Number(so) || 0));
    if (!n) return 'Không đồng';
    const ten = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ'], g = [];
    while (n > 0) { g.push(n % 1000); n = Math.floor(n / 1000); }
    const parts = [];
    for (let i = g.length - 1; i >= 0; i--) if (g[i]) parts.push(doc3(g[i], i !== g.length - 1) + ten[i]);
    const s = parts.join(' ') + ' đồng';
    return s[0].toUpperCase() + s.slice(1);
  }
  // Lý do in ra file (gọn, không ghi ngày): "Đi muộn 1 lần (-50) + Nghỉ phép 2,5 ngày (-15) = 65"
  //   - thai sản -> "Thai sản"; nghỉ phép không bị trừ -> không ghi; từ 2 khoản trừ trở lên thì ghi thêm tổng
  //   - ghi chú không trừ điểm (KHÔNG NỘP KPIS, thử việc tháng đầu, ghi chú tay) nối sau bằng "; "
  const soVN = v => String(Math.round(Number(v) * 100) / 100).replace('.', ',');
  const gon = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  function lyDoIn(r) {
    if (r.ts) return 'Thai sản';
    if (r.tFile === undefined) return String(r.lyDo || '').split(/;\s*/).filter(p => p && !/^Nghỉ phép\b.*\(không trừ\)\s*$/i.test(p)).join('; ');
    const tru = [], ghi = [];
    if (!r.nop) ghi.push('KHÔNG NỘP KPIS');
    if (Number(r.tFile)) tru.push([gon(r.fileLyDo) || 'Trừ trong file KPIs', Number(r.tFile)]);
    if (Number(r.tMuon)) tru.push([`Đi muộn ${r.muonLan} lần`, Number(r.tMuon)]);
    if (Number(r.tPhep)) tru.push([`Nghỉ phép ${soVN(String(r.phep).replace(',', '.'))} ngày`, Number(r.tPhep)]);
    if (Number(r.tKhac)) tru.push([gon(r.lyDoKhac) || 'Trừ khác', Number(r.tKhac)]);
    else if (gon(r.lyDoKhac)) ghi.push(gon(r.lyDoKhac));
    if (r.tv1) ghi.push(`Thử việc tháng đầu${/^\d{4}-\d{2}-\d{2}$/.test(r.nhanViec || '') ? ` (nhận việc ${r.nhanViec.slice(8, 10)}/${r.nhanViec.slice(5, 7)}/${r.nhanViec.slice(0, 4)})` : ''} – không tính thưởng`);
    let s = tru.map(([t, d]) => `${t} (-${soVN(d)})`).join(' + ');
    if (tru.length > 1) s += ` = ${soVN(tru.reduce((a, x) => a + x[1], 0))}`;
    return [s, ...ghi].filter(Boolean).join('; ');
  }
  const pad2 = n => String(n).padStart(2, '0');
  const thin = { style: 'thin', color: { argb: 'FF000000' } };
  const hair = { style: 'hair', color: { argb: 'FF7F7F7F' } };
  const BOX = { top: thin, left: thin, bottom: thin, right: thin };
  const ROWB = { top: hair, left: thin, bottom: hair, right: thin };
  const fill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const MAU = { head: 'FFD9E1F2', nhom: 'FFF2F2F2', tong: 'FFD9E1F2', ts: 'FFFFF2CC' };
  const MAU_LOAI = { A: 'FF006100', B: 'FF1F4E79', C: 'FF9C5700', D: 'FFC00000' };
  const SO = '#,##0;-#,##0;"-"';

  function build(ExcelJS, o) {
    const rows = o.rows || [], k = o.ky, y = +k.slice(0, 4), m = +k.slice(5);
    const today = o.ngay || new Date();
    const ngayKy = `TP.HCM, ngày ${pad2(today.getDate())} tháng ${pad2(today.getMonth() + 1)} năm ${today.getFullYear()}`;
    const hd = o.loaiHD || {};
    const nguoiLap = o.nguoiLap || 'Phạm Thị Nhung', giamDoc = o.giamDoc || 'Phương Thu';
    const tongThuong = rows.reduce((s, r) => s + (Number(r.thuong) || 0), 0);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Kho vận CN.HCM'; wb.created = today;

    const st = (c, s) => {
      if (s.font) c.font = Object.assign({ name: FONT, size: 11 }, s.font);
      if (s.al) c.alignment = Object.assign({ vertical: 'middle' }, s.al);
      if (s.b) c.border = s.b;
      if (s.f) c.fill = fill(s.f);
      if (s.z) c.numFmt = s.z;
    };
    const fontAll = (ws, toCol) => ws.eachRow({ includeEmpty: true }, row => { for (let c = 1; c <= toCol; c++) { const x = row.getCell(c); if (!x.font || x.font.name !== FONT) x.font = Object.assign({ name: FONT, size: 11 }, x.font || {}); } });
    function chuKy(ws, r0, cot, [a0, b0]) { // cot: [[cột từ, cột đến, chức danh, tên], ...]; [a0, b0]: các cột của dòng "TP.HCM, ngày …" 
      ws.mergeCells(r0, a0, r0, b0); ws.getCell(r0, a0).value = ngayKy;
      st(ws.getCell(r0, a0), { font: { size: 12, bold: true, italic: true }, al: { horizontal: 'center' } });
      cot.forEach(([a, b, cd, ten]) => {
        if (b > a) { ws.mergeCells(r0 + 1, a, r0 + 1, b); ws.mergeCells(r0 + 2, a, r0 + 2, b); ws.mergeCells(r0 + 7, a, r0 + 7, b); }
        ws.getCell(r0 + 1, a).value = cd; st(ws.getCell(r0 + 1, a), { font: { size: 12, bold: true }, al: { horizontal: 'center' } });
        ws.getCell(r0 + 2, a).value = '(Ký, ghi rõ họ tên)'; st(ws.getCell(r0 + 2, a), { font: { size: 10, italic: true }, al: { horizontal: 'center' } });
        ws.getCell(r0 + 7, a).value = ten || ''; st(ws.getCell(r0 + 7, a), { font: { size: 12, bold: true }, al: { horizontal: 'center' } });
      });
      for (let i = 3; i <= 6; i++) ws.getRow(r0 + i).height = 18;
      return r0 + 7;
    }

    // ---------------------------------------------------------------- Sheet 1: VP.HCM
    const ws = wb.addWorksheet('VP.HCM', {
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
        margins: { left: 0.3, right: 0.3, top: 0.45, bottom: 0.55, header: 0.2, footer: 0.25 } },
      headerFooter: { oddFooter: `&L&"${FONT},Italic"&9Danh sách xét thưởng KPIs tháng ${m}/${y}&R&"${FONT},Italic"&9Trang &P/&N` },
      views: [{ state: 'frozen', ySplit: 6, showGridLines: false }]
    });
    ws.columns = [5, 9, 25, 10, 8, 9.5, 10, 7.5, 11, 12.5, 6.5, 8, 40].map(width => ({ width }));
    ws.mergeCells('A1:G1'); ws.getCell('A1').value = CONG_TY; st(ws.getCell('A1'), { font: { size: 12, bold: true } });
    ws.mergeCells('A3:M3'); ws.getCell('A3').value = `DANH SÁCH XÉT THƯỞNG KPIs THÁNG ${m} NĂM ${y}`; st(ws.getCell('A3'), { font: { size: 16, bold: true }, al: { horizontal: 'center' } });
    ws.mergeCells('A4:M4'); ws.getCell('A4').value = 'Bộ phận: Kế toán - Kho vận CN Hồ Chí Minh'; st(ws.getCell('A4'), { font: { size: 11, bold: true, italic: true }, al: { horizontal: 'center' } });
    ws.getRow(1).height = 18; ws.getRow(2).height = 6; ws.getRow(3).height = 26; ws.getRow(4).height = 18; ws.getRow(5).height = 8;
    const HDR = ['STT', 'Mã NV', 'Họ và tên', 'Điểm đánh giá ban đầu', 'Điểm trừ', 'Tổng điểm còn lại', 'Tổng chỉ tiêu đánh giá (%)', 'Xếp loại', 'Mức thưởng', 'Tổng thưởng', 'Ghi chú', 'KV', 'Lý do điểm trừ'];
    const hr = ws.getRow(6); hr.height = 46;
    HDR.forEach((t, i) => { const c = hr.getCell(i + 1); c.value = t; st(c, { font: { bold: true }, al: { horizontal: 'center', wrapText: true }, b: BOX, f: MAU.head }); });

    let R = 7, stt = 0, g = null;
    const dau = R;
    rows.forEach(r => {
      if (r.group !== g) {
        g = r.group;
        ws.mergeCells(R, 1, R, 13); const c = ws.getCell(R, 1); c.value = g || '(Chưa có bộ phận)';
        st(c, { font: { bold: true }, al: { horizontal: 'left', indent: 1 }, b: BOX, f: MAU.nhom });
        ws.getRow(R).height = 20; R++;
      }
      stt++;
      const tv = /^TV/.test(hd[r.ma] || '');
      const ly = lyDoIn(r);
      const vals = [stt, r.ma, r.ten, r.nop ? r.ban : null, r.tru || null, r.ts ? null : r.nop ? r.conLai : 0, r.ts ? null : r.nop ? r.pct : 0, r.loai, r.muc || 0, r.thuong || 0, tv ? 'TV' : 'CT', r.kv || '', ly || null];
      const row = ws.getRow(R);
      vals.forEach((v, i) => {
        const c = row.getCell(i + 1); c.value = v;
        const le = !Number.isInteger(Number(v));
        st(c, {
          font: Object.assign({}, i === 2 ? { bold: false } : {}, i === 7 && MAU_LOAI[v] ? { bold: true, color: { argb: MAU_LOAI[v] } } : {}, i === 12 ? { size: 10 } : {}),
          al: { horizontal: [0, 1, 6, 7, 10, 11].includes(i) ? 'center' : [3, 4, 5, 8, 9].includes(i) ? 'right' : 'left', wrapText: i === 12 || i === 2 },
          b: ROWB,
          z: i === 6 ? '0.0%' : [8, 9].includes(i) ? SO : [3, 4, 5].includes(i) ? (le ? '#,##0.0' : '#,##0') : undefined,
          f: r.ts ? MAU.ts : undefined
        });
      });
      // ước lượng chiều cao dòng theo độ dài Lý do (cột M ~ 48 ký tự cỡ 10 / dòng)
      const dong = Math.max(1, Math.ceil(String(ly || '').length / 48), Math.ceil(String(r.ten || '').length / 26));
      row.height = Math.max(19, dong * 14 + 5);
      R++;
    });
    const cuoi = R - 1;
    // dòng cuối bảng: kẻ đậm đáy
    for (let c = 1; c <= 13; c++) { const x = ws.getCell(cuoi, c); x.border = Object.assign({}, x.border, { bottom: thin }); }
    // TỔNG CỘNG
    ws.mergeCells(R, 1, R, 9); ws.getCell(R, 1).value = 'TỔNG CỘNG';
    st(ws.getCell(R, 1), { font: { bold: true }, al: { horizontal: 'center' }, b: BOX, f: MAU.tong });
    ws.getCell(R, 10).value = { formula: `SUM(J${dau}:J${cuoi})`, result: tongThuong };
    st(ws.getCell(R, 10), { font: { bold: true }, al: { horizontal: 'right' }, b: BOX, f: MAU.tong, z: SO });
    const coThuong = rows.filter(r => (Number(r.thuong) || 0) > 0).length;
    ws.mergeCells(R, 11, R, 13); ws.getCell(R, 11).value = `${rows.length} nhân viên · ${coThuong} người được thưởng`;
    st(ws.getCell(R, 11), { font: { italic: true, size: 10 }, al: { horizontal: 'center' }, b: BOX, f: MAU.tong });
    ws.getRow(R).height = 22; R++;
    ws.mergeCells(R, 1, R, 13); ws.getCell(R, 1).value = `Bằng chữ: ${docSo(tongThuong)}.`;
    st(ws.getCell(R, 1), { font: { bold: true, italic: true }, al: { horizontal: 'left' } }); ws.getRow(R).height = 20; R++;
    const dem = l => rows.filter(r => r.loai === l).length;
    ws.mergeCells(R, 1, R, 13);
    ws.getCell(R, 1).value = `Xếp loại A: ${dem('A')} · B: ${dem('B')} · C: ${dem('C')} · D: ${dem('D')}${dem('TS') ? ` · Thai sản: ${dem('TS')}` : ''}`;
    st(ws.getCell(R, 1), { font: { italic: true, size: 9, color: { argb: 'FF595959' } }, al: { horizontal: 'left', wrapText: true } }); ws.getRow(R).height = 18; R += 2;
    chuKy(ws, R, [[1, 3, 'Người lập biểu', nguoiLap], [4, 6, 'Giám đốc chi nhánh', giamDoc], [7, 10, 'P.TCKT', ''], [11, 13, 'Phòng TCHC', '']], [11, 13]);
    ws.pageSetup.printTitlesRow = '6:6';
    ws.pageSetup.printArea = `A1:M${R + 7}`;

    fontAll(ws, 13);
    // ---------------------------------------------------------------- Sheet 2: "BC Tm.yy HCM" (thống kê báo cáo) chép nguyên từ file người dùng thả
    // (mẫu của kỳ khác thì đổi tên sheet theo kỳ; o.bcDien: đổi nhãn tuần theo tháng, xóa số cũ, ghi số đếm từ tab Thống kê báo cáo)
    if (o.bcSheet) {
      const ws2 = chepSheet(o.bcSheet, wb, o.bcTen);
      if (o.bcDien && root.KPI_BC) { root.KPI_BC.dien(ws2, o.ky, o.bcDien.dem, o.bcDien.cau); wb.calcProperties.fullCalcOnLoad = true; }
      // các sheet khác của file tổng hợp gốc (vd "Sheet1" — bảng mức thưởng) chép nguyên, đứng sau sheet BC như file gốc
      (o.them || []).forEach(w => { if (!wb.getWorksheet(w.name)) chepSheet(w, wb); });
    }
    return wb;
  }
  // Chép 1 sheet ExcelJS (giá trị, công thức, định dạng, gộp ô, độ rộng cột, chiều cao dòng, khung cố định, cài đặt in)
  // sang workbook khác — chỉ lấy vùng có dữ liệu (sheet gốc hay có hàng nghìn dòng trống đã định dạng).
  const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
  function chepSheet(src, wb, ten) {
    let maxR = 0, maxC = 0;
    src.eachRow((row, r) => row.eachCell((c, ci) => { if (c.value !== null && c.value !== undefined && c.value !== '') { maxR = Math.max(maxR, r); maxC = Math.max(maxC, ci); } }));
    const gop = (src._merges ? Object.values(src._merges) : []).map(m => m.range).filter(Boolean);
    gop.forEach(g => { const [a] = g.split(':'), x = src.getCell(a); if (x.row <= maxR && x.col <= maxC) { const e = src.getCell(g.split(':')[1] || a); maxR = Math.max(maxR, e.row); maxC = Math.max(maxC, e.col); } });
    const ps = Object.assign({}, clone(src.pageSetup) || {}); delete ps.printArea; delete ps.printTitlesRow; delete ps.printTitlesColumn;
    const ws = wb.addWorksheet(ten || src.name, { views: clone(src.views) || [], pageSetup: ps, properties: clone(src.properties) || {}, headerFooter: clone(src.headerFooter) || {} });
    for (let c = 1; c <= maxC; c++) { const s = src.getColumn(c), d = ws.getColumn(c); if (s.width) d.width = s.width; if (s.hidden) d.hidden = true; }
    for (let r = 1; r <= maxR; r++) {
      const sr = src.getRow(r), dr = ws.getRow(r);
      if (sr.height) dr.height = sr.height; if (sr.hidden) dr.hidden = true;
      for (let c = 1; c <= maxC; c++) {
        const s = sr.getCell(c), d = dr.getCell(c);
        d.style = clone(s.style) || {};
        if (s.isMerged && s.master !== s) continue;
        const f = s.formula;
        d.value = f ? { formula: f, result: s.result } : clone(s.value);
      }
    }
    gop.forEach(g => { const [a, b] = g.split(':'), x = src.getCell(a), e = src.getCell(b || a); if (e.row <= maxR && e.col <= maxC && x.row <= maxR) ws.mergeCells(g); });
    return ws;
  }
  root.KPI_XUAT = { build, docSo, lyDoIn, chepSheet };
})(typeof window !== 'undefined' ? window : globalThis);
