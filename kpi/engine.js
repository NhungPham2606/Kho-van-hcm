/* ============================================================================
   Tổng hợp thưởng KPIs VP.HCM (Kế toán - Kho vận CN Hồ Chí Minh)
   Quy tắc (xác nhận với người dùng 2026-10-01):
   - Điểm ban đầu = TỔNG ĐIỂM trong file KPI con của từng nhân viên.
   - Tổng điểm trừ = ĐIỂM TRỪ trong file con + nghỉ phép (5 điểm/ngày, nửa ngày
     làm tròn lên: 2,5 ngày -> 15) + trừ khác nhập tay (kèm lý do).
   - Tổng còn lại = ban đầu - tổng trừ; % = còn lại / 1000.
   - Xếp loại: < 850 D; 850–900 C; 901–950 B; > 950 A (như công thức file tổng hợp).
   - Mức thưởng: KV bắt đầu bằng "KT" hoặc "ADETC" -> bảng Kế toán, còn lại -> bảng
     Kho - Giao hàng - Lái xe. Không nộp KPIs -> D, 0đ.
   - Thử việc tháng đầu (TV1): không thưởng; từ tháng thứ 2 (TV2) thưởng bình thường.
   - Nghỉ thai sản (ts trên danh sách NV, chép sang các kỳ sau): tháng nào nằm trong khoảng
     từ ngày – đến ngày (đến ngày bỏ trống = chưa đi làm lại) thì không thưởng, không tính "chưa nộp".
   ============================================================================ */
