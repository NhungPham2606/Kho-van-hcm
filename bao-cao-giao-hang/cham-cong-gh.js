// Mục "Chấm công & ghi chú" (trang Báo cáo giao hàng): thay 3 sheet "Chấm công Tm.yy", "GHI CHÚ", "MNV"
// trong file Excel tháng. Dữ liệu lưu ở kho riêng tư: cham-cong-giao-hang/<YYYY-MM>.json
//   { ky, nhanVien: [{maNV, hoTen, phongBan, chucVu, ghiChu}], chamCong: {maNV: {ngày: mã}}, ghiChu: {maNV: {ngày: mã}}, capNhat }
// Lưu xong hệ thống tự tính lại file tháng đó (không gửi mail — trừ khi mail hằng ngày đang CHỜ chấm công: file check
// đã tải lên có ngày mới mà chưa chấm công -> chấm đủ, Lưu là gửi; trạng thái ở data/da_gui_mail.json "cho_cham_cong").
// Khi tính, script Python (du_lieu_web.py) dựng lại
// đúng 3 sheet này trong file kết quả — nên hằng ngày chỉ cần tải file "Danh sách check kiện hàng".
// Tháng nào có file này thì 3 sheet trong file Excel tải lên bị bỏ qua (web là nguồn chính).
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!$('ccCard')) return;
  const B = () => window.KVH_BCGH;
  const DIR = 'cham-cong-giao-hang';
  const THU = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  const p2 = n => String(n).padStart(2, '0');
  const num = n => { const r = Math.round(n * 100) / 100; return String(r).replace('.', ','); };
  const clone = o => JSON.parse(JSON.stringify(o));

  // ------------------------------------------------------------ mã chấm công (giống hệt trọng số trong script Python)
  const W = {
    TG: { 'x': 1, 's': .5, 'c': .5, 's/p.c': .5, 'c/p.s': .5, 's/ro.c': .5, 'ro.s/c': .5, 'ct.s/c': .5, 'c/ro.s': .5 },
    P: { 'p': 1, 's/p.c': .5, 'p.s': .5, 'c/p.s': .5, 'ct.s/p.c': .5 },
    Ro: { 'ro': 1, 'ro.s': .5, 's/ro.c': .5, 'ro.s/c': .5, 'p.s/ro.c': .5, 'ro.s/p.c': .5, 'c/ro.s': .5 },
    Khac: { 'on': 1, 'on/2': .5, 'on/ro.c': .5, 'ro.s/on': .5, 'r': 1, 'r.s': .5, 'ct': 1, 'ct/2': .5, 'ct.s/p.c': .5, 'ct.s/c': .5, 'ct.s': .5, 't': 1, 't/2': .5 },
    L: { 'l': 1, 'l/2': .5 },
  };
  // hợp lệ nhưng không tính vào Tổng (giống file chấm công gốc): bù, thai sản, ốm, học
  const KHONG_TINH = new Set(['b', 'p/b', 'x/b', 'b/ro', 'ts', 'ts/2', 'ô', 'ô/2', 'ht', 'ht/2']);
  const wOf = (code, k) => W[k][String(code || '').trim().toLowerCase()] || 0;
  function trongSo(code) {
    const o = {}; let t = 0;
    for (const k of Object.keys(W)) { o[k] = wOf(code, k); t += o[k]; }
    o.tong = o.TG + o.P + o.Khac + o.L;
    o.biet = t > 0 || KHONG_TINH.has(String(code || '').trim().toLowerCase());
    return o;
  }
  const MA_CC = [
    ['X', 'Làm cả ngày'], ['S', 'Làm buổi sáng'], ['C', 'Làm buổi chiều'], ['P', 'Phép cả ngày'],
    ['S/P.c', 'Sáng làm, chiều phép'], ['C/P.s', 'Sáng phép, chiều làm'], ['P.s', 'Phép buổi sáng (chiều không làm)'],
    ['Ro', 'Nghỉ không lương cả ngày'], ['S/Ro.c', 'Sáng làm, chiều nghỉ không lương'], ['C/Ro.s', 'Sáng nghỉ không lương, chiều làm'],
    ['R', 'Việc riêng có lương'], ['L', 'Lễ'], ['CT', 'Công tác cả ngày'], ['CT.s/C', 'Sáng công tác, chiều làm'], ['On', 'On'], ['T', 'T'],
  ];
  const MA_GC = [
    ['BH', 'Bốc hàng cả ngày'], ['BH.S', 'Bốc hàng buổi sáng'], ['BH.C', 'Bốc hàng buổi chiều'],
    ['PK', 'Phụ kho đóng hàng cả ngày'], ['PK.S', 'Phụ kho buổi sáng'], ['PK.C', 'Phụ kho buổi chiều'],
    ['CT', 'Công tác cả ngày'], ['CT.S', 'Công tác buổi sáng'], ['CT.C', 'Công tác buổi chiều'],
  ];
  const gcKey = c => String(c || '').toLowerCase().replace(/[\s.\-_]+/g, '');
  const GC_BIET = new Set(['bh', 'bhs', 'bhc', 'pk', 'pks', 'pkc', 'ct', 'cts', 'ctc']);
  const gcLoai = c => { const k = gcKey(c); return !k ? null : k.startsWith('bh') ? 'BH' : k.startsWith('pk') ? 'PK' : k.startsWith('ct') ? 'CT' : null; };
  const gcPhan = c => { const k = gcKey(c); return GC_BIET.has(k) ? (k.length === 2 ? 1 : .5) : 0; };

  // ------------------------------------------------------------ trạng thái
  let loaded = false, kys = [], ky = null, sha = null, goc = null, cur = null, tab = 'cham';
  let thangMoi = false;    // tháng chưa có trên hệ thống (lưu lần đầu sẽ tạo)
  let daGui = {};          // data/da_gui_mail.json: {du_lieu_den: ngày cuối đã vào mail hằng ngày, cho_cham_cong?: {...}}
  let coDon = {};          // {fold(tên): {ngày: số lần trả check}} từ file dữ liệu tháng (để nhắc ngày quên chấm)
  let tenTrongFile = {};   // {fold(tên): tên gốc} người giao hàng trong file
  let fileThang = null;
  let sel = null;          // {bang, ma, d}
  let cuonToi = null;      // tháng đã tự cuộn bảng tới ngày gần nhất

  const soNgay = k => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  const thuCua = (k, d) => { const [y, m] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const kyText = k => { const [y, m] = k.split('-'); return `Tháng ${+m}/${y}`; };
  const homNay = () => { const d = new Date(); return { k: `${d.getFullYear()}-${p2(d.getMonth() + 1)}`, d: d.getDate() }; };
  const homQua = () => { const d = new Date(Date.now() - 864e5); return { k: `${d.getFullYear()}-${p2(d.getMonth() + 1)}`, d: d.getDate() }; };
  const khoa = n => String(n.maNV || '').trim() || 'ten:' + String(n.hoTen || '').trim();
  const dirty = () => !!(goc && cur && (thangMoi || JSON.stringify(goc) !== JSON.stringify(cur)));
  function msg(html, kind) { B().setStatus($('ccStatus'), html, kind); }

  // ------------------------------------------------------------ đọc / ghi kho
  async function getJson(path) {
    try {
      const meta = await B().gh(`/contents/${path}?ref=main&t=${Date.now()}`);
      const text = new TextDecoder().decode(Uint8Array.from(atob(meta.content.replace(/\n/g, '')), c => c.charCodeAt(0)));
      return { data: JSON.parse(text), sha: meta.sha };
    } catch (e) { if (e.status === 404) return { data: null, sha: null }; throw e; }
  }
  async function loadDaGui() {
    try { daGui = (await getJson('data/da_gui_mail.json')).data || {}; } catch (e) { daGui = {}; }
    return daGui;
  }
  // ngày d của tháng k chưa vào mail hằng ngày nào (mail lần tới sẽ có) — mail bỏ qua hôm nay (chưa đủ ngày)
  function chuaGuiMail(k, d, den = daGui.du_lieu_den) {
    return `${k}-${p2(d)}` > String(den || '') && !tuHomNay(k, d);
  }
  // hôm nay trở đi: chưa vào mail, thường mai mới chấm công -> không nhắc
  function tuHomNay(k, d) { const hn = homNay(); return `${k}-${p2(d)}` >= `${hn.k}-${p2(hn.d)}`; }
  // ai có trả check mà chưa chấm công: moi = ngày mail đang chờ, cu = ngày đã gửi mail (không được đánh giá)
  function thieuChamCong() {
    const moi = [], cu = [];
    for (const nv of cur.nhanVien) {
      const cd = coDon[fold(nv.hoTen)] || {}, row = cur.chamCong[khoa(nv)] || {};
      for (const d of Object.keys(cd).sort((a, b) => a - b)) if (!row[d] && !tuHomNay(ky, d)) (chuaGuiMail(ky, d) ? moi : cu).push(`${nv.hoTen.split(' ').pop()} ${p2(d)}`);
    }
    return { moi, cu };
  }
  const coSoLieuChuaGui = () => Object.values(coDon).some(o => Object.keys(o).some(d => chuaGuiMail(ky, d)));
  const ngayVN = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
  async function listKy() {
    try {
      const items = await B().gh(`/contents/${DIR}?ref=main&t=${Date.now()}`);
      return items.filter(i => /^\d{4}-\d{2}\.json$/.test(i.name)).map(i => i.name.slice(0, 7)).sort();
    } catch (e) { if (e.status === 404) return []; throw e; }
  }
  function chuanHoa(d, k) {
    d = d || {};
    return {
      ky: k, nhanVien: (d.nhanVien || []).map(n => ({ maNV: String(n.maNV || '').trim(), hoTen: String(n.hoTen || '').trim(), phongBan: n.phongBan || '', chucVu: n.chucVu || '', ghiChu: n.ghiChu || '' })),
      chamCong: d.chamCong || {}, ghiChu: d.ghiChu || {}, capNhat: d.capNhat || '', nguoiSua: d.nguoiSua || '',
    };
  }

  async function load(k) {
    if (dirty() && !confirm('Có thay đổi chưa lưu — bỏ đi và tải tháng khác?')) { $('ccKy').value = ky; return; }
    msg('Đang tải…');
    try {
      kys = await listKy();
      const now = homNay().k;
      if (!k) k = kys.includes(now) ? now : (kys[kys.length - 1] || now);
      ky = k;
      const [r] = await Promise.all([getJson(`${DIR}/${k}.json`), loadDaGui()]);
      sha = r.sha;
      thangMoi = !r.data;
      if (r.data) goc = chuanHoa(r.data, k);
      else {
        // tháng chưa có: lấy danh sách NV của tháng gần nhất trước đó
        const truoc = kys.filter(x => x < k).pop() || kys[kys.length - 1];
        const t = truoc ? (await getJson(`${DIR}/${truoc}.json`)).data : null;
        goc = chuanHoa({ nhanVien: t ? t.nhanVien : [] }, k);
      }
      cur = clone(goc); sel = null;
      loaded = true;
      fillKy();
      render();
      msg(r.data ? '' : `${kyText(k)} chưa có trên hệ thống — đã lấy sẵn danh sách nhân viên ${kys.length ? 'tháng trước' : ''}. Chấm công rồi bấm <b>Lưu</b> để tạo tháng.`, r.data ? '' : 'good');
      loadCoDon(k);
    } catch (e) {
      msg('Không tải được: ' + esc(e.message), 'bad');
    }
  }
  function fillKy() {
    const all = new Set(kys); if (ky) all.add(ky);
    const list = [...all].sort().reverse();
    $('ccKy').innerHTML = list.map(k => `<option value="${k}">${kyText(k)}${kys.includes(k) ? '' : ' (chưa lưu)'}</option>`).join('');
    $('ccKy').value = ky;
  }

  // ------------------------------------------------------------ ngày có trả check trong file tháng (nhắc quên chấm công)
  function toSec(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Math.round((v - 25569) * 86400);
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/);
    if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) / 1000;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
    if (m) return Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5]) / 1000;
    return null;
  }
  function timFileThang(k) {
    const [y, m] = k.split('-').map(Number);
    const hop = (B().files || []).filter(f => { const a = fold(f.name).match(/thang\s*0?(\d{1,2})\D{0,3}(\d{4})/); return a && +a[1] === m && +a[2] === y; });
    return hop.length ? (hop.find(f => f.name === B().latestName) || hop[hop.length - 1]).name : null;
  }
  // dữ liệu check -> {fold(tên): {ngày: n}} của tháng k; dùng chung cho trang tải file
  function demTraCheck(rows, k) {
    const H = (rows[0] || []).map(fold);
    const at = n => { let i = H.indexOf(n); if (i < 0) i = H.findIndex(h => h.includes(n)); return i; };
    const cG = at('nguoi giao hang'), cT = at('thoi gian tra check');
    const out = {}, ten = {};
    if (cG < 0 || cT < 0) return { out, ten };
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i]; if (!r) continue;
      const s = toSec(r[cT]); if (s === null) continue;
      const day = new Date(s * 1000).toISOString().slice(0, 10);
      if (day.slice(0, 7) !== k) continue;
      const nm = String(r[cG] || '').trim(); if (!nm) continue;
      const f = fold(nm); ten[f] = nm;
      const d = +day.slice(8, 10);
      (out[f] = out[f] || {})[d] = ((out[f] || {})[d] || 0) + 1;
    }
    return { out, ten };
  }
  function sheetCheck(wb) {
    for (const n of wb.SheetNames) {
      const h = (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false, sheetRows: 1 })[0] || []).map(fold);
      if (h.some(x => x.includes('ma cac don hang')) && h.some(x => x.includes('thoi gian tra check'))) return n;
    }
    return null;
  }
  async function loadCoDon(k) {
    coDon = {}; tenTrongFile = {};
    fileThang = timFileThang(k);
    if (!fileThang) { $('ccFileInfo').textContent = 'Chưa có file dữ liệu check của tháng này.'; render(); return; }
    $('ccFileInfo').textContent = `Đang đọc ngày giao hàng từ ${fileThang}…`;
    try {
      const buf = await (await B().getRaw(B().pathOf(fileThang))).arrayBuffer();
      if (k !== ky) return;
      const head = XLSX.read(buf, { type: 'array', sheetRows: 2 });
      const cn = sheetCheck(head);
      if (!cn) { $('ccFileInfo').textContent = ''; return; }
      const wb = XLSX.read(buf, { type: 'array', sheets: [cn] });
      const r = demTraCheck(XLSX.utils.sheet_to_json(wb.Sheets[cn], { header: 1, raw: true, defval: null }), k);
      if (k !== ky) return;
      coDon = r.out; tenTrongFile = r.ten;
      const last = Math.max(0, ...Object.values(coDon).flatMap(o => Object.keys(o).map(Number)));
      $('ccFileInfo').innerHTML = last ? `Chấm xanh nhỏ = ngày người đó có trả check trong file <b>${esc(fileThang)}</b> (dữ liệu đến ${p2(last)}/${k.slice(5)}).` : '';
      render();
    } catch (e) { $('ccFileInfo').textContent = ''; }
  }

  // ------------------------------------------------------------ vẽ bảng
  function render() {
    if (!cur) return;
    const ro = B().readOnly;
    document.querySelectorAll('#ccCard .cc-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('ccPaneGrid').hidden = tab === 'nv';
    $('ccPaneNv').hidden = tab !== 'nv';
    $('ccSave').disabled = !dirty() || ro;
    $('ccUndo').hidden = !dirty();
    $('ccDirty').textContent = dirty() ? 'Có thay đổi chưa lưu' : (cur.capNhat ? `Lưu lần cuối: ${cur.capNhat}` : '');
    $('ccInfo').textContent = `${cur.nhanVien.length} nhân viên`;
    if (tab === 'nv') renderNv(); else renderGrid();
    renderCanhBao();
  }

  function renderGrid() {
    const bang = tab === 'cham' ? 'chamCong' : 'ghiChu';
    const n = soNgay(ky), hn = homNay(), hq = homQua();
    const ro = B().readOnly;
    $('ccLegend').innerHTML = tab === 'cham'
      ? 'Bấm 1 ô để chọn mã, hoặc chọn ô rồi gõ phím: <kbd>X</kbd> <kbd>S</kbd> <kbd>C</kbd> <kbd>P</kbd>, <kbd>Del</kbd> để xoá, mũi tên để di chuyển. Bấm <b>số ngày</b> ở tiêu đề để chấm cả cột. Ô đỏ = mã không được tính công / phép.'
      : 'Mã việc đặc biệt: <b>BH</b> bốc hàng, <b>PK</b> phụ kho đóng hàng, <b>CT</b> công tác — cả ngày 100%; thêm <b>.S</b> / <b>.C</b> = chỉ buổi sáng / chiều (buổi đó 100%, buổi còn lại tính định mức nửa ngày).';
    $('ccQuick').hidden = tab !== 'cham' || ro;
    if (tab === 'cham') {
      const k = hq.k === ky ? hq.d : null;
      $('ccQuickHq').hidden = !k;
      if (k) $('ccQuickHq').textContent = `✓ Chấm đủ hôm qua (${THU[thuCua(ky, k)]} ${p2(k)}/${ky.slice(5)})`;
    }
    const days = Array.from({ length: n }, (_, i) => i + 1);
    const cls = d => { const w = thuCua(ky, d); return (w === 0 ? ' cn' : w === 6 ? ' t7' : '') + (hn.k === ky && hn.d === d ? ' nay' : ''); };
    let h = '<thead><tr><th class="cc-ten" rowspan="2">Họ và tên</th>' + days.map(d => `<th class="cc-thu${cls(d)}">${THU[thuCua(ky, d)]}</th>`).join('')
      + (tab === 'cham' ? '<th rowspan="2" title="Công + phép + lễ + công tác (giống cột Tổng trong chấm công)">Tổng</th><th rowspan="2">Phép</th><th rowspan="2">Ro</th>'
        : '<th rowspan="2">BH</th><th rowspan="2">CT</th><th rowspan="2">PK</th>') + '</tr><tr>'
      + days.map(d => `<th class="cc-ngay${cls(d)}${ro ? '' : ' bam'}" data-cot="${d}" title="${ro ? '' : 'Chấm cả ngày ' + p2(d)}">${p2(d)}</th>`).join('') + '</tr></thead><tbody>';
    if (!cur.nhanVien.length) h += `<tr><td colspan="${n + 4}" class="note" style="text-align:center;padding:18px">Chưa có nhân viên — thêm ở thẻ <b>Nhân viên (MNV)</b>.</td></tr>`;
    for (const nv of cur.nhanVien) {
      const ma = khoa(nv), row = cur[bang][ma] || {}, cd = coDon[fold(nv.hoTen)] || {};
      let tong = { tong: 0, P: 0, Ro: 0 }, g = { BH: 0, CT: 0, PK: 0 };
      h += `<tr><th class="cc-ten" title="${esc(nv.maNV)}">${esc(nv.hoTen)}<small>${esc(nv.maNV)}</small></th>`;
      for (const d of days) {
        const v = row[d] || '';
        let c = 'cc-o' + cls(d), tip = '';
        if (tab === 'cham') {
          const w = trongSo(v);
          tong.tong += w.tong; tong.P += w.P; tong.Ro += w.Ro;
          if (v && !w.biet) { c += ' sai'; tip = `Mã "${v}" không được tính công / phép trong báo cáo — dùng mã chuẩn (vd C/P.s = sáng phép, chiều làm)`; }
          if (!v && cd[d] && !tuHomNay(ky, d)) { c += ' quen'; tip = `Có ${cd[d]} lần trả check ngày ${p2(d)} nhưng chưa chấm công — ` + (chuaGuiMail(ky, d) ? 'mail hằng ngày đang chờ ngày này' : 'ngày này sẽ không được đánh giá'); }
        } else {
          const l = gcLoai(v); if (l) g[l] += gcPhan(v);
          if (v && !GC_BIET.has(gcKey(v))) { c += ' sai'; tip = `Mã "${v}" không có trong danh sách mã GHI CHÚ — hệ thống sẽ bỏ qua`; }
        }
        if (cd[d]) c += ' don';
        if (sel && sel.bang === bang && sel.ma === ma && sel.d === d) c += ' sel';
        h += `<td class="${c}" data-ma="${esc(ma)}" data-d="${d}" tabindex="0"${tip ? ` title="${esc(tip)}"` : ''}>${esc(v)}</td>`;
      }
      h += tab === 'cham' ? `<td class="cc-t">${num(tong.tong)}</td><td class="cc-t">${num(tong.P)}</td><td class="cc-t">${num(tong.Ro)}</td>`
        : `<td class="cc-t">${num(g.BH)}</td><td class="cc-t">${num(g.CT)}</td><td class="cc-t">${num(g.PK)}</td>`;
      h += '</tr>';
    }
    $('ccGrid').innerHTML = h + '</tbody>';
    // lần đầu mở tháng: cuộn tới mấy ngày gần nhất (hôm qua / hôm nay) để khỏi kéo ngang
    if (cuonToi !== ky) {
      cuonToi = ky;
      const d0 = hq.k === ky ? hq.d : hn.k === ky ? hn.d : null;
      const wrap = $('ccGrid').parentElement, th = d0 && $('ccGrid').querySelector(`th.cc-ngay[data-cot="${d0}"]`), ten = $('ccGrid').querySelector('th.cc-ten');
      if (th && ten) wrap.scrollLeft = Math.max(0, th.offsetLeft - ten.offsetWidth - 6 * th.offsetWidth);
    }
  }

  function renderNv() {
    const ro = B().readOnly;
    $('ccNvBody').innerHTML = cur.nhanVien.map((n, i) => `<tr data-i="${i}">
      <td><input data-k="maNV" value="${esc(n.maNV)}" ${ro ? 'disabled' : ''} style="width:90px" inputmode="numeric"></td>
      <td><input data-k="hoTen" value="${esc(n.hoTen)}" ${ro ? 'disabled' : ''} style="min-width:190px"></td>
      <td><input data-k="phongBan" value="${esc(n.phongBan)}" ${ro ? 'disabled' : ''}></td>
      <td><input data-k="chucVu" value="${esc(n.chucVu)}" ${ro ? 'disabled' : ''}></td>
      <td><input data-k="ghiChu" value="${esc(n.ghiChu)}" ${ro ? 'disabled' : ''} placeholder="vd Nhận việc 13/04/2020"></td>
      <td class="chi-ghi" style="white-space:nowrap"><button type="button" class="ng-bo" data-len="${i}" title="Lên"${i ? '' : ' disabled'}>↑</button> <button type="button" class="ng-bo" data-xuong="${i}" title="Xuống"${i < cur.nhanVien.length - 1 ? '' : ' disabled'}>↓</button> <button type="button" class="ng-bo" data-xoa="${i}">Xoá</button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="note" style="text-align:center;padding:18px">Chưa có nhân viên</td></tr>';
    // người giao hàng có trong file nhưng chưa có trong MNV
    const co = new Set(cur.nhanVien.map(n => fold(n.hoTen)));
    const ngoai = Object.keys(tenTrongFile).filter(f => !co.has(f)).map(f => ({ ten: tenTrongFile[f], ngay: Object.keys(coDon[f] || {}).length }));
    $('ccNgoai').innerHTML = ngoai.length && !ro ? `Người giao hàng có trong file nhưng <b>chưa có trong MNV</b> (không được tính điểm): `
      + ngoai.map(x => `<button type="button" class="ng-tag" data-them="${esc(x.ten)}" title="Thêm vào MNV">＋ ${esc(x.ten)} · ${x.ngay} ngày</button>`).join(' ') : '';
    // tên trong MNV không thấy trong file (sai chính tả?)
    const lech = fileThang && Object.keys(tenTrongFile).length ? cur.nhanVien.filter(n => n.hoTen && !tenTrongFile[fold(n.hoTen)]).map(n => n.hoTen) : [];
    $('ccLech').innerHTML = lech.length ? `⚠ Không thấy trong cột "Người giao hàng" của file tháng này: <b>${lech.map(esc).join(', ')}</b> — kiểm tra họ tên có gõ đúng y hệt không (hệ thống ghép theo họ tên).` : '';
  }

  function renderCanhBao() {
    // ô có trả check mà chưa chấm công (cả tháng): ngày mail đang chờ / ngày đã gửi mail
    const thieu = thieuChamCong();
    const cho = daGui.cho_cham_cong && daGui.cho_cham_cong.ky === ky;
    const sai = [];
    for (const nv of cur.nhanVien) {
      const row = cur.chamCong[khoa(nv)] || {};
      for (const [d, v] of Object.entries(row)) if (v && !trongSo(v).biet) sai.push(`${nv.hoTen.split(' ').pop()} ${p2(d)} "${v}"`);
    }
    const parts = [];
    if (thieu.moi.length) parts.push(`⏳ <b>Mail hằng ngày đang chờ chấm công</b>: ${thieu.moi.map(esc).join(', ')} — chấm xong hết rồi bấm <b>Lưu</b>, mail tự gửi.`);
    else if (cho && coSoLieuChuaGui()) parts.push(dirty() ? '✓ Đã chấm đủ các ngày mail đang chờ — bấm <b>Lưu</b> là mail hằng ngày gửi luôn.' : '⏳ Mail hằng ngày đang được gửi…');
    if (thieu.cu.length) parts.push(`⚠ <b>Có trả check nhưng chưa chấm công</b> (ngày đã gửi mail, không được đánh giá): ${thieu.cu.map(esc).join(', ')}`);
    if (sai.length) parts.push(`⚠ <b>Mã không được tính công / phép</b>: ${sai.map(esc).join(', ')} — nếu là sáng phép chiều làm thì dùng <code>C/P.s</code>, sáng làm chiều phép dùng <code>S/P.c</code>`);
    $('ccCanh').innerHTML = parts.map(p => `<div>${p}</div>`).join('');
    $('ccCanh').hidden = !parts.length;
  }

  // ------------------------------------------------------------ sửa ô
  function setO(bang, ma, d, v) {
    v = String(v || '').trim();
    const row = cur[bang][ma] = cur[bang][ma] || {};
    if (v) row[d] = v; else delete row[d];
    if (!Object.keys(row).length) delete cur[bang][ma];
  }
  const pop = $('ccPop');
  function closePop() { pop.hidden = true; }
  function openPop(td, mode) {
    const bang = tab === 'cham' ? 'chamCong' : 'ghiChu';
    const list = tab === 'cham' ? MA_CC : MA_GC;
    const cot = mode === 'cot';
    const d = +td.dataset.cot || +td.dataset.d;
    pop.dataset.mode = mode; pop.dataset.d = d; pop.dataset.ma = td.dataset.ma || '';
    const tieuDe = cot ? `Chấm cả ngày ${p2(d)}/${ky.slice(5)} (${THU[thuCua(ky, d)]})` : `${esc((cur.nhanVien.find(n => khoa(n) === td.dataset.ma) || {}).hoTen)} · ${p2(d)}/${ky.slice(5)}`;
    pop.innerHTML = `<div class="cc-pop-h">${tieuDe}</div>`
      + (cot ? `<label class="ng-chk" style="margin:2px 0 6px"><input type="checkbox" id="ccPopDe"> Ghi đè cả ô đã có mã</label>` : '')
      + `<div class="cc-pop-g">${list.map(([m, t]) => `<button type="button" data-ma-chon="${esc(m)}" title="${esc(t)}"><b>${esc(m)}</b><small>${esc(t)}</small></button>`).join('')}</div>`
      + `<div class="cc-pop-f"><input type="text" id="ccPopKhac" placeholder="Mã khác…" autocomplete="off"><button type="button" class="btn" id="ccPopOk">OK</button><button type="button" class="btn" data-ma-chon="">Xoá ${cot ? 'cả cột' : 'ô'}</button></div>`;
    const r = td.getBoundingClientRect(), host = $('ccCard').getBoundingClientRect();
    pop.hidden = false;
    const w = pop.offsetWidth;
    pop.style.left = Math.max(0, Math.min(r.left - host.left, host.width - w - 4)) + 'px';
    pop.style.top = (r.bottom - host.top + 4) + 'px';
    pop._bang = bang;
  }
  function chonMa(v) {
    const bang = pop._bang, d = +pop.dataset.d;
    if (pop.dataset.mode === 'cot') {
      const de = $('ccPopDe') && $('ccPopDe').checked;
      for (const nv of cur.nhanVien) {
        const ma = khoa(nv), has = ((cur[bang][ma] || {})[d]);
        if (v === '' ? true : (de || !has)) setO(bang, ma, d, v);
      }
    } else setO(bang, pop.dataset.ma, d, v);
    closePop(); render();
  }
  pop.addEventListener('click', e => {
    const b = e.target.closest('[data-ma-chon]');
    if (b) { chonMa(b.dataset.maChon); return; }
    if (e.target.id === 'ccPopOk') chonMa($('ccPopKhac').value);
  });
  pop.addEventListener('keydown', e => { if (e.target.id === 'ccPopKhac' && e.key === 'Enter') chonMa(e.target.value); if (e.key === 'Escape') closePop(); });
  document.addEventListener('click', e => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#ccGrid td, #ccGrid th.bam')) closePop(); });

  $('ccGrid').addEventListener('click', e => {
    if (B().readOnly) return;
    const th = e.target.closest('th.bam');
    if (th) { sel = null; openPop(th, 'cot'); return; }
    const td = e.target.closest('td.cc-o');
    if (!td) return;
    sel = { bang: tab === 'cham' ? 'chamCong' : 'ghiChu', ma: td.dataset.ma, d: +td.dataset.d };
    $('ccGrid').querySelectorAll('td.sel').forEach(x => x.classList.remove('sel'));
    td.classList.add('sel'); td.focus();
    openPop(td, 'o');
  });
  const PHIM = { cham: { x: 'X', s: 'S', c: 'C', p: 'P', r: 'R', l: 'L' }, ghi: {} };
  $('ccGrid').addEventListener('keydown', e => {
    const td = e.target.closest('td.cc-o');
    if (!td || B().readOnly) return;
    const ma = td.dataset.ma, d = +td.dataset.d, bang = tab === 'cham' ? 'chamCong' : 'ghiChu';
    const mv = (dr, dc) => {
      const rows = cur.nhanVien.map(khoa), ri = rows.indexOf(ma) + dr, nd = d + dc;
      if (ri < 0 || ri >= rows.length || nd < 1 || nd > soNgay(ky)) return;
      sel = { bang, ma: rows[ri], d: nd }; closePop(); render();
      const n = $('ccGrid').querySelector(`td[data-ma="${CSS.escape(rows[ri])}"][data-d="${nd}"]`); if (n) n.focus();
    };
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight') { e.preventDefault(); mv(0, 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); mv(0, -1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); mv(1, 0); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mv(-1, 0); }
    else if (e.key === 'Enter') { e.preventDefault(); openPop(td, 'o'); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setO(bang, ma, d, ''); render(); mv(0, 0); }
    else if (e.key === 'Escape') closePop();
    else if (!e.ctrlKey && !e.metaKey && !e.altKey && PHIM[tab === 'cham' ? 'cham' : 'ghi'][k]) { e.preventDefault(); setO(bang, ma, d, PHIM.cham[k]); render(); mv(0, 1); }
  });

  $('ccQuickHq').addEventListener('click', () => {
    const hq = homQua(); if (hq.k !== ky) return;
    const w = thuCua(ky, hq.d);
    if (w === 0 && !confirm('Hôm qua là Chủ nhật — vẫn chấm X cho các ô trống?')) return;
    const v = w === 6 ? 'S' : 'X';
    let n = 0;
    for (const nv of cur.nhanVien) { const ma = khoa(nv); if (!((cur.chamCong[ma] || {})[hq.d])) { setO('chamCong', ma, hq.d, v); n++; } }
    render();
    msg(n ? `Đã chấm <b>${v}</b> cho ${n} ô trống ngày ${p2(hq.d)} — sửa ô nào nghỉ/phép, rồi bấm <b>Lưu</b>.` : 'Ngày hôm qua đã chấm đủ.', 'good');
  });

  // ------------------------------------------------------------ nhân viên (MNV)
  $('ccNvBody').addEventListener('input', e => {
    const inp = e.target.closest('input[data-k]'); if (!inp) return;
    const i = +inp.closest('tr').dataset.i, n = cur.nhanVien[i], cu = khoa(n);
    n[inp.dataset.k] = inp.value.trim();
    const moi = khoa(n);
    if (moi !== cu) {   // đổi mã NV -> chuyển luôn dữ liệu chấm công / ghi chú
      for (const b of ['chamCong', 'ghiChu']) if (cur[b][cu]) { cur[b][moi] = cur[b][cu]; delete cur[b][cu]; }
    }
    $('ccSave').disabled = !dirty() || B().readOnly; $('ccUndo').hidden = !dirty();
    $('ccDirty').textContent = dirty() ? 'Có thay đổi chưa lưu' : '';
  });
  $('ccNvBody').addEventListener('change', () => render());
  $('ccPaneNv').addEventListener('click', e => {
    const t = e.target.dataset || {};
    const L = cur.nhanVien;
    if (t.xoa !== undefined) {
      const n = L[+t.xoa];
      if (!confirm(`Xoá ${n.hoTen || '(chưa có tên)'} khỏi MNV tháng này? Chấm công / ghi chú của người này trong tháng cũng bị xoá.`)) return;
      L.splice(+t.xoa, 1); delete cur.chamCong[khoa(n)]; delete cur.ghiChu[khoa(n)]; render();
    } else if (t.len !== undefined) { const i = +t.len; [L[i - 1], L[i]] = [L[i], L[i - 1]]; render(); }
    else if (t.xuong !== undefined) { const i = +t.xuong; [L[i + 1], L[i]] = [L[i], L[i + 1]]; render(); }
    else if (t.them !== undefined) { L.push({ maNV: '', hoTen: t.them, phongBan: 'Hành chính HCM', chucVu: 'Nhân viên giao nhận', ghiChu: '' }); render(); msg(`Đã thêm <b>${esc(t.them)}</b> — nhập <b>Mã NV</b> rồi bấm Lưu. Muốn người này nhận mail thì thêm email ở mục <a href="#nhan-vien">Nhân viên &amp; mail</a>.`, 'good'); }
  });
  $('ccNvAdd').addEventListener('click', () => {
    cur.nhanVien.push({ maNV: '', hoTen: '', phongBan: 'Hành chính HCM', chucVu: 'Nhân viên giao nhận', ghiChu: '' });
    render();
    const rows = $('ccNvBody').querySelectorAll('tr'); const last = rows[rows.length - 1]; if (last) last.querySelector('input').focus();
  });

  // ------------------------------------------------------------ lưu
  function kiemTraTruocLuu() {
    const loi = [];
    const ma = new Set(), ten = new Set();
    cur.nhanVien.forEach((n, i) => {
      if (!n.hoTen) loi.push(`Dòng ${i + 1} trong MNV chưa có họ tên`);
      if (n.maNV && ma.has(n.maNV)) loi.push(`Mã NV ${n.maNV} bị trùng`);
      if (n.hoTen && ten.has(fold(n.hoTen))) loi.push(`Họ tên "${n.hoTen}" bị trùng`);
      ma.add(n.maNV); ten.add(fold(n.hoTen));
    });
    return loi;
  }
  function gop(remote, base, mine) {
    // ai sửa ô nào thì giữ ô đó: lấy bản trên hệ thống, áp các ô mình đã đổi so với lúc tải
    const out = chuanHoa(remote, ky);
    if (JSON.stringify(base.nhanVien) !== JSON.stringify(mine.nhanVien)) out.nhanVien = clone(mine.nhanVien);
    for (const b of ['chamCong', 'ghiChu']) {
      const keys = new Set([...Object.keys(base[b] || {}), ...Object.keys(mine[b] || {})]);
      for (const k of keys) for (let d = 1; d <= 31; d++) {
        const a = ((base[b] || {})[k] || {})[d] || '', m = ((mine[b] || {})[k] || {})[d] || '';
        if (a !== m) { out[b][k] = out[b][k] || {}; if (m) out[b][k][d] = m; else delete out[b][k][d]; }
      }
    }
    return out;
  }
  function sapXep(d) {
    const s = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v && Object.keys(v).length)
      .map(([k, v]) => [k, Object.fromEntries(Object.entries(v).sort((a, b) => a[0] - b[0]))]));
    return { ky: d.ky, nhanVien: d.nhanVien, chamCong: s(d.chamCong), ghiChu: s(d.ghiChu), capNhat: d.capNhat, nguoiSua: d.nguoiSua };
  }
  async function luu() {
    const loi = kiemTraTruocLuu();
    if (loi.length) { msg('❌ ' + loi.map(esc).join('<br>'), 'bad'); tab = 'nv'; render(); return; }
    const btn = $('ccSave'); btn.disabled = true;
    msg('⏳ Đang lưu…');
    const d = new Date();
    let data = sapXep({ ...cur, capNhat: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`, nguoiSua: 'web' });
    const path = `${DIR}/${ky}.json`;
    for (let lan = 0; ; lan++) {
      try {
        const body = { message: `Cham cong giao hang ${ky} (tu web)`, content: B().toBase64(new TextEncoder().encode(JSON.stringify(data, null, 1) + '\n')), branch: 'main' };
        if (sha) body.sha = sha;
        const res = await B().gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
        sha = res.content.sha; goc = chuanHoa(data, ky); cur = clone(goc); thangMoi = false;
        if (!kys.includes(ky)) kys.push(ky);
        fillKy(); render();
        const pre = `✅ Đã lưu ${kyText(ky)}.`;
        const t = thieuChamCong(), moi = coSoLieuChuaGui();
        msg(`${pre} ` + (!moi ? 'Hệ thống đang tính lại báo cáo tháng này (không gửi mail)…'
          : t.moi.length ? `Hệ thống đang tính lại. Mail hằng ngày <b>vẫn chờ</b>: còn ${t.moi.map(esc).join(', ')} chưa chấm công.`
          : 'Hệ thống đang tính lại và <b>gửi mail hằng ngày</b> đang chờ…'), 'good');
        const denTruoc = daGui.du_lieu_den;
        if (B().watchRun) B().watchRun(res.commit.sha, $('ccStatus'), pre, async okRun => {
          if (!okRun) return;
          await loadDaGui(); render();
          if (daGui.du_lieu_den && daGui.du_lieu_den !== denTruoc) msg(`${pre} ✅ Đã tính lại xong và <b>đã gửi mail hằng ngày</b> (số liệu đến ${ngayVN(daGui.du_lieu_den)}).`, 'good');
          else if (daGui.cho_cham_cong) msg(`${pre} ✅ Đã tính lại xong. ⏳ Mail hằng ngày <b>vẫn chờ chấm công</b>: ${(daGui.cho_cham_cong.thieu || []).map(esc).join(', ')}.`, 'good');
        });
        document.dispatchEvent(new CustomEvent('kvh:cham-cong-luu', { detail: ky }));
        return;
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && lan < 3) {
          const r = await getJson(path);       // có người vừa lưu ở máy khác -> gộp rồi lưu lại
          sha = r.sha;
          if (r.data) data = sapXep({ ...gop(r.data, goc, cur), capNhat: data.capNhat, nguoiSua: 'web' });
          continue;
        }
        msg('❌ Lưu thất bại: ' + esc(e.message), 'bad');
        btn.disabled = false;
        return;
      }
    }
  }
  $('ccSave').addEventListener('click', luu);
  $('ccUndo').addEventListener('click', () => { if (confirm('Bỏ các thay đổi chưa lưu?')) { cur = clone(goc); sel = null; render(); msg(''); } });
  // (tháng mới: "Bỏ thay đổi" chỉ xoá các ô đã chấm, tháng vẫn chờ bấm Lưu để tạo)
  $('ccReload').addEventListener('click', () => load(ky));
  $('ccKy').addEventListener('change', () => load($('ccKy').value));
  $('ccThangMoi').addEventListener('click', () => {
    const last = kys[kys.length - 1] || homNay().k;
    let [y, m] = last.split('-').map(Number); m++; if (m > 12) { m = 1; y++; }
    const goiY = kys.includes(homNay().k) ? `${y}-${p2(m)}` : homNay().k;
    const v = prompt('Tạo tháng mới (dạng YYYY-MM):', goiY);
    if (!v) return;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim())) { alert('Nhập đúng dạng YYYY-MM, ví dụ 2027-01'); return; }
    load(v.trim());
  });
  document.querySelectorAll('#ccCard .cc-tab').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; sel = null; closePop(); render(); }));
  window.addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ------------------------------------------------------------ nhập từ file Excel (3 sheet cũ)
  function docBangNgay(ws, n) {
    const A = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    let hr = -1, cTen = -1;
    for (let r = 0; r < Math.min(A.length, 15) && hr < 0; r++) for (let c = 0; c < 12; c++) { const v = fold((A[r] || [])[c]); if (v.includes('ho') && v.includes('ten')) { hr = r; cTen = c; break; } }
    if (hr < 0) return {};
    const H = (A[hr] || []).map(fold);
    let last = 0; const col = {};
    for (let c = 0; c < 12; c++) {
      const v = H[c] || '';
      if (/ma nv/.test(v)) { col.ma = c; last = c; } else if (/phong ban/.test(v)) { col.pb = c; last = c; }
      else if (/chuc/.test(v)) { col.cv = c; last = c; } else if (v === 'tt') last = Math.max(last, c);
      else if (v.includes('ho') && v.includes('ten')) last = Math.max(last, c);
    }
    const d1 = last + 1;
    let cGc = -1;
    for (let r = Math.max(0, hr - 3); r <= hr; r++) (A[r] || []).forEach((v, c) => { if (c >= d1 + n && fold(v).includes('ghi chu')) cGc = c; });
    const out = {};
    for (let r = hr + 1; r < A.length; r++) {
      const row = A[r] || [], ten = String(row[cTen] || '').trim();
      if (!ten) continue;
      const ma = col.ma >= 0 ? String(row[col.ma] ?? '').trim() : '';
      const ngay = {};
      for (let d = 1; d <= n; d++) { const v = row[d1 + d - 1]; if (typeof v === 'string' && v.trim()) ngay[d] = v.trim(); }
      out[ma || 'ten:' + ten] = { info: { maNV: ma, hoTen: ten, phongBan: col.pb >= 0 ? String(row[col.pb] || '').trim() : '', chucVu: col.cv >= 0 ? String(row[col.cv] || '').trim() : '', ghiChu: cGc >= 0 ? String(row[cGc] || '').trim() : '' }, ngay };
    }
    return out;
  }
  function tuWorkbook(wb, k) {
    const n = soNgay(k);
    const find = f => wb.SheetNames.find(f);
    const sCc = find(x => fold(x).includes('cham cong')), sGc = find(x => fold(x).includes('ghi chu')), sMnv = find(x => x.trim().toUpperCase() === 'MNV');
    if (!sCc && !sGc && !sMnv) return null;
    const cc = sCc ? docBangNgay(wb.Sheets[sCc], n) : {}, gc = sGc ? docBangNgay(wb.Sheets[sGc], n) : {};
    let ds = [];
    if (sMnv) ds = XLSX.utils.sheet_to_json(wb.Sheets[sMnv], { header: 1, raw: false, defval: '' }).map(r => [String(r[0] || '').trim(), String(r[1] || '').trim()]).filter(([, t]) => t && !(fold(t).includes('ho') && fold(t).includes('ten')));
    else ds = Object.values(cc).map(v => [v.info.maNV, v.info.hoTen]);
    const tim = (bg, ma, ten) => (ma && bg[ma]) || Object.values(bg).find(v => v.info.hoTen === ten);
    const out = { ky: k, nhanVien: [], chamCong: {}, ghiChu: {} };
    for (const [ma, ten] of ds) {
      const a = tim(cc, ma, ten), b = tim(gc, ma, ten);
      const info = { ...((a || b || {}).info || { phongBan: '', chucVu: '', ghiChu: '' }), maNV: ma || ((a || b || {}).info || {}).maNV || '', hoTen: ten };
      if (!info.ghiChu && b) info.ghiChu = b.info.ghiChu;
      out.nhanVien.push({ maNV: info.maNV, hoTen: info.hoTen, phongBan: info.phongBan, chucVu: info.chucVu, ghiChu: info.ghiChu });
      const kk = info.maNV || 'ten:' + ten;
      if (a && Object.keys(a.ngay).length) out.chamCong[kk] = a.ngay;
      if (b && Object.keys(b.ngay).length) out.ghiChu[kk] = b.ngay;
    }
    return out;
  }
  function kyTuWorkbook(wb) {
    const s = wb.SheetNames.find(x => fold(x).includes('cham cong')) || '';
    const m = s.match(/T\s*(\d{1,2})\s*[.\-/]\s*(\d{2,4})/i);
    return m ? `${m[2].length === 2 ? '20' + m[2] : m[2]}-${p2(m[1])}` : null;
  }
  // dùng cả ở trang tải file: lấy 3 sheet trong file vào web cho tháng k (hỏi trước, chưa lưu)
  async function nhapTuWorkbook(wb, k) {
    k = k || kyTuWorkbook(wb);
    if (!k) { alert('Không đọc được tháng từ tên sheet Chấm công (dạng "Chấm công T12.26").'); return false; }
    const d = tuWorkbook(wb, k);
    if (!d || !d.nhanVien.length) { alert('File không có sheet MNV / Chấm công / GHI CHÚ đọc được.'); return false; }
    if (location.hash !== '#cham-cong') location.hash = '#cham-cong';
    if (!loaded || ky !== k) await load(k);
    const soO = o => Object.values(o).reduce((s, v) => s + Object.keys(v).length, 0);
    if (!confirm(`Lấy dữ liệu trong file vào ${kyText(k)}: ${d.nhanVien.length} nhân viên, ${soO(d.chamCong)} ô chấm công, ${soO(d.ghiChu)} ô ghi chú.\nDữ liệu tháng này trên web sẽ bị THAY bằng dữ liệu trong file (chưa lưu cho tới khi bấm Lưu). Tiếp tục?`)) return false;
    cur = chuanHoa(d, k); sel = null; tab = 'cham'; render();
    msg(`Đã lấy dữ liệu từ file vào ${kyText(k)} — xem lại rồi bấm <b>Lưu</b>.`, 'good');
    return true;
  }
  $('ccImport').addEventListener('click', () => $('ccImportFile').click());
  $('ccImportFile').addEventListener('change', async () => {
    const f = $('ccImportFile').files[0]; $('ccImportFile').value = '';
    if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); await nhapTuWorkbook(wb, kyTuWorkbook(wb) || ky); }
    catch (e) { msg('❌ Không đọc được file: ' + esc(e.message), 'bad'); }
  });

  // ------------------------------------------------------------ cho trang tải file dùng
  // kiểm tra file check vừa thả: tháng nào, có chấm công trên web chưa, ai có trả check mà chưa chấm công
  async function kiemTraChoTaiLen(rowsCheck, k) {
    const r = await getJson(`${DIR}/${k}.json`);
    if (!r.data) return { coWeb: false };
    const d = chuanHoa(r.data, k);
    const { out } = demTraCheck(rowsCheck, k);
    await loadDaGui();
    const thieu = [], thieuMoi = [], thieuCu = [];
    let last = 0;
    Object.values(out).forEach(o => Object.keys(o).forEach(x => { last = Math.max(last, +x); }));
    for (const nv of d.nhanVien) {
      const cd = out[fold(nv.hoTen)] || {}, row = d.chamCong[khoa(nv)] || {};
      for (const x of Object.keys(cd).sort((a, b) => a - b)) if (!row[x] && !tuHomNay(k, x)) {
        const s = `${nv.hoTen} ${p2(x)}/${k.slice(5)}`;
        thieu.push(s); (chuaGuiMail(k, x) ? thieuMoi : thieuCu).push(s);
      }
    }
    const co = new Set(d.nhanVien.map(n => fold(n.hoTen)));
    return { coWeb: true, thieu, thieuMoi, thieuCu, last, soNv: d.nhanVien.length, capNhat: d.capNhat, ngoai: Object.keys(out).filter(f => !co.has(f)).length };
  }
  window.KVH_CC = { trangThaiMail: loadDaGui, kiemTraChoTaiLen, nhapTuWorkbook, demTraCheck, sheetCheck, toSec, kyTuWorkbook };

  document.addEventListener('kvh:cham-cong', () => { if (!loaded) load(); });
  document.addEventListener('kvh:data-changed', () => { if (loaded && ky) setTimeout(() => { loadDaGui(); loadCoDon(ky); }, 1500); });
})();