(function (root) {
  'use strict';
  const RULES = {
    diemPhepMoiNgay: 5,
    phepKhongTru: 1.5,                    // nghỉ phép <= 1,5 ngày: không trừ; từ 2 ngày: trừ mọi ngày
    nguong: { C: 850, B: 901, A: 951 },  // điểm còn lại >= ngưỡng
    mucKho: { A: 1000000, B: 800000, C: 600000, D: 0 },
    mucKeToan: { A: 900000, B: 700000, C: 500000, D: 0 },
    keToanKV: ['KT', 'ADETC'],
  };
  const norm = s => String(s ?? '').trim();
  const normMa = s => String(s ?? '').replace(/\s+/g, '').replace(/^'/, '');
  const num = v => (typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.')) || 0);

  // ---- file tổng hợp tháng trước -> danh sách nhân viên theo nhóm
  function parseRoster(XLSX, wb) {
    const name = wb.SheetNames.find(n => /vp\.?hcm/i.test(n)) || wb.SheetNames[0];
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null });
    let hr = aoa.findIndex(r => r && r.some(v => norm(v).toLowerCase() === 'mã nv'));
    if (hr < 0) throw new Error('Không tìm thấy dòng tiêu đề "Mã NV" trong file tổng hợp.');
    const H = aoa[hr].map(v => norm(v).toLowerCase().replace(/\s+/g, ' '));
    const c = k => H.findIndex(h => h.startsWith(k));
    const C = { ma: c('mã nv'), ten: c('họ và tên'), gc: c('ghi chú'), kv: c('kv') };
    const list = []; let group = '';
    for (let i = hr + 1; i < aoa.length; i++) {
      const r = aoa[i] || [];
      const a = norm(r[0]);
      if (/^tổng cộng/i.test(a)) break;
      const ma = normMa(r[C.ma]);
      if (!ma && a && !norm(r[C.ten])) { group = a; continue; }
      if (!ma) continue;
      // Ghi chú: "TV1" = thử việc tháng đầu (không thưởng), "TV" / "TV2" = thử việc từ tháng 2, còn lại CT.
      // TV1 hay bị chép nguyên từ file tháng trước -> đánh dấu kiemTV để trang đối chiếu với kỳ trước / ngày nhận việc (doiChieuTV)
      const gc = norm(r[C.gc]).toUpperCase().replace(/[\s.\-_]/g, '');
      const e = { ma, ten: norm(r[C.ten]), group, kv: norm(r[C.kv]).toUpperCase(), loai: /^TV0?1$/.test(gc) ? 'TV1' : /^TV/.test(gc) ? 'TV2' : 'CT' };
      if (e.loai === 'TV1') e.kiemTV = true;
      list.push(e);
    }
    if (!list.length) throw new Error('Không đọc được nhân viên nào từ file tổng hợp.');
    const m = (aoa.slice(0, hr).map(r => (r || []).map(norm).join(' ')).join(' ').match(/tháng\s*(\d{1,2})\s*năm\s*(\d{4})/i));
    return { list, thang: m ? +m[1] : null, nam: m ? +m[2] : null };
  }

  // ---- file KPI con của 1 nhân viên. Nhiều mẫu khác nhau:
  //   mã: "MNV: 015257" | "Mã NV: 016302" | ô "Mã NV" + ô số bên cạnh; không có mã -> khớp theo tên
  //   tên: "TÊN NV:" | "TÊN NHÂN VIÊN :" | "Họ và tên:" | "HỌ TÊN:" | "NVKT:" | ô tên đứng trước ô "Mã NV"
  //   tổng: "TỔNG ĐIỂM" | "Tổng điểm KPIs" | "TỔNG CỘNG ĐIỂM:" (lấy số cuối) | dự phòng "TỔNG"/"Tổng cộng" (số cuối = KPI đạt)
  //   trừ: "ĐIỂM TRỪ" (+ lý do ở ô chữ phía sau nếu có)
  const LBL = s => norm(s).toUpperCase().replace(/[\s:]+/g, '');
  const RE_TONG = /^TỔNG(CỘNG)?ĐIỂM(KPIS?)?$/, RE_TONG2 = /^TỔNG(CỘNG)?$/, RE_TRU = /^(TỔNG)?ĐIỂMTRỪ$/;
  const isNum = v => v !== null && v !== '' && String(v).trim() !== '' && !isNaN(num(v));
  function sheetInfo(XLSX, ws) {
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const hi = aoa.findIndex(r => r && r.some(v => norm(v).toLowerCase() === 'nhóm việc'));
    const find = re => {
      for (let i = Math.max(hi, 0); i < aoa.length; i++) {
        const r = aoa[i] || [], j = r.findIndex(v => re.test(LBL(v)));
        if (j >= 0) return { r, j };
      }
      return null;
    };
    const hit = find(RE_TONG) || find(RE_TONG2);
    return { aoa, hi, hit };
  }
  function parseKpiFile(XLSX, wb, fileName) {
    // chọn sheet có bảng "Nhóm việc" + dòng tổng; ưu tiên tên sheet KPI / Kết quả
    const order = wb.SheetNames.slice().sort((a, b) => (/kpi|kết quả/i.test(b) && !/chi tiết/i.test(b)) - (/kpi|kết quả/i.test(a) && !/chi tiết/i.test(a)));
    let S = null;
    for (const n of order) { const s = sheetInfo(XLSX, wb.Sheets[n]); if (s.hi >= 0 && s.hit) { S = s; break; } if (!S && s.hit) S = s; }
    if (!S) throw new Error('không thấy dòng "TỔNG ĐIỂM"');
    const { aoa, hi, hit } = S;
    const head = aoa.slice(0, hi >= 0 ? hi : 8);
    const all = head.map(r => (r || []).map(norm).filter(Boolean).join(' | ')).join(' ~ ');
    let ma = '';
    const mMa = all.match(/(?:MNV|MÃ\s*NV)\s*:?\s*\|?\s*([0-9][0-9 ]{3,})/i);
    if (mMa) ma = normMa(mMa[1]);
    let ten = '';
    const mTen = all.match(/(?:TÊN\s*(?:NV|NHÂN\s*VIÊN)|HỌ\s*(?:VÀ\s*)?TÊN|NVKT)\s*:\s*(.+?)(?=\s*(?:-|\||~|MÃ\s*NV|MNV|NHÂN\s*VIÊN|$))/i);
    if (mTen) ten = norm(mTen[1]);
    if (!ten) { // mẫu "Tên | Mã NV | 0123 | Kho"
      const r = head.find(r => r && r.some(v => /^mã\s*nv:?$/i.test(norm(v))));
      if (r) ten = norm(r.find(v => norm(v) && !/^mã\s*nv:?$/i.test(norm(v))));
    }
    const mKy = all.match(/THÁNG\s*(\d{1,2})\s*(?:[\/.-]|NĂM)\s*(\d{4})/i);
    const ns = hit.r.slice(hit.j + 1).filter(isNum).map(num);
    const tong = ns.length ? ns[ns.length - 1] : 0;
    let tru = 0, truLyDo = '';
    for (let i = Math.max(hi, 0); i < aoa.length; i++) {
      const r = aoa[i] || [], j = r.findIndex(v => RE_TRU.test(LBL(v)));
      if (j < 0) continue;
      const k = r.findIndex((v, x) => x > j && isNum(v));
      if (k >= 0) { tru = num(r[k]); truLyDo = norm(r.slice(k + 1).find(v => norm(v) && !isNum(v))); }
      break;
    }
    const nhom = [];
    if (hi >= 0) {
      const H = aoa[hi].map(v => norm(v).toLowerCase());
      const ci = k => H.indexOf(k);
      for (let i = hi + 1; i < aoa.length; i++) {
        const r = aoa[i] || []; const nv = norm(r[ci('nhóm việc')]);
        if (!nv || /tổng|điểm trừ/i.test(nv + ' ' + norm(r[ci('stt')]))) break;
        nhom.push({ ten: nv, dich: num(r[ci('kpi đích')]), toiDa: num(r[ci('kpi tối đa')]), dat: num(r[ci('kpi đạt')]), chiTiet: norm(r[ci('chi tiết')] ?? r[ci('ghi chú')]) });
      }
    }
    return { fileName, ma, ten, thang: mKy ? +mKy[1] : null, nam: mKy ? +mKy[2] : null, tongDiem: tong, truFile: tru, truLyDo, nhom };
  }

  // so khớp tên: bỏ dấu, chữ thường (Thuỳ = Thùy)
  const nameKey = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  // file -> nhân viên: theo Mã NV; không có/sai mã thì theo họ tên trong file; cuối cùng theo họ tên nằm trong tên file
  function matchFile(roster, f) {
    const byMa = f.ma && roster.find(e => e.ma === f.ma);
    if (byMa) return byMa;
    const k = nameKey(f.ten);
    const byTen = k && roster.find(e => nameKey(e.ten) === k);
    if (byTen) return byTen;
    const fn = ' ' + nameKey(f.fileName) + ' ';
    const hits = roster.filter(e => nameKey(e.ten) && fn.includes(' ' + nameKey(e.ten) + ' '));
    return hits.length === 1 ? hits[0] : null;
  }

  // dòng "Tổng cộng" đọc từ ảnh: cơ sở, trần, thực hiện, tỷ lệ %, [thưởng/phạt], Điểm KPI.
  // ok = tỷ lệ % khớp thực hiện/cơ sở và Điểm KPI = thực hiện + thưởng/phạt (bắt số đọc sai)
  function tongOcr(raw) {
    const m = String(raw || '').match(/T\S{1,3}ng\s*c\S{1,2}ng([^\n]*)/i);
    const tk = m ? (m[1].match(/[-+]?\d[\d.,]*%?/g) || []) : [];
    const so = x => Number(x.replace(/^[-+]|%$/g, '').replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'));
    const khongPct = tk.filter(x => !x.endsWith('%')); // có file dòng Tổng cộng kết thúc ở cột tỷ lệ %
    if (!khongPct.length) return null;
    const diem = so(khongPct[khongPct.length - 1]);
    if (isNaN(diem)) return null;
    const iPct = tk.findIndex(x => x.endsWith('%')), sau = iPct >= 0 ? tk.slice(iPct + 1) : [];
    if (iPct === 3 && sau.length <= 2) {
      const coSo = so(tk[0]), thucHien = so(tk[2]), thuong = sau.length === 2 ? so(sau[0]) : 0;
      if (coSo > 0 && Math.abs(thucHien / coSo * 100 - so(tk[3])) < 0.06) {
        // dấu trừ của thưởng/phạt hay bị đọc sót nên nhận cả hai dấu
        if (diem === thucHien + thuong || diem === thucHien - thuong) return { diem, ok: true };
        // "thực hiện" đã khớp tỷ lệ %, số Điểm KPI bị đọc sai (vd 1031 -> 103): lấy "thực hiện" nhưng vẫn báo đối chiếu
        if (sau.length < 2) return { diem: thucHien, ok: false };
      }
    }
    return { diem, ok: false };
  }

  // ---- file KPI dạng PDF (Kế toán, in từ hệ thống "Báo cáo công việc — OKR · KPI · AI")
  //   "Họ tên người lập: Trần Thị Mỹ Liễu (011193 - Chi nhánh HCM)", "Kỳ báo cáo: Tháng 8/2026",
  //   dòng "Tổng cộng 1000 1045 1037 103.7% 1037" -> số cuối = Điểm KPI (đã gồm điểm thưởng/phạt từng đầu việc)
  //   ocr = true: chữ được nhận dạng từ ảnh (PDF không có lớp chữ) -> chấp nhận sai dấu, đối chiếu chéo số trên dòng Tổng cộng
  function parsePdfText(text, fileName, ocr) {
    const t = String(text || '').replace(/\s+/g, ' ');
    let mMa = t.match(/người lập\s*:\s*(.+?)\s*\(\s*([0-9 ]{4,}?)\s*-/i) || (ocr && t.match(/:\s*([^:()]{3,60}?)\s*\(\s*([0-9 ]{5,8}?)\s*[-–—]/));
    if (!mMa) {
      // mẫu không ghi Mã NV (vd "Nhân viên: Lê Thị Kiều Trâm · Văn phòng Khánh Hòa"): lấy họ tên, mã lấy từ tên file nếu có,
      // còn không thì trang khớp theo họ tên trong danh sách tổng hợp
      const mNv = t.match(/(?:Nhân viên|Họ và tên|Họ tên)\s*:\s*([^·•|:()\d]{3,60}?)\s*(?:[·•|(]|Văn phòng|Chi nhánh|Bộ phận|Phòng|Trạng thái|Kỳ|$)/i);
      if (!mNv) throw new Error('không thấy họ tên ("Họ tên người lập: …" hoặc "Nhân viên: …")');
      const mF = String(fileName || '').match(/m[aã]\s*(?:nv|nhân viên)\s*[:.\-]?\s*(\d{5,6})/i) || String(fileName || '').match(/(?:^|\D)(0\d{5})(?!\d)/);
      mMa = [null, mNv[1], mF ? mF[1] : ''];
    }
    // file KẾ HOẠCH OKR (chỉ có KPI cơ sở / tối đa, chưa có kết quả thực hiện) -> không lấy điểm, báo rõ
    const tc = (t.match(/Tổng\s*cộng((?:\s+[-+—]?[\d.,]*%?)+)/i) || [])[1] || '';
    const soTC = tc.trim().split(/\s+/).filter(x => /^[\d.,]+%?$/.test(x));
    if (/KẾHOẠCHOKR/i.test(t.replace(/\s+/g, '')) && soTC.length <= 2 && !soTC.some(x => x.endsWith('%'))) {
      const err = new Error(`là file KẾ HOẠCH OKR của ${norm(mMa[1])}${mMa[2] ? ' (' + normMa(mMa[2]) + ')' : ''} — chỉ có KPI cơ sở ${soTC[0] || '?'} / tối đa ${soTC[1] || '?'}, chưa có điểm thực hiện. Cần file "Báo cáo công việc" (có cột Thực hiện, Điểm KPI) như các tháng trước.`);
      err.keHoach = true; throw err;
    }
    const mKy = t.match(/Kỳ(?: báo cáo)?\s*:\s*Tháng\s*(\d{1,2})\s*\/\s*(\d{4})/i) || (ocr && t.match(/Tháng\s*(\d{1,2})\s*\/\s*(\d{4})/i));
    if (ocr) {
      const tong = tongOcr(text);
      if (!tong) throw new Error('không đọc được dòng "Tổng cộng"');
      return { fileName, ma: normMa(mMa[2]), ten: norm(mMa[1]), thang: mKy ? +mKy[1] : null, nam: mKy ? +mKy[2] : null,
        tongDiem: tong.diem, truFile: 0, nhom: [], loaiFile: 'pdf', ocr: true, ocrOk: tong.ok };
    }
    const mTong = t.match(/Tổng\s*cộng((?:\s+[-+—]?[\d.,]*%?)+)/i);
    if (!mTong) throw new Error('không thấy dòng "Tổng cộng"');
    const nums = mTong[1].trim().split(/\s+/).filter(x => /^[\d.,]+$/.test(x)).map(x => Number(x.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
    if (!nums.length) throw new Error('dòng "Tổng cộng" không có số');
    return { fileName, ma: normMa(mMa[2]), ten: norm(mMa[1]), thang: mKy ? +mKy[1] : null, nam: mKy ? +mKy[2] : null,
      tongDiem: nums[nums.length - 1], truFile: 0, nhom: [], loaiFile: 'pdf' };
  }

  const isKeToan = kv => RULES.keToanKV.some(p => String(kv || '').toUpperCase().startsWith(p));
  const truPhep = ngay => { const n = num(ngay); return n <= RULES.phepKhongTru + 1e-9 ? 0 : Math.ceil(n - 1e-9) * RULES.diemPhepMoiNgay; };
  function xepLoai(diem) {
    const n = RULES.nguong;
    return diem >= n.A ? 'A' : diem >= n.B ? 'B' : diem >= n.C ? 'C' : 'D';
  }

  // nghỉ thai sản có rơi vào kỳ "YYYY-MM" không (ngày dạng YYYY-MM-DD)
  function tsTrongKy(ts, ky) {
    if (!ts || !ts.on) return false;
    if (!/^\d{4}-\d{2}$/.test(ky || '')) return true;
    const dau = ky + '-01', cuoi = ky + '-31';
    if (ts.tu && ts.tu > cuoi) return false;   // chưa bắt đầu nghỉ
    if (ts.den && ts.den < dau) return false;  // đã đi làm lại trước kỳ này
    return true;
  }
  const ngayVN = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';

  // roster + files + inputs -> bảng kết quả
  // phepCC: { maNV: { so, ngay } } lấy từ bảng chấm công cùng tháng; số nhập tay (inputs.phep) được ưu tiên
  // ---- danh sách ĐI MUỘN (ảnh chụp bảng -> chữ nhận dạng, hoặc file Excel) -> [{ma, raw, ten, bp, ngay, gio, diem, diemDoan}]
  const pad2 = n => String(n).padStart(2, '0');
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const DIEM_DI_MUON = 50; // khi không đọc được điểm trên dòng (mẫu tháng 11/2026: 50 điểm / lần)
  // ky ("YYYY-MM", tuỳ chọn): ảnh đọc sai năm (2028) mà đúng tháng của kỳ -> lấy năm của kỳ
  function parseDiMuonText(text, ky) {
    const out = [], seen = {};
    String(text || '').split(/\r?\n/).forEach(line => {
      const mMa = line.match(/(?:^|\D)(0\d{5})(?!\d)/); if (!mMa) return;
      const mD = line.match(/(20\d{2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})/); if (!mD || mD.index < mMa.index) return;
      let ngay = `${mD[1]}-${pad2(mD[2])}-${pad2(mD[3])}`, kiem = [];
      if (/^\d{4}-\d{2}$/.test(ky || '') && ngay.slice(0, 7) !== ky && +mD[2] === +ky.slice(5)) { ngay = ky + ngay.slice(7); kiem.push(`năm đọc được ${mD[1]}`); }
      if (+mD[3] < 1 || +mD[3] > 31 || +mD[2] < 1 || +mD[2] > 12) return;
      const sau = line.slice(mD.index + mD[0].length);
      const mG = sau.match(/^\s*(\d{1,2})\s*[:.]?\s*(\d{2})(?:\s*[:.]?\s*(\d{2}))?/);
      const gio = mG ? `${pad2(mG[1])}:${mG[2]}${mG[3] ? ':' + mG[3] : ''}` : '';
      const mDiem = fold(mG ? sau.slice(mG[0].length) : sau).match(/(\d{1,3})\s*d/);
      const diem = mDiem && +mDiem[1] > 0 && +mDiem[1] <= 500 ? +mDiem[1] : null;
      const raw = line.slice(mMa.index + mMa[0].length, mD.index).replace(/\s*HCM\s*-.*$/i, '').replace(/^[^\p{L}]+/u, '').replace(/[^\p{L}\d)]+$/u, '').trim();
      const key = mMa[1] + '|' + ngay + '|' + gio;
      if (seen[key]) return; seen[key] = 1;
      if (!gio) kiem.push('không đọc được giờ vào');
      out.push({ ma: mMa[1], raw, ten: '', bp: '', ngay, gio, diem: diem == null ? DIEM_DI_MUON : diem, diemDoan: diem == null, kiem });
    });
    // điểm khác hẳn các dòng còn lại (vd 150 giữa toàn 50) -> đánh dấu để so lại với ảnh
    const dem = {}; out.forEach(x => { if (!x.diemDoan) dem[x.diem] = (dem[x.diem] || 0) + 1; });
    const pho = Object.keys(dem).sort((a, b) => dem[b] - dem[a])[0];
    if (pho && dem[pho] >= 3) out.forEach(x => { if (!x.diemDoan && String(x.diem) !== pho) x.kiem.push(`điểm ${x.diem} khác các dòng khác (${pho})`); });
    out.forEach(x => { if (!x.kiem.length) delete x.kiem; });
    return out;
  }
  // gần giống nhau (0..1): so cặp ký tự liền nhau của họ tên đã bỏ dấu
  function giongTen(a, b) {
    const cap = s => { const t = nameKey(s).replace(/ /g, ''), m = {}; for (let i = 0; i < t.length - 1; i++) m[t.slice(i, i + 2)] = (m[t.slice(i, i + 2)] || 0) + 1; return m; };
    const A = cap(a), B = cap(b); let chung = 0, na = 0, nb = 0;
    Object.keys(A).forEach(k => { na += A[k]; if (B[k]) chung += Math.min(A[k], B[k]); }); Object.values(B).forEach(v => { nb += v; });
    return na + nb ? 2 * chung / (na + nb) : 0;
  }
  // mã không có trong danh sách KPIs (ảnh đọc sai 1 chữ số / mờ): dòng có đúng họ tên 1 người -> lấy mã người đó;
  // hoặc mã chỉ lệch 1 chữ số VÀ họ tên đọc được khá giống -> lấy mã đó, đánh dấu cần kiểm tra
  function ganMaDiMuon(list, roster) {
    const R = (roster || []).filter(e => e.ma && e.ten);
    (list || []).forEach(x => {
      if (R.some(e => e.ma === x.ma)) return;
      const txt = ' ' + nameKey(x.raw || x.ten) + ' ';
      let cand = R.filter(e => txt.includes(' ' + nameKey(e.ten) + ' '));
      if (cand.length !== 1) {
        const lech1 = e => e.ma.length === x.ma.length && [...e.ma].filter((c, i) => c !== x.ma[i]).length === 1;
        cand = R.filter(e => lech1(e) && giongTen(e.ten, (x.raw || x.ten).slice(0, e.ten.length + 6)) >= 0.5);
        if (cand.length === 1) (x.kiem = x.kiem || []).push('mã gần giống — kiểm tra lại');
      }
      if (cand.length === 1) { x.maDoc = x.ma; x.ma = cand[0].ma; }
    });
    return list;
  }
  // aoa = sheet_to_json(header:1) của sheet có cột "Mã NV" + "TG vào" (+ "Điểm KPI trừ")
  function parseDiMuonSheet(aoa) {
    const hr = aoa.findIndex(r => (r || []).some(v => fold(v).replace(/\s+/g, ' ').trim() === 'ma nv'));
    if (hr < 0) throw new Error('không thấy cột "Mã NV"');
    const H = aoa[hr].map(v => fold(v).replace(/\s+/g, ' ').trim());
    const c = f => H.findIndex(f);
    const C = { ma: c(h => h === 'ma nv'), ten: c(h => h === 'nhan vien' || h.startsWith('ho va ten') || h.startsWith('ho ten')), bp: c(h => h.startsWith('bo phan')),
      tg: c(h => h.startsWith('tg vao') || h.startsWith('thoi gian') || h === 'ngay'), diem: c(h => h.includes('diem') && h.includes('tru') && !h.startsWith('tong')) };
    if (C.tg < 0) throw new Error('không thấy cột "TG vào"');
    const out = [], seen = {};
    for (let i = hr + 1; i < aoa.length; i++) {
      const r = aoa[i] || []; let ma = normMa(r[C.ma]);
      if (/^\d{1,6}$/.test(ma)) ma = ma.padStart(6, '0'); else continue;
      let v = r[C.tg], ngay = '', gio = '';
      if (v instanceof Date) { ngay = `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`; gio = `${pad2(v.getHours())}:${pad2(v.getMinutes())}:${pad2(v.getSeconds())}`; }
      else if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); ngay = d.toISOString().slice(0, 10); gio = d.toISOString().slice(11, 19); }
      else { const t = parseDiMuonText(`${ma} x ${v}`)[0]; if (t) { ngay = t.ngay; gio = t.gio; } }
      if (!ngay) continue;
      const dv = C.diem >= 0 ? r[C.diem] : null, so = typeof dv === 'number' ? dv : parseInt(String(dv ?? '').replace(/\D+/g, ''), 10);
      const key = ma + '|' + ngay + '|' + gio; if (seen[key]) continue; seen[key] = 1;
      out.push({ ma, raw: '', ten: norm(C.ten >= 0 ? r[C.ten] : ''), bp: norm(C.bp >= 0 ? r[C.bp] : ''), ngay, gio, diem: so > 0 ? so : DIEM_DI_MUON, diemDoan: !(so > 0) });
    }
    return out;
  }
  // các lượt đi muộn của 1 kỳ (bỏ lượt bị bỏ tick) -> { maNV: { lan, diem, ngay: "6/11, 25/11" } }
  function gopDiMuon(ds) {
    const out = {};
    (ds || []).filter(x => !x.bo && x.ma).sort((a, b) => (a.ngay + a.gio).localeCompare(b.ngay + b.gio)).forEach(x => {
      const o = out[x.ma] || (out[x.ma] = { lan: 0, diem: 0, ds: [], ct: [] });
      const d = `${+x.ngay.slice(8, 10)}/${+x.ngay.slice(5, 7)}`;
      o.lan++; o.diem += num(x.diem); o.ds.push(d); o.ct.push(`${d}: −${num(x.diem)}`);
    });
    Object.values(out).forEach(o => { o.ngay = o.ds.join(', '); o.chiTiet = o.ct.join(', '); delete o.ds; delete o.ct; });
    return out;
  }
  // mức trừ 1 lượt "thường gặp": điểm xuất hiện nhiều nhất (từ 3 dòng trở lên), không thì mặc định 50
  function mucDiMuon(ds) {
    const dem = {}; (ds || []).forEach(x => { if (!x.bo && !x.diemDoan) dem[num(x.diem)] = (dem[num(x.diem)] || 0) + 1; });
    const pho = Object.keys(dem).sort((a, b) => dem[b] - dem[a])[0];
    return pho && dem[pho] >= 3 ? +pho : DIEM_DI_MUON;
  }
  // ảnh có 2 cột "Điểm KPI trừ" (1 lượt) và "Tổng KPI trừ" (cả người, ô gộp): khi bộ đọc lấy nhầm số tổng cho 1 dòng
  // (vd 150 = 3 lần × 50) -> trả về mức 1 lượt, đánh dấu để so lại. Chạy sau ganMaDiMuon (cần mã đúng để đếm số lần).
  function suaDiemTongDiMuon(list) {
    const muc = mucDiMuon(list), soLan = {};
    list.forEach(x => { soLan[x.ma] = (soLan[x.ma] || 0) + 1; });
    list.forEach(x => {
      const n = soLan[x.ma];
      if (x.diemDoan || n < 2 || num(x.diem) === muc || num(x.diem) !== muc * n) return;
      const cu = x.diem; x.diem = muc;
      x.kiem = (x.kiem || []).filter(v => !/^điểm \d+ khác/.test(v));
      x.kiem.push(`đọc được ${cu} = cột "Tổng KPI trừ" (${n} lần × ${muc}) → lấy ${muc} cho lượt này`);
    });
    return list;
  }

  // chèn 1 nhân viên vào cuối nhóm (bộ phận) của họ trong danh sách; chưa có nhóm thì thêm cuối danh sách
  function chenNV(R, r) {
    const last = R.map(x => x.group).lastIndexOf(r.group);
    R.splice(last >= 0 ? last + 1 : R.length, 0, r);
    return R;
  }
  // "Nhận việc 19/10/2026" | "NhẬn việc 8.04.2025" | "Nhận việc 03/09/20" (ghi chú cuối dòng bảng chấm công) -> "YYYY-MM-DD"
  function ngayNhanViec(s) {
    const m = fold(s).match(/nhan\s*viec\D{0,3}(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})/);
    if (!m || +m[1] < 1 || +m[1] > 31 || +m[2] < 1 || +m[2] > 12) return '';
    return `${m[3].length === 2 ? 2000 + +m[3] : +m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  }
  // số tháng từ tháng nhận việc ("YYYY-MM-DD") đến kỳ ("YYYY-MM"); null nếu thiếu
  const lechThang = (ky, nv) => /^\d{4}-\d{2}$/.test(ky || '') && /^\d{4}-\d{2}/.test(nv || '')
    ? (+ky.slice(0, 4) * 12 + +ky.slice(5, 7)) - (+nv.slice(0, 4) * 12 + +nv.slice(5, 7)) : null;
  // Tháng thử việc ĐẦU (TV1, không thưởng) = tháng đầu tiên nhân viên có trong bảng KPIs — theo cách người dùng làm:
  //   Thúy Quyên nhận việc 10/09 -> TV1 ở T9; Xuân Anh nhận việc 21/09, T9 chưa có trong bảng -> TV1 ở T10;
  //   Thuý An có ở T10 (TV1) -> T11 có thưởng; Kim Phượng nhận việc 19/10, T10 chưa có -> TV1 ở T11.
  // truoc: danh sách kỳ liền trước (null nếu chưa lưu kỳ đó). Không có kỳ trước thì đoán theo ngày nhận việc:
  // nhận việc tháng trước sau ngày 15 thường chưa kịp có KPIs tháng đó -> tháng này mới là tháng đầu.
  function thangDauTV(ma, ky, nv, truoc) {
    const l = lechThang(ky, nv);
    if (truoc) return truoc.some(x => x.ma === ma) ? 'TV2' : 'TV1';
    if (l === null) return null;
    return l <= 0 ? 'TV1' : l === 1 ? (+nv.slice(8, 10) > 15 ? 'TV1' : 'TV2') : 'TV2';
  }
  // Đối chiếu Loại thử việc của danh sách 1 kỳ (sửa trên chính các dòng, trả về các dòng đã đổi):
  //   - ngày nhận việc: nhập tay (nhanViecTay) > ghi chú "Nhận việc …" trên chấm công; chỉ lưu cho người thử việc (ghi vào Lý do)
  //   - dòng file tổng hợp ghi TV1 (kiemTV): đã có trong bảng kỳ trước -> TV2 (TV1 chép nhầm từ tháng trước), không -> giữ TV1.
  //     Đổi thì ghi tvSua {cu, moi} để trang báo cho người dùng.
  // cc: [{ma, ghiChu}] hoặc null (chưa có chấm công tháng này); truoc: danh sách kỳ liền trước hoặc null.
  function doiChieuTV(roster, cc, ky, truoc) {
    const doi = [], ccMa = {};
    (cc || []).forEach(r => { if (r && r.ma) ccMa[normMa(r.ma)] = r; });
    (roster || []).forEach(e => {
      let co = false;
      if (!e.nhanViecTay && (/^TV/.test(e.loai) || e.kiemTV) && ccMa[e.ma]) {
        const nv = ngayNhanViec(ccMa[e.ma].ghiChu);
        if (nv && nv !== e.nhanViec) { e.nhanViec = nv; co = true; }
      }
      if (e.kiemTV) {
        const moi = thangDauTV(e.ma, ky, e.nhanViec, truoc);
        if (moi || cc) { // chưa có kỳ trước lẫn chấm công -> chờ, tạm giữ TV1 như file
          delete e.kiemTV; co = true;
          if (moi && moi !== e.loai) { e.tvSua = { cu: e.loai, moi, theo: truoc ? 'kyTruoc' : 'nhanViec' }; e.loai = moi; }
        }
      }
      if (co) doi.push(e);
    });
    return doi;
  }
  // Người có file KPIs trong kỳ nhưng chưa có trong danh sách (thường là nhân viên mới — file tổng hợp của người dùng chưa
  // kịp thêm) -> tự thêm để có trong bảng thưởng. Chỉ thêm khi file có Mã NV và mã đó có trong bảng chấm công cùng tháng:
  //   - Bộ phận + KV: lấy theo người trong danh sách cùng phòng ban + chức vụ trên chấm công (vd Kim Phượng "Văn phòng Cần Thơ ·
  //     Nhân viên đơn hàng" = Thuý An -> Kế Toán - Cần Thơ, KTCT); không có ai cùng chức vụ thì theo người cùng phòng ban,
  //     ưu tiên nhóm Kế toán nếu file là PDF "Báo cáo công việc" / chức vụ có chữ kế toán, đơn hàng.
  //   - Loại theo ngày "Nhận việc" trên chấm công: nhận việc trong 2 tháng gần đây -> thử việc, TV1 nếu đây là tháng đầu có
  //     trong bảng KPIs (thangDauTV); nhận việc sớm hơn hoặc không ghi ngày -> CT.
  // cc: [{ma, ten, pb, cv, ghiChu}]; bo: các mã người dùng đã xóa khỏi danh sách kỳ này -> không tự thêm lại;
  // truoc: danh sách kỳ liền trước (null nếu chưa lưu). Trả về { roster (bản mới), them: [các dòng đã thêm] }.
  function nvTuFile(roster, files, cc, ky, bo, truoc) {
    const R = (roster || []).slice(), them = [], ccMa = {};
    (cc || []).forEach(r => { if (r && r.ma) ccMa[normMa(r.ma)] = r; });
    const nk = s => fold(s).replace(/\s+/g, ' ').trim();
    (files || []).forEach(f => {
      const ma = normMa(f.ma);
      if (!/^\d{6}$/.test(ma) || (bo || []).includes(ma) || matchFile(R, f)) return;
      const c = ccMa[ma]; if (!c) return;
      const goiY = f.loaiFile === 'pdf' || /ke\s*toan|don\s*hang/.test(nk(c.cv)) ? true : null; // true = nghiêng về nhóm Kế toán
      const chon = (loc, canGoiY) => {
        const dem = {};
        R.forEach(e => { const x = ccMa[e.ma]; if (x && loc(x)) { const k = e.group + '\u0001' + e.kv; dem[k] = (dem[k] || 0) + 1; } });
        let ks = Object.keys(dem);
        const theoLoai = ks.filter(k => isKeToan(k.split('\u0001')[1]) === !!goiY);
        if (canGoiY || theoLoai.length) ks = theoLoai;
        const k = ks.sort((a, b) => dem[b] - dem[a])[0];
        return k ? k.split('\u0001') : null;
      };
      const g = chon(x => nk(x.pb) === nk(c.pb) && nk(x.cv) === nk(c.cv), false) || chon(x => nk(x.pb) === nk(c.pb), true);
      if (!g) return;
      const nv = ngayNhanViec(c.ghiChu), l = lechThang(ky, nv);
      const loai = l !== null && l <= 1 ? thangDauTV(ma, ky, nv, truoc) : 'CT';
      const ten = /[a-zà-ỹ]/.test(norm(f.ten)) ? norm(f.ten) : norm(c.ten) || norm(f.ten);
      const r = { ma, ten, group: g[0], kv: g[1], loai, tuDong: { file: f.fileName, nhanViec: nv, pb: norm(c.pb), cv: norm(c.cv).replace(/\s+/g, ' ') } };
      if (nv && loai !== 'CT') r.nhanViec = nv;
      chenNV(R, r); them.push(r);
    });
    return { roster: R, them };
  }

  const lyDoTV1 = e => `Thử việc tháng đầu${e && e.nhanViec ? ` (nhận việc ${ngayVN(e.nhanViec)})` : ''} – không tính thưởng`;
  function compute(roster, files, inputs, ky, phepCC, diMuon) {
    const byMa = {};
    (files || []).forEach(f => { const e = matchFile(roster, f); if (e) byMa[e.ma] = f; });
    return roster.map(e => {
      const f = byMa[e.ma], inp0 = (inputs || {})[e.ma] || {}, cc = (phepCC || {})[e.ma];
      const tay = inp0.phep !== undefined && inp0.phep !== '';
      const inp = tay || !cc || !cc.so ? inp0 : Object.assign({}, inp0, { phep: cc.so });
      const phepNguon = tay ? 'tay' : cc && cc.so ? 'cc' : '', phepNgay = !tay && cc ? cc.ngay : '';
      const nop = !!f;
      const tPhep = truPhep(inp.phep || 0), tKhac = num(inp.truKhac || 0), tFile = nop ? f.truFile : 0;
      const dm = (diMuon || {})[e.ma], tMuon = dm ? num(dm.diem) : 0, muonLan = dm ? dm.lan : 0, muonNgay = dm ? dm.ngay : '', muonCT = dm ? dm.chiTiet : '';
      const ban = nop ? f.tongDiem : 0, tru = tFile + tPhep + tKhac + tMuon, conLai = nop ? ban - tru : 0;
      const loai = nop ? xepLoai(conLai) : 'D';
      const bang = isKeToan(e.kv) ? RULES.mucKeToan : RULES.mucKho;
      const tv1 = e.loai === 'TV1';
      const ts = tsTrongKy(e.ts, ky);
      if (ts) {
        const tsLyDo = `Nghỉ thai sản${e.ts.tu ? ' từ ' + ngayVN(e.ts.tu) : ''}${e.ts.den ? ' đến ' + ngayVN(e.ts.den) : ''} – không tính thưởng`;
        return Object.assign({}, e, { loaiHD: e.loai, nop, ts: true, file: f ? f.fileName : '', ban, tFile, tPhep, tKhac, tMuon, muonLan, muonNgay, muonCT, tru, conLai, pct: conLai / 1000, loai: 'TS', muc: 0, thuong: 0,
          lyDo: tsLyDo, phep: inp.phep || '', truKhac: inp.truKhac || '', lyDoKhac: inp.lyDo || '' });
      }
      const muc = tv1 ? 0 : bang[loai];
      const lyDo = [!nop ? 'KHÔNG NỘP KPIS' : '', tFile ? `${f.truLyDo || 'Trừ trong file KPIs'} (-${tFile})` : '',
        tMuon ? `Đi muộn ${muonLan} lần (ngày ${muonNgay}) (-${tMuon})` : '',
        num(inp.phep) ? `Nghỉ phép ${String(num(inp.phep)).replace('.', ',')} ngày${phepNgay ? ` (${phepNgay})` : ''} (${tPhep ? '-' + tPhep : 'không trừ'})` : '',
        tKhac ? `${norm(inp.lyDo) || 'Trừ khác'} (-${tKhac})` : norm(inp.lyDo), tv1 ? lyDoTV1(e) : '']
        .filter(Boolean).join('; ');
      return Object.assign({}, e, { loaiHD: e.loai, nop, ts: false, file: f ? f.fileName : '', fileLyDo: nop ? f.truLyDo || '' : '', tv1, ban, tFile, tPhep, tKhac, tMuon, muonLan, muonNgay, muonCT, tru, conLai, pct: conLai / 1000, loai, muc, thuong: muc, lyDo, phepNguon,
        phep: inp.phep || '', truKhac: inp.truKhac || '', lyDoKhac: inp.lyDo || '' });
    });
  }

  root.KPI = { RULES, parseRoster, parseKpiFile, parsePdfText, compute, tsTrongKy, matchFile, nameKey, parseDiMuonText, parseDiMuonSheet, gopDiMuon, mucDiMuon, suaDiemTongDiMuon, ganMaDiMuon, giongTen, DIEM_DI_MUON, isKeToan, truPhep, xepLoai, normMa, nvTuFile, chenNV, ngayNhanViec, ngayVN, doiChieuTV, thangDauTV, lyDoTV1 };
})(typeof self !== 'undefined' ? self : window);
