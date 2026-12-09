// Mục "Ngoài giờ" (trang Báo cáo giao hàng): từ sheet "Danh sách check kiện hàng" của file tháng,
// lọc các lần trả check sau mốc giờ, tick sẵn dòng nên tính, người duyệt bỏ tick theo từng ngày.
// Tick lưu ở kho riêng tư: ngoai-gio/<YYYY-MM>.json; cài đặt (danh sách NV, mốc, mức tiền) ở
// ngoai-gio/cau-hinh.json — thư mục này không kích hoạt tính lại hay gửi mail.
// Quy tắc theo sheet "Ngoài giờ T11.2026_FINAL" chị làm tay:
//  - Đạt khi giờ trả check > mốc (thứ 7: 12:00, ngày khác: 17:16)
//  - Mức hỗ trợ theo Quãng đường: ≤ 2 km 20.000đ, ≤ 5 km 30.000đ, còn lại 50.000đ
//  - Cùng người + cùng ngày trả check + cùng người nhận hàng → chỉ tính 1 lần
//  - Không tick sẵn: không phải xe máy, "Không gặp", đơn FB/BH/PD (bệnh viện/công ty)
// Ghi chú gắn theo KHÁCH HÀNG (ngoai-gio/ghi-chu-khach.json, khoá = tên người nhận hàng bỏ dấu):
// gõ một lần, khách đó xuất hiện ở ngày/tháng nào cũng tự hiện lại.
// Bấm "Đã duyệt" = chụp lại số liệu của ngày (store.chot); lần nạp file sau mà lệch (mất dòng, dòng mới,
// đổi người giao / khách / mã đơn / mức km / Không gặp) thì ghi vào store.canhBao và hiện cảnh báo.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!$('ngCard')) return;
  const B = () => window.KVH_BCGH;
  const CFG_PATH = 'ngoai-gio/cau-hinh.json';
  const GC_PATH = 'ngoai-gio/ghi-chu-khach.json';
  const DEF_CFG = {
    nhanVien: [], mocThuong: '17:16:00', mocThu7: '12:00:00',
    mucHoTro: [{ denKm: 2, tien: 20000 }, { denKm: 5, tien: 30000 }, { denKm: null, tien: 50000 }],
    boMaDon: ['FB', 'BH', 'PD'], chiXeMay: true, boTrangThai: ['Không gặp'], donDaTickDuocBuTru: false,
  };
  const THU = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const fold = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const km1 = n => (Math.round(n * 100) / 100).toString().replace('.', ',');   // 2 số lẻ: 5,01 km đã là mức > 5 km

  // ------------------------------------------------------------ thời gian: giây theo "giờ tường" (coi là UTC, không lệch múi giờ)
  function toSec(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return Math.round((v - 25569) * 86400);
    if (v instanceof Date) return Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds()) / 1000;
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 1000;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)) / 1000;
    return null;
  }
  const iso = sec => new Date(sec * 1000).toISOString();
  const dayOf = sec => iso(sec).slice(0, 10);
  const fullOf = sec => iso(sec).slice(0, 19).replace('T', ' ');
  const hm = sec => iso(sec).slice(11, 16);
  const vnDay = d => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const vnDM = d => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const thuOf = d => THU[new Date(d + 'T00:00:00Z').getUTCDay()];
  const mocSec = t => { const p = String(t || '0:0').split(':').map(Number); return p[0] * 3600 + (p[1] || 0) * 60 + (p[2] || 0); };
  const mocText = t => String(t || '').slice(0, 5);
  const serial = sec => sec / 86400 + 25569;
  const nowText = () => { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

  // ------------------------------------------------------------ đọc / ghi JSON trong kho riêng tư
  async function getJson(path) {
    try {
      const meta = await B().gh(`/contents/${path}?ref=main&t=${Date.now()}`);
      const text = new TextDecoder().decode(Uint8Array.from(atob(meta.content.replace(/\n/g, '')), c => c.charCodeAt(0)));
      return { data: JSON.parse(text), sha: meta.sha };
    } catch (e) {
      if (e.status === 404) return { data: null, sha: null };
      throw e;
    }
  }
  async function putJson(path, data, sha, message) {
    const body = { message, content: B().toBase64(new TextEncoder().encode(JSON.stringify(data, null, 1) + '\n')), branch: 'main' };
    if (sha) body.sha = sha;
    const res = await B().gh(`/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
    return res.content.sha;
  }

  // khoá đơn: các mã trong "Mã các đơn hàng", bỏ khoảng trắng, sắp xếp — cùng khoá = cùng đơn
  const donKeyOf = s => String(s || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean).sort().join(',');

  // ------------------------------------------------------------ đọc file tháng
  async function readWorkbook(name) {
    const buf = await (await B().getRaw(B().pathOf(name))).arrayBuffer();
    const head = XLSX.read(buf, { type: 'array', sheetRows: 2 });
    let checkName = null, ccName = null;
    for (const n of head.SheetNames) {
      if (!ccName && fold(n).includes('cham cong')) ccName = n;
      if (!checkName) {
        const h = (XLSX.utils.sheet_to_json(head.Sheets[n], { header: 1, blankrows: false })[0] || []).map(fold);
        if (h.some(x => x.includes('ma cac don hang')) && h.some(x => x.includes('thoi gian tra check'))) checkName = n;
      }
    }
    if (!checkName) throw new Error('file không có sheet dữ liệu check đơn (cột "Mã các đơn hàng", "Thời gian trả Check")');
    const wb = XLSX.read(buf, { type: 'array', sheets: [checkName] });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[checkName], { header: 1, raw: true, defval: null });
    let ky = null;
    const m = (ccName || '').match(/T\s*(\d{1,2})\s*[.\-/]\s*(\d{2,4})/i);
    if (m) ky = `${m[2].length === 2 ? '20' + m[2] : m[2]}-${m[1].padStart(2, '0')}`;
    return { rows, ky };
  }
  function colsOf(head) {
    const H = (head || []).map(fold);
    const at = (...names) => { for (const n of names) { const i = H.indexOf(n); if (i >= 0) return i; } for (const n of names) { const i = H.findIndex(h => h.includes(n)); if (i >= 0) return i; } return -1; };
    return {
      tt: at('trang thai'), kien: at('ma kien hang'), don: at('ma cac don hang'), kh: at('khach hang'),
      nhanHang: at('nguoi nhan hang'), diaChi: at('dia diem nhan hang'), giao: at('nguoi giao hang'),
      nhan: at('thoi gian nhan check'), tra: at('thoi gian tra check'), xe: at('phuong tien'), km: at('quang duong'),
    };
  }
  function guessKy(raw, c) {
    const cnt = {};
    for (let i = 1; i < raw.length; i++) { const s = raw[i] && toSec(raw[i][c.tra]); if (s !== null && s !== undefined) { const k = dayOf(s).slice(0, 7); cnt[k] = (cnt[k] || 0) + 1; } }
    return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null;
  }

  // ------------------------------------------------------------ lọc các lần trả check ngoài giờ
  function buildRows(raw, kyMonth, cf) {
    const c = colsOf(raw[0]);
    if (c.tra < 0 || c.don < 0 || c.giao < 0) throw new Error('không thấy đủ cột Thời gian trả Check / Mã các đơn hàng / Người giao hàng');
    const nvBy = new Map(cf.nhanVien.map(n => [fold(n.ten), n]));
    const t1 = mocSec(cf.mocThuong), t7 = mocSec(cf.mocThu7);
    const boTT = new Set((cf.boTrangThai || []).map(fold));
    const seen = new Map(), out = [];
    const cell = (r, i) => (i >= 0 && r[i] !== null && r[i] !== undefined ? String(r[i]).trim() : '');
    for (let i = 1; i < raw.length; i++) {
      const r = raw[i];
      if (!r) continue;
      const tra = toSec(r[c.tra]);
      if (tra === null) continue;
      const day = dayOf(tra);
      if (day.slice(0, 7) !== kyMonth) continue;
      const wd = new Date(tra * 1000).getUTCDay();
      const moc = wd === 6 ? t7 : t1;
      if (((tra % 86400) + 86400) % 86400 <= moc) continue;
      const maDon = cell(r, c.don);
      if (!maDon) continue;
      const giao = cell(r, c.giao), xe = cell(r, c.xe), tt = cell(r, c.tt);
      const nv = nvBy.get(fold(giao)) || null;
      let key = `${cell(r, c.kien)}|${fullOf(tra)}`;
      const n = (seen.get(key) || 0) + 1; seen.set(key, n);
      if (n > 1) key += '#' + n;
      const lyDo = [];
      if (cf.chiXeMay && fold(xe) !== 'xe may') lyDo.push(xe || 'Không ghi phương tiện');
      const khongTinh = boTT.has(fold(tt));   // trả check không thành công (Không gặp): không bao giờ tính
      if (khongTinh) lyDo.push(`${tt} — không tính`);
      const pre = (cf.boMaDon || []).find(p => p && maDon.toUpperCase().startsWith(p.toUpperCase()));
      if (pre) lyDo.push(`Đơn ${pre} (bệnh viện/công ty)`);
      out.push({
        key, tra, nhan: toSec(r[c.nhan]), day, moc, maDon, giao, nv, xe, tt, lyDo, khongTinh, donKey: donKeyOf(maDon),
        khach: cell(r, c.nhanHang) || cell(r, c.kh), diaChi: cell(r, c.diaChi),
        km: Number(r[c.km]) || 0, goiY: !!nv && !lyDo.length,
      });
    }
    out.sort((a, b) => a.tra - b.tra);
    // Mỗi đơn chỉ thưởng 1 lần: chỉ tick sẵn lần trả check THÀNH CÔNG đầu tiên của đơn;
    // các lần sau không tick sẵn (script báo cáo làm y hệt — ngoai_gio_da_tick).
    const daGoiY = new Map();
    out.forEach(x => {
      if (!x.goiY) return;
      if (daGoiY.has(x.donKey)) x.goiY = false; else daGoiY.set(x.donKey, x);
    });
    // trả check dồn: cùng người giao, ≥ 3 khách khác nhau trong ±3 phút
    const byGiao = new Map();
    out.forEach(x => { const k = fold(x.giao); if (!byGiao.has(k)) byGiao.set(k, []); byGiao.get(k).push(x); });
    byGiao.forEach(list => list.forEach(x => {
      const ks = new Set(list.filter(y => Math.abs(y.tra - x.tra) <= 180).map(y => fold(y.khach)));
      x.don3 = ks.size >= 3 ? ks.size : 0;
    }));
    const lanDon = {};
    out.forEach(x => { lanDon[x.maDon] = (lanDon[x.maDon] || 0) + 1; });
    out.forEach(x => { x.lanDon = lanDon[x.maDon]; });
    return out;
  }

  // ------------------------------------------------------------ trạng thái
  let cfg = Object.assign({}, DEF_CFG), cfgSha = null;
  let raw = null, ky = null, rows = [], loadedFor = null, fileName = null, loading = false;
  let store = { chon: {}, tinhCho: {}, duyet: {}, ghiChu: {}, chot: {}, canhBao: {} }, storeSha = null, storePath = null, changes = [];
  let curDay = null, tien = new Map(), daThuong = new Map();
  const norm = d => ({ chon: {}, tinhCho: {}, duyet: {}, ghiChu: {}, chot: {}, canhBao: {}, ...(d || {}) });
  // ghi chú theo khách: { <tên khách bỏ dấu>: { khach, ghiChu, luc } } — dùng chung mọi tháng
  let gcKhach = {}, gcSha = null, gcTimer = null, gcSaving = false;
  const gcDoi = new Map();   // khoá khách -> giá trị mới (null = xoá) chưa lưu
  const khachKey = r => fold(r.khach);
  const ghiChuOf = r => store.ghiChu[r.key] || (gcKhach[khachKey(r)] || {}).ghiChu || '';
  const daChon = r => !r.khongTinh && (store.chon[r.key] !== undefined ? store.chon[r.key] === 1 : r.goiY);
  const tinhCho = r => (store.tinhCho[r.key] !== undefined ? store.tinhCho[r.key] : (r.nv ? r.nv.ma : ''));
  const isMoi = r => !!store.duyet[r.day] && store.chon[r.key] === undefined;
  const tenOf = ma => (cfg.nhanVien.find(n => n.ma === ma) || {}).ten || '';
  function mucTien(km) {
    const tiers = cfg.mucHoTro.slice().sort((a, b) => (a.denKm === null ? 1e9 : a.denKm) - (b.denKm === null ? 1e9 : b.denKm));
    for (const t of tiers) if (t.denKm === null || km <= t.denKm) return t.tien;
    return 0;
  }
  function tinhTien() {
    tien = new Map();
    // theo thứ tự thời gian (rows đã sắp): đơn đã thưởng rồi -> 0đ; cùng người + ngày + khách -> 0đ
    const on = rows.filter(daChon).map(r => ({ r, ma: tinhCho(r) || 'ngoai:' + fold(r.giao) }));
    const seen = new Set();
    daThuong = new Map();   // khoá đơn -> lần đầu tiên được tick (đơn chỉ thưởng 1 lần)
    for (const x of on) {
      const truoc = daThuong.get(x.r.donKey);
      if (truoc) { tien.set(x.r.key, { tien: 0, trungDon: truoc }); continue; }
      daThuong.set(x.r.donKey, x.r);
      const k = `${x.ma}|${x.r.day}|${fold(x.r.khach)}`;
      if (seen.has(k)) { tien.set(x.r.key, { tien: 0, trung: true }); continue; }
      seen.add(k);
      tien.set(x.r.key, { tien: mucTien(x.r.km), trung: false });
    }
  }

  // ------------------------------------------------------------ lưu tick (gộp nhiều lần bấm, tự xử lý khi bản trên hệ thống vừa đổi)
  let saveTimer = null, saving = false;
  const saveMsg = (t, bad) => { const el = $('ngSaveMsg'); el.textContent = t; el.style.color = bad ? '#9b1c1c' : ''; };
  function set(kind, key, val) {
    if (val === undefined) delete store[kind][key]; else store[kind][key] = val;
    changes.push([kind, key, val]);
  }
  function henLuuGc() { clearTimeout(gcTimer); saveMsg('Chưa lưu…'); gcTimer = setTimeout(luuGc, 700); }
  async function luuGc(tries = 0) {
    clearTimeout(gcTimer); gcTimer = null;
    if (gcSaving) { henLuuGc(); return; }
    if (!gcDoi.size) return;
    gcSaving = true;
    const doi = new Map(gcDoi);
    saveMsg('⏳ Đang lưu…');
    try {
      gcSha = await putJson(GC_PATH, gcKhach, gcSha, 'Ngoai gio: ghi chu theo khach hang (tu web)');
      doi.forEach((v, k) => { if (gcDoi.get(k) === v) gcDoi.delete(k); });
      saveMsg('✓ Đã lưu lúc ' + nowText().slice(11));
    } catch (e) {
      if ((e.status === 409 || e.status === 422) && tries < 3) {
        try {   // máy khác vừa lưu: lấy bản mới, ghi đè đúng các khách mình vừa sửa
          const f = await getJson(GC_PATH);
          const base = f.data || {};
          gcDoi.forEach((v, k) => { if (v === null) delete base[k]; else base[k] = v; });
          gcKhach = base; gcSha = f.sha; gcSaving = false;
          return luuGc(tries + 1);
        } catch (e2) { saveMsg('❌ Chưa lưu được ghi chú: ' + e2.message, true); }
      } else saveMsg('❌ Chưa lưu được ghi chú: ' + e.message, true);
    }
    gcSaving = false;
  }
  function datGhiChuKhach(r, v) {
    const k = khachKey(r);
    if (!k) return false;
    const val = v ? { khach: r.khach, ghiChu: v, luc: nowText() } : null;
    if (val) gcKhach[k] = val; else delete gcKhach[k];
    gcDoi.set(k, val);
    henLuuGc();
    return true;
  }
  // ghi chú gõ theo dòng ở bản đầu -> chuyển sang theo khách để tháng sau tự hiện
  function chuyenGhiChuCu() {
    let n = 0;
    rows.forEach(r => {
      const v = store.ghiChu[r.key];
      if (!v) return;
      if (!gcKhach[khachKey(r)] && datGhiChuKhach(r, v)) { set('ghiChu', r.key, undefined); n++; }
    });
    if (n) scheduleSave();
  }

  // ------------------------------------------------------------ so với lúc duyệt
  const dayOfKey = k => (String(k).split('|')[1] || '').slice(0, 10);
  const nhomTT = tt => {
    const f = fold(tt);
    if ((cfg.boTrangThai || []).map(fold).includes(f)) return 'kg';
    return f === 'khach khong nhan' ? 'kkn' : 'ok';   // Đã báo cáo / Hoàn thành / ... coi như nhau
  };
  const snap = r => [r.giao, r.maDon, r.khach, Math.round(r.km * 100) / 100, r.tt];
  function chupNgay(d) {
    const co = new Set();
    rows.filter(r => r.day === d).forEach(r => { set('chot', r.key, snap(r)); co.add(r.key); });
    Object.keys(store.chot).forEach(k => { if (dayOfKey(k) === d && !co.has(k)) set('chot', k, undefined); });
  }
  function soVoiLucDuyet() {
    const byKey = new Map(rows.map(r => [r.key, r]));
    // ngày duyệt trước khi có chức năng này: lấy file hiện tại làm mốc so sánh
    const coChot = new Set(Object.keys(store.chot).map(dayOfKey));
    let doiStore = false;
    Object.keys(store.duyet).forEach(d => { if (!coChot.has(d)) { chupNgay(d); doiStore = true; } });
    const found = [];
    Object.entries(store.chot).forEach(([k, s]) => {
      const d = dayOfKey(k);
      if (!store.duyet[d]) return;
      const r = byKey.get(k);
      if (!r) {
        found.push({ loai: 'mat', key: k, day: d, giao: s[0], maDon: s[1], tra: String(k).split('|')[1].slice(11, 16),
          noiDung: 'Dòng không còn trong file mới' + (store.chon[k] === 1 ? ' (lúc duyệt đang được tính)' : '') });
        return;
      }
      const doi = [];
      if (fold(s[0]) !== fold(r.giao)) doi.push(`Người giao: ${s[0]} → ${r.giao}`);
      if (donKeyOf(s[1]) !== r.donKey) doi.push(`Mã đơn: ${s[1]} → ${r.maDon}`);
      if (fold(s[2]) !== fold(r.khach)) doi.push(`Khách: ${s[2]} → ${r.khach}`);
      if (mucTien(s[3]) !== mucTien(r.km)) doi.push(`Km: ${km1(s[3])} → ${km1(r.km)} (${money(mucTien(s[3]))} → ${money(mucTien(r.km))}đ)`);
      if (nhomTT(s[4]) !== nhomTT(r.tt)) doi.push(`Trạng thái: ${s[4] || '—'} → ${r.tt || '—'}`);
      if (doi.length) found.push({ loai: 'doi', key: k, day: d, giao: r.giao, maDon: r.maDon, tra: hm(r.tra), noiDung: doi.join('; ') });
    });
    rows.filter(r => isMoi(r) && (r.nv || daChon(r))).forEach(r => found.push({ loai: 'moi', key: r.key, day: r.day, giao: r.giao,
      maDon: r.maDon, tra: hm(r.tra), noiDung: 'Dòng mới có sau khi duyệt' + (daChon(r) ? ' — đang tick sẵn' : ' — chưa tick') }));
    const luc = nowText();
    found.forEach(f => {
      const id = `${f.loai}|${f.key}|${f.noiDung}`;
      if (store.canhBao[id]) return;
      set('canhBao', id, { id, luc, file: fileName, ...f, xem: '' });
      doiStore = true;
    });
    if (doiStore) scheduleSave();
  }
  function chapNhanCanhBao() {
    const byKey = new Map(rows.map(r => [r.key, r]));
    const luc = nowText();
    Object.values(store.canhBao).filter(c => !c.xem).forEach(c => {
      const r = byKey.get(c.key);
      if (c.loai === 'mat') set('chot', c.key, undefined);
      else if (r) { set('chot', c.key, snap(r)); if (c.loai === 'moi') set('chon', c.key, daChon(r) ? 1 : 0); }
      set('canhBao', c.id, { ...c, xem: luc });
    });
    scheduleSave(); render();
  }
  const canhChuaXem = () => Object.values(store.canhBao || {}).filter(c => !c.xem);
  function renderCanh() {
    const box = $('ngCanh'), all = Object.values(store.canhBao || {});
    if (!all.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const ten = { doi: 'Đổi', mat: 'Mất dòng', moi: 'Dòng mới' };
    const dong = c => `<tr><td>${vnDM(c.day)}</td><td>${esc(c.tra)}</td><td>${esc(c.giao)}</td><td>${String(c.maDon || '').split(/\s*,\s*/).map(esc).join('<br>')}</td>
      <td><span class="ng-tag ${c.loai === 'moi' ? 'moi' : 'warn'}">${ten[c.loai]}</span> ${esc(c.noiDung)}</td>
      <td class="note">${esc(c.luc)}${c.xem ? '<br>đã xem ' + esc(c.xem) : ''}</td>
      <td>${c.loai !== 'mat' ? `<button type="button" class="ng-bo ng-xem" data-xemngay="${esc(c.day)}" data-xemkey="${esc(c.key)}">Xem</button>` : ''}</td></tr>`;
    const bang = list => `<div class="table-wrap"><table class="ledger ng-canh-t"><thead><tr><th>Ngày</th><th>Giờ trả</th><th>Người giao</th><th>Mã đơn</th><th>Khác so với lúc duyệt</th><th>Phát hiện lúc</th><th></th></tr></thead><tbody>${list.map(dong).join('')}</tbody></table></div>`;
    const chua = all.filter(c => !c.xem).sort((a, b) => (a.day + a.tra).localeCompare(b.day + b.tra));
    const cu = all.filter(c => c.xem).sort((a, b) => b.xem.localeCompare(a.xem) || (a.day + a.tra).localeCompare(b.day + b.tra));
    box.classList.toggle('on', !!chua.length);
    box.innerHTML = (chua.length
      ? `<div class="ng-canh-head"><b>⚠ File mới khác so với lúc chị duyệt: ${chua.length} dòng</b>
          <button type="button" class="primary" id="ngCanhXem">Đã xem — chấp nhận số liệu mới</button></div>
         <p class="note" style="margin:4px 0 8px">Tick của chị giữ nguyên. Kiểm tra từng dòng (bấm Xem để mở đúng ngày), sửa tick nếu cần, rồi bấm "Đã xem". Cảnh báo được lưu lại trong lịch sử.</p>${bang(chua)}`
      : '<b>✓ Không có thay đổi mới so với lúc duyệt.</b>')
      + (cu.length ? `<details class="ng-canh-cu"><summary>Lịch sử cảnh báo đã xem (${cu.length})</summary>${bang(cu)}</details>` : '');
  }
  $('ngCanh').addEventListener('click', e => {
    if (e.target.id === 'ngCanhXem') { chapNhanCanhBao(); return; }
    const b = e.target.closest('[data-xemngay]');
    if (!b) return;
    curDay = b.dataset.xemngay;
    const r = rows.find(x => x.key === b.dataset.xemkey);
    if (r && !visible(r)) $('ngNgoaiDS').checked = true;
    render();
    const tr = $('ngBody').querySelector(`tr[data-key="${CSS.escape(b.dataset.xemkey)}"]`);
    if (tr) { tr.scrollIntoView({ behavior: 'smooth', block: 'center' }); tr.classList.add('ng-flash'); setTimeout(() => tr.classList.remove('ng-flash'), 2500); }
  });
  function scheduleSave() { clearTimeout(saveTimer); saveMsg('Chưa lưu…'); saveTimer = setTimeout(save, 700); }
  async function save(tries = 0) {
    clearTimeout(saveTimer); saveTimer = null;
    if (saving) { scheduleSave(); return; }
    if (!changes.length || !storePath) return;
    saving = true;
    const n = changes.length;
    saveMsg('⏳ Đang lưu…');
    try {
      storeSha = await putJson(storePath, store, storeSha, `Ngoai gio ${ky}: cap nhat tick (tu web)`);
      changes.splice(0, n);
      saveMsg('✓ Đã lưu lúc ' + nowText().slice(11));
    } catch (e) {
      if ((e.status === 409 || e.status === 422) && tries < 3) {
        try {
          const fresh = await getJson(storePath);
          const base = norm(fresh.data);
          for (const [k, key, v] of changes) { if (v === undefined) delete base[k][key]; else base[k][key] = v; }
          store = base; storeSha = fresh.sha;
          saving = false;
          render();
          return save(tries + 1);
        } catch (e2) { saveMsg('❌ Chưa lưu được: ' + e2.message, true); }
      } else saveMsg('❌ Chưa lưu được: ' + e.message + ' — bấm lại ô bất kỳ để thử lại', true);
    }
    saving = false;
  }
  // Báo hệ thống tính lại báo cáo (đơn đã tick không tính điểm trong giờ): ghi ngoai-gio/lan-duyet.json,
  // workflow tinh-lai.yml thấy file này đổi thì tính lại đúng file tháng đang xem — không gửi mail.
  // Chỉ báo khi duyệt / bỏ duyệt / sửa ngày đã duyệt; gộp các lần bấm trong 15 giây thành 1 lần tính.
  let trigTimer = null;
  function henTinhLai() { clearTimeout(trigTimer); trigTimer = setTimeout(tinhLaiBaoCao, 15000); }
  async function tinhLaiBaoCao() {
    trigTimer = null;
    if (changes.length || saving) { henTinhLai(); return; }
    const path = 'ngoai-gio/lan-duyet.json';
    try {
      const cur = await getJson(path);
      await putJson(path, { ky, file: fileName, luc: nowText() }, cur.sha, `Ngoai gio ${ky}: da duyet -> tinh lai bao cao`);
      saveMsg('✓ Đã lưu · báo cáo đang tự tính lại (1–2 phút, không gửi mail)');
    } catch (e) {
      saveMsg('Đã lưu tick nhưng chưa báo được hệ thống tính lại: ' + e.message, true);
    }
  }
  window.addEventListener('beforeunload', e => {
    if (gcDoi.size) luuGc();
    if (changes.length || trigTimer || gcDoi.size) { save().then(() => trigTimer && tinhLaiBaoCao()); e.preventDefault(); e.returnValue = ''; }
  });

  // ------------------------------------------------------------ nạp
  function fillFiles() {
    const sel = $('ngFile'), cur = sel.value, files = B().files || [];
    sel.innerHTML = files.map(f => `<option value="${esc(f.name)}">${esc(f.name)}${f.name === B().latestName ? ' (đang dùng)' : ''}</option>`).join('');
    sel.value = files.some(f => f.name === cur) ? cur : (B().latestName || '');
  }
  async function load(name, force) {
    if (!B() || !B().connected || loading) return;
    name = name || $('ngFile').value || B().latestName;
    if (!name) { $('ngInfo').textContent = 'Chưa có file nào trên hệ thống.'; return; }
    if (!force && loadedFor === name) return;
    if (changes.length) await save();
    if (gcDoi.size) await luuGc();
    loading = true;
    $('ngInfo').textContent = 'Đang đọc file…';
    $('ngDayCard').hidden = true;
    try {
      const [wbr, c, g] = await Promise.all([readWorkbook(name), getJson(CFG_PATH), getJson(GC_PATH)]);
      cfg = Object.assign({}, DEF_CFG, c.data || {}); cfgSha = c.sha;
      gcKhach = g.data || {}; gcSha = g.sha;
      raw = wbr.rows;
      ky = wbr.ky || guessKy(raw, colsOf(raw[0]));
      if (!ky) throw new Error('không xác định được tháng của file');
      storePath = `ngoai-gio/${ky}.json`;
      const s = await getJson(storePath);
      store = norm(s.data); storeSha = s.sha; changes = [];
      rows = buildRows(raw, ky, cfg);
      loadedFor = name; fileName = name;
      chuyenGhiChuCu();
      soVoiLucDuyet();
      if (!curDay || curDay.slice(0, 7) !== ky) curDay = null;
      fillCfg();
      render();
      if (!cfg.nhanVien.length) { $('ngCfgBox').open = true; $('ngCfgMsg').textContent = 'Chưa có danh sách nhân viên được tính — nhập rồi bấm Lưu cài đặt.'; }
    } catch (e) {
      loadedFor = null;
      $('ngInfo').textContent = 'Không đọc được: ' + e.message;
    }
    loading = false;
  }

  // ------------------------------------------------------------ hiển thị
  const visible = r => !!r.nv || $('ngNgoaiDS').checked || daChon(r);
  function render() {
    tinhTien();
    const [y, m] = ky.split('-');
    const inDS = rows.filter(r => r.nv);
    const days = [...new Set(inDS.map(r => r.day))].sort();
    const maxDay = rows.length ? rows[rows.length - 1].day : null;
    $('ngInfo').textContent = `Tháng ${+m}/${y} · dữ liệu đến ${maxDay ? vnDay(maxDay) : '—'} · lưu ở ${storePath}`;
    if (!curDay || !days.includes(curDay)) curDay = days.find(d => !store.duyet[d]) || days[days.length - 1] || null;
    const on = rows.filter(daChon);
    const sum = on.reduce((s, r) => s + ((tien.get(r.key) || {}).tien || 0), 0);
    const nDuyet = days.filter(d => store.duyet[d]).length;
    $('ngTiles').innerHTML = [['Ngày đã duyệt', `${nDuyet}/${days.length}`], ['Lần trả check ngoài giờ', inDS.length], ['Đang tính', on.length], ['Tổng hỗ trợ tháng', money(sum) + 'đ']]
      .map(([a, b]) => `<div class="tile"><div class="tile-label">${a}</div><div class="tile-value">${b}</div></div>`).join('');
    renderCanh();
    const canhNgay = new Set(canhChuaXem().map(c => c.day));
    $('ngDays').innerHTML = days.map(d => {
      const list = inDS.filter(r => r.day === d), chon = list.filter(daChon).length, moi = list.some(isMoi);
      const canh = canhNgay.has(d);
      return `<button type="button" class="ng-day${store.duyet[d] ? ' done' : ''}${moi ? ' moi' : ''}${canh ? ' canh' : ''}${d === curDay ? ' cur' : ''}" data-day="${d}" title="${store.duyet[d] ? 'Đã duyệt ' + esc(store.duyet[d]) : 'Chưa duyệt'}${moi ? ' · có dòng mới sau khi duyệt' : ''}">${store.duyet[d] ? '✓ ' : ''}${vnDM(d)}<small>${thuOf(d)} · ${chon}/${list.length}</small></button>`;
    }).join('') || '<span class="note">Chưa có lần trả check ngoài giờ nào trong tháng.</span>';
    renderDay();
    renderSum();
  }
  function renderDay() {
    if (!curDay) { $('ngDayCard').hidden = true; return; }
    $('ngDayCard').hidden = false;
    const all = rows.filter(r => r.day === curDay);
    const ngoai = all.filter(r => !r.nv).length;
    $('ngNgoaiDSn').textContent = ngoai ? `(${ngoai} dòng)` : '';
    const order = new Map(cfg.nhanVien.map((n, i) => [n.ma, i]));
    const list = all.filter(visible).sort((a, b) => ((order.get(a.nv && a.nv.ma) ?? 999) - (order.get(b.nv && b.nv.ma) ?? 999)) || a.giao.localeCompare(b.giao) || a.tra - b.tra);
    const duyet = store.duyet[curDay];
    $('ngDayTitle').innerHTML = `<span class="step-no">${thuOf(curDay)}</span> ${vnDay(curDay)} <span class="note" style="font-weight:400">· tính khi trả check sau ${mocText(new Date(curDay + 'T00:00:00Z').getUTCDay() === 6 ? cfg.mocThu7 : cfg.mocThuong)}${duyet ? ` · <b style="color:#03543f">đã duyệt ${esc(duyet)}</b>` : ''}</span>`;
    $('ngDuyet').textContent = duyet ? '↺ Bỏ duyệt ngày này' : '✓ Đã duyệt ngày này';
    const opts = ma => `<option value="">—</option>` + cfg.nhanVien.map(n => `<option value="${esc(n.ma)}"${n.ma === ma ? ' selected' : ''}>${esc(n.ten)}</option>`).join('');
    let nOn = 0, sOn = 0;
    $('ngBody').innerHTML = list.map(r => {
      const on = daChon(r), t = tien.get(r.key), ma = tinhCho(r);
      if (on) { nOn++; sOn += t ? t.tien : 0; }
      const tags = [];
      if (!r.nv) tags.push(`<button type="button" class="ng-tag bad" data-them="${esc(r.giao)}" title="Thêm người này vào danh sách được tính">Ngoài danh sách · + Thêm</button>`);
      r.lyDo.forEach(l => tags.push(`<span class="ng-tag bad">${esc(l)}</span>`));
      if (isMoi(r)) tags.push('<span class="ng-tag moi">Mới — có sau khi duyệt</span>');
      canhChuaXem().filter(c => c.key === r.key && c.loai === 'doi').forEach(c => tags.push(`<span class="ng-tag warn">⚠ Khác lúc duyệt: ${esc(c.noiDung)}</span>`));
      if (on && t && t.trung) tags.push('<span class="ng-tag warn">Trùng khách trong ngày — 0đ</span>');
      if (on && t && t.trungDon) tags.push(`<span class="ng-tag warn">Đơn đã thưởng lúc ${vnDM(t.trungDon.day)} ${hm(t.trungDon.tra)} — 0đ</span>`);
      else if (!on && daThuong.has(r.donKey) && daThuong.get(r.donKey) !== r) { const p = daThuong.get(r.donKey); tags.push(`<span class="ng-tag">Đơn đã tính ở lần ${vnDM(p.day)} ${hm(p.tra)}</span>`); }
      if (r.don3) tags.push(`<span class="ng-tag warn">Trả check dồn ${r.don3} khách / 3 phút</span>`);
      if (r.lanDon > 1) tags.push(`<span class="ng-tag">Mã đơn có ${r.lanDon} lần trả check</span>`);
      if (r.nhan !== null && r.nhan !== undefined && dayOf(r.nhan) !== r.day) tags.push(`<span class="ng-tag">Nhận check ${vnDM(dayOf(r.nhan))}</span>`);
      return `<tr class="${on ? 'ng-on' : (r.goiY ? '' : 'ng-off')}" data-key="${esc(r.key)}">
        <td><input type="checkbox" data-tick${on ? ' checked' : ''}${r.khongTinh ? ' disabled title="Trả check không thành công — không tính"' : ''} aria-label="Tính ngoài giờ"></td>
        <td>${hm(r.tra)}</td><td>${esc(r.giao)}</td>
        <td><select data-cho>${opts(ma)}</select></td>
        <td>${r.maDon.split(/\s*,\s*/).map(esc).join('<br>')}</td><td>${esc(r.khach)}</td><td>${esc(r.diaChi)}</td>
        <td>${km1(r.km)}</td><td>${esc(r.xe)}</td><td>${esc(r.tt)}</td>
        <td>${on && t ? money(t.tien) : ''}</td><td>${tags.join(' ')}</td>
        <td><input type="text" class="ng-gc" data-gc value="${esc(ghiChuOf(r))}" title="${esc(ghiChuOf(r))}" placeholder="Ghi chú…" maxlength="300" aria-label="Ghi chú"></td></tr>`;
    }).join('') || '<tr><td colspan="13" class="note" style="text-align:center;padding:18px">Không có dòng nào</td></tr>';
    $('ngFoot').innerHTML = `<td colspan="10" style="text-align:left">Ngày ${vnDM(curDay)}: tính ${nOn}/${list.length} lần</td><td>${money(sOn)}</td><td></td><td></td>`;
  }
  function tongTheoNV() {
    const by = new Map();
    cfg.nhanVien.forEach(n => by.set(n.ma, { ma: n.ma, ten: n.ten, lan: 0, t1: 0, t2: 0, t3: 0, tien: 0 }));
    rows.filter(daChon).forEach(r => {
      const ma = tinhCho(r) || '';
      const k = ma || 'ngoai:' + r.giao;
      if (!by.has(k)) by.set(k, { ma, ten: ma ? tenOf(ma) : r.giao + ' (ngoài DS)', lan: 0, t1: 0, t2: 0, t3: 0, tien: 0 });
      const o = by.get(k), t = tien.get(r.key) || { tien: 0 };
      o.lan++; o.tien += t.tien;
      if (t.tien) { if (r.km <= 2) o.t1++; else if (r.km <= 5) o.t2++; else o.t3++; }
    });
    return [...by.values()];
  }
  function renderSum() {
    const list = tongTheoNV();
    const trongDS = new Set(cfg.nhanVien.map(n => n.ma));
    $('ngSum').innerHTML = list.map(o => `<tr><td>${esc(o.ma)}</td><td>${esc(o.ten)}</td><td>${o.lan}</td><td>${o.t1}</td><td>${o.t2}</td><td>${o.t3}</td><td><b>${money(o.tien)}</b></td>
      <td>${o.ma && trongDS.has(o.ma) ? `<button type="button" class="ng-bo" data-bo="${esc(o.ma)}" title="Bỏ khỏi danh sách được tính">Bỏ</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="8" class="note" style="text-align:center;padding:18px">Chưa có nhân viên</td></tr>';
    const s = k => list.reduce((a, o) => a + o[k], 0);
    $('ngSumFoot').innerHTML = `<td colspan="2">Tổng cộng</td><td>${s('lan')}</td><td>${s('t1')}</td><td>${s('t2')}</td><td>${s('t3')}</td><td>${money(s('tien'))}</td><td></td>`;
    goiYTen();
  }

  // ------------------------------------------------------------ thao tác
  $('ngFile').addEventListener('change', () => load($('ngFile').value));
  $('ngReload').addEventListener('click', () => load($('ngFile').value, true));
  $('ngNgoaiDS').addEventListener('change', renderDay);
  $('ngDays').addEventListener('click', e => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    curDay = b.dataset.day; render();
  });
  $('ngBody').addEventListener('change', e => {
    const tr = e.target.closest('tr[data-key]');
    if (!tr) return;
    const r = rows.find(x => x.key === tr.dataset.key);
    if (!r) return;
    if (e.target.hasAttribute('data-gc')) {   // ghi chú: chỉ lưu, không vẽ lại (để con trỏ không nhảy)
      const v = e.target.value.trim().replace(/\s+/g, ' ');
      if (store.ghiChu[r.key] !== undefined) { set('ghiChu', r.key, undefined); scheduleSave(); }
      if (!datGhiChuKhach(r, v) && v) { set('ghiChu', r.key, v); scheduleSave(); }   // dòng không có tên khách
      e.target.value = v; e.target.title = v;
      // các dòng khác của cùng khách đang hiện: cập nhật luôn
      const k = khachKey(r);
      if (k) $('ngBody').querySelectorAll('tr[data-key]').forEach(t2 => {
        if (t2 === tr) return;
        const r2 = rows.find(x => x.key === t2.dataset.key);
        if (r2 && khachKey(r2) === k) { const i = t2.querySelector('[data-gc]'); i.value = ghiChuOf(r2); i.title = i.value; }
      });
      return;
    }
    if (e.target.hasAttribute('data-tick')) {
      const v = e.target.checked;
      set('chon', r.key, v === r.goiY && !store.duyet[r.day] ? undefined : (v ? 1 : 0));
      if (store.duyet[r.day]) henTinhLai();
      if (v && !tinhCho(r)) saveMsg('Dòng này chưa có người — chọn ở cột "Tính cho".', true);
    } else if (e.target.hasAttribute('data-cho')) {
      const v = e.target.value;
      set('tinhCho', r.key, v === (r.nv ? r.nv.ma : '') ? undefined : v);
    } else return;
    scheduleSave(); render();
  });
  $('ngBody').addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.hasAttribute('data-gc')) { e.preventDefault(); e.target.blur(); }
  });
  const dayRows = () => rows.filter(r => r.day === curDay && visible(r));
  $('ngTheoDeXuat').addEventListener('click', () => {
    if (!curDay) return;
    const daDuyet = !!store.duyet[curDay];
    rows.filter(r => r.day === curDay).forEach(r => set('chon', r.key, daDuyet ? (r.goiY ? 1 : 0) : undefined));
    if (daDuyet) henTinhLai();
    scheduleSave(); render();
  });
  $('ngBoHet').addEventListener('click', () => {
    if (!curDay) return;
    dayRows().forEach(r => set('chon', r.key, 0));
    if (store.duyet[curDay]) henTinhLai();
    scheduleSave(); render();
  });
  $('ngDuyet').addEventListener('click', () => {
    if (!curDay) return;
    if (store.duyet[curDay]) {
      if (!confirm(`Bỏ duyệt ngày ${vnDay(curDay)}? Các tick vẫn giữ nguyên.`)) return;
      set('duyet', curDay, undefined);
    } else {
      // chốt tick của cả ngày: dòng mới xuất hiện sau này sẽ được đánh dấu "Mới"
      rows.filter(r => r.day === curDay).forEach(r => set('chon', r.key, daChon(r) ? 1 : 0));
      chupNgay(curDay);   // mốc để so khi nạp file sau
      set('duyet', curDay, nowText());
      const days = [...new Set(rows.filter(r => r.nv).map(r => r.day))].sort();
      const next = days.find(d => d > curDay && !store.duyet[d]) || days.find(d => !store.duyet[d]);
      if (next) curDay = next;
    }
    henTinhLai();
    scheduleSave(); render();
    window.scrollTo({ top: $('ngCard').offsetTop - 10, behavior: 'smooth' });
  });

  // ------------------------------------------------------------ cài đặt
  function fillCfg() {
    $('ngMocThuong').value = cfg.mocThuong; $('ngMocThu7').value = cfg.mocThu7;
    const t = cfg.mucHoTro.slice().sort((a, b) => (a.denKm === null ? 1e9 : a.denKm) - (b.denKm === null ? 1e9 : b.denKm));
    $('ngTien1').value = (t[0] || {}).tien ?? ''; $('ngTien2').value = (t[1] || {}).tien ?? ''; $('ngTien3').value = (t[2] || {}).tien ?? '';
    $('ngBoMa').value = (cfg.boMaDon || []).join(', ');
    $('ngChiXeMay').checked = !!cfg.chiXeMay;
    $('ngBuTru').checked = cfg.donDaTickDuocBuTru === true;
    $('ngNV').value = cfg.nhanVien.map(n => `${n.ma}\t${n.ten}`).join('\n');
  }
  // ghi cau-hinh.json (thử lại 1 lần nếu máy khác vừa lưu), rồi tính lại đề xuất + báo cáo
  async function luuCfg(next) {
    try { cfgSha = await putJson(CFG_PATH, next, cfgSha, 'Ngoai gio: cap nhat cai dat (tu web)'); }
    catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      cfgSha = (await getJson(CFG_PATH)).sha;
      cfgSha = await putJson(CFG_PATH, next, cfgSha, 'Ngoai gio: cap nhat cai dat (tu web)');
    }
    cfg = next;
    fillCfg();
    if (raw) { rows = buildRows(raw, ky, cfg); render(); }
    henTinhLai();
  }

  // ------------------------------------------------------------ thêm / bỏ nhân viên
  // gợi ý: tên ở cột Người giao hàng của file tháng chưa có trong danh sách (nhiều lần ngoài giờ lên trước)
  function goiYTen() {
    if (!raw) { $('ngTenGoiY').innerHTML = ''; return; }
    const c = colsOf(raw[0]), co = new Set(cfg.nhanVien.map(n => fold(n.ten)));
    const dem = new Map();
    for (let i = 1; i < raw.length; i++) {
      const t = raw[i] && raw[i][c.giao] ? String(raw[i][c.giao]).trim().replace(/\s+/g, ' ') : '';
      if (t && !co.has(fold(t)) && !dem.has(fold(t))) dem.set(fold(t), { ten: t, lan: 0 });
    }
    rows.forEach(r => { const o = dem.get(fold(r.giao)); if (o) o.lan++; });
    $('ngTenGoiY').innerHTML = [...dem.values()].sort((a, b) => b.lan - a.lan || a.ten.localeCompare(b.ten, 'vi'))
      .map(o => `<option value="${esc(o.ten)}">${o.lan ? o.lan + ' lần ngoài giờ tháng này' : 'chưa có lần ngoài giờ'}</option>`).join('');
  }
  const coTrongFile = ten => {
    if (!raw) return true;
    const c = colsOf(raw[0]), f = fold(ten);
    for (let i = 1; i < raw.length; i++) if (raw[i] && fold(raw[i][c.giao]) === f) return true;
    return false;
  };
  $('ngAddTen').addEventListener('input', () => {
    const f = fold($('ngAddTen').value), n = cfg.nhanVien.find(x => fold(x.ten) === f);
    $('ngAddMsg').textContent = n ? `Đã có trong danh sách: ${n.ma} · ${n.ten}` : '';
  });
  $('ngAddBtn').addEventListener('click', async () => {
    const msg = $('ngAddMsg');
    const ma = $('ngAddMa').value.trim(), ten = $('ngAddTen').value.trim().replace(/\s+/g, ' ');
    if (!/^\d{3,8}$/.test(ma)) { msg.textContent = 'Mã NV chỉ gồm số (3–8 chữ số).'; $('ngAddMa').focus(); return; }
    if (!ten) { msg.textContent = 'Nhập họ và tên.'; $('ngAddTen').focus(); return; }
    const trungMa = cfg.nhanVien.find(n => n.ma === ma), trungTen = cfg.nhanVien.find(n => fold(n.ten) === fold(ten));
    if (trungMa) { msg.textContent = `Mã ${ma} đã có: ${trungMa.ten}.`; return; }
    if (trungTen) { msg.textContent = `${trungTen.ten} đã có trong danh sách (mã ${trungTen.ma}).`; return; }
    const lech = !coTrongFile(ten);
    if (lech && !confirm(`Không thấy "${ten}" ở cột Người giao hàng của file tháng này.\nTên phải viết đúng như trên app thì mới khớp. Vẫn thêm?`)) return;
    $('ngAddBtn').disabled = true; msg.textContent = '⏳ Đang lưu…';
    try {
      await luuCfg(Object.assign({}, cfg, { nhanVien: [...cfg.nhanVien, { ma, ten }] }));
      $('ngAddMa').value = ''; $('ngAddTen').value = '';
      // ngày đã duyệt đã chốt tick (người ngoài DS lúc đó = không tick): hỏi có tick luôn không
      const cu = rows.filter(r => r.nv && r.nv.ma === ma && store.duyet[r.day] && store.chon[r.key] === 0 && r.goiY);
      const moi = rows.filter(r => r.nv && r.nv.ma === ma && !store.duyet[r.day] && daChon(r)).length;
      msg.innerHTML = `✓ Đã thêm <b>${esc(ma)} · ${esc(ten)}</b>${lech ? ' (tên chưa thấy trong file)' : ''}. ` +
        `${moi ? `Đã tick sẵn ${moi} lần ở các ngày chưa duyệt.` : ''}` +
        (cu.length ? ` <button type="button" class="ng-bo" style="color:#1e429f" id="ngAddCu">Tick luôn ${cu.length} lần ở các ngày đã duyệt</button>` : '');
      if (cu.length) $('ngAddCu').addEventListener('click', () => {
        cu.forEach(r => set('chon', r.key, 1));
        henTinhLai(); scheduleSave(); render();
        msg.innerHTML = `✓ Đã thêm <b>${esc(ma)} · ${esc(ten)}</b> và tick ${cu.length} lần ở các ngày đã duyệt.`;
      }, { once: true });
    } catch (e) { msg.textContent = '❌ Lưu thất bại: ' + e.message; }
    finally { $('ngAddBtn').disabled = false; }
  });
  $('ngSum').addEventListener('click', async e => {
    const b = e.target.closest('[data-bo]');
    if (!b) return;
    const n = cfg.nhanVien.find(x => x.ma === b.dataset.bo);
    if (!n || !confirm(`Bỏ ${n.ten} (${n.ma}) khỏi danh sách được tính ngoài giờ?\nNgày chưa duyệt sẽ thôi tick sẵn; ngày đã duyệt giữ nguyên tick.`)) return;
    b.disabled = true;
    try {
      await luuCfg(Object.assign({}, cfg, { nhanVien: cfg.nhanVien.filter(x => x.ma !== n.ma) }));
      $('ngAddMsg').textContent = `✓ Đã bỏ ${n.ma} · ${n.ten} khỏi danh sách.`;
    } catch (err) { b.disabled = false; $('ngAddMsg').textContent = '❌ Lưu thất bại: ' + err.message; }
  });
  $('ngBody').addEventListener('click', e => {
    const b = e.target.closest('[data-them]');
    if (!b) return;
    $('ngAddTen').value = b.dataset.them; $('ngAddMa').value = '';
    $('ngAddMsg').textContent = `Nhập mã NV cho ${b.dataset.them} rồi bấm "Thêm vào danh sách".`;
    $('ngAddBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => $('ngAddMa').focus(), 300);
  });

  $('ngCfgSave').addEventListener('click', async () => {
    const msg = $('ngCfgMsg');
    const nv = [], bad = [];
    $('ngNV').value.split('\n').map(s => s.trim()).filter(Boolean).forEach(line => {
      const m = line.match(/^(\d{3,8})[\s,;|-]+(.+)$/);
      if (m) nv.push({ ma: m[1], ten: m[2].trim().replace(/\s+/g, ' ') }); else bad.push(line);
    });
    if (bad.length) { msg.textContent = 'Dòng chưa đúng dạng "Mã NV  Họ tên": ' + bad.slice(0, 3).join(' · '); return; }
    const sec = v => /^\d{1,2}:\d{2}(:\d{2})?$/.test(v) ? (v.length === 5 ? v + ':00' : v) : null;
    const m1 = sec($('ngMocThuong').value), m7 = sec($('ngMocThu7').value);
    if (!m1 || !m7) { msg.textContent = 'Mốc giờ chưa đúng.'; return; }
    const tiers = [Number($('ngTien1').value), Number($('ngTien2').value), Number($('ngTien3').value)];
    if (tiers.some(v => !(v >= 0))) { msg.textContent = 'Mức hỗ trợ phải là số.'; return; }
    const next = Object.assign({}, cfg, {
      nhanVien: nv, mocThuong: m1, mocThu7: m7,
      mucHoTro: [{ denKm: 2, tien: tiers[0] }, { denKm: 5, tien: tiers[1] }, { denKm: null, tien: tiers[2] }],
      boMaDon: $('ngBoMa').value.split(/[,;\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean),
      chiXeMay: $('ngChiXeMay').checked, donDaTickDuocBuTru: $('ngBuTru').checked,
    });
    msg.textContent = '⏳ Đang lưu…';
    try {
      await luuCfg(next);
      msg.textContent = `✓ Đã lưu: ${nv.length} nhân viên. Đề xuất đã tính lại theo cài đặt mới.`;
    } catch (e) { msg.textContent = '❌ Lưu thất bại: ' + e.message; }
  });

  // ------------------------------------------------------------ xuất Excel theo mẫu sheet "Ngoài giờ"
  $('ngXuat').addEventListener('click', () => {
    if (!rows.length && !cfg.nhanVien.length) return;
    const XL = window.XLSX, [y, m] = ky.split('-');
    const ws = {}, merges = [];
    let maxR = 0;
    const bd = { top: { style: 'thin', color: { rgb: 'BFBFBF' } }, bottom: { style: 'thin', color: { rgb: 'BFBFBF' } }, left: { style: 'thin', color: { rgb: 'BFBFBF' } }, right: { style: 'thin', color: { rgb: 'BFBFBF' } } };
    const H = { font: { bold: true }, fill: { fgColor: { rgb: 'D9E1F2' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bd };
    const T = { font: { bold: true }, fill: { fgColor: { rgb: 'FFF2CC' } }, border: bd };
    const put = (r, c, v, st, z) => {
      if (v === null || v === undefined || v === '') { if (st) ws[XL.utils.encode_cell({ r, c })] = { t: 's', v: '', s: st }; return; }
      const cellv = typeof v === 'number' ? { t: 'n', v } : { t: 's', v: String(v) };
      const s = Object.assign({ border: bd }, st || {});
      if (z) { cellv.z = z; s.numFmt = z; }
      cellv.s = s;
      ws[XL.utils.encode_cell({ r, c })] = cellv;
      if (r > maxR) maxR = r;
    };
    const days = [...new Set(rows.filter(r => r.nv).map(r => r.day))].sort();
    put(0, 0, `TỔNG HỢP GIAO HÀNG NGOÀI GIỜ THÁNG ${+m}/${y}_ CHI NHÁNH HỒ CHÍ MINH`, { font: { bold: true, sz: 14 }, alignment: { horizontal: 'center' }, border: {} });
    merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 17 } });
    const maxDay = rows.length ? rows[rows.length - 1].day : null;
    put(1, 0, `Từ file ${fileName} · dữ liệu đến ${maxDay ? vnDay(maxDay) : '—'} · đã duyệt ${days.filter(d => store.duyet[d]).length}/${days.length} ngày · xuất lúc ${nowText()}`, { font: { italic: true, color: { rgb: '666666' } }, border: {} });
    // tổng theo nhân viên
    put(3, 1, 'Mã Nhân Viên', H); put(3, 2, 'Họ Và Tên', H); put(3, 3, `Tổng tháng ${+m}/${y}`, H); put(3, 4, 'Số lần tính', H);
    put(3, 7, 'Mốc giờ', H); merges.push({ s: { r: 3, c: 7 }, e: { r: 3, c: 9 } });
    put(4, 7, 'Thứ 2-6'); put(4, 9, mocSec(cfg.mocThuong) / 86400, null, 'hh:mm');
    put(5, 7, 'Thứ 7'); put(5, 9, mocSec(cfg.mocThu7) / 86400, null, 'hh:mm');
    const sumList = tongTheoNV();
    let r = 4;
    sumList.forEach(o => { put(r, 1, o.ma); put(r, 2, o.ten); put(r, 3, o.tien, null, '#,##0'); put(r, 4, o.lan); r++; });
    put(r, 1, 'TỔNG CỘNG', T); put(r, 2, '', T); put(r, 3, sumList.reduce((a, o) => a + o.tien, 0), T, '#,##0'); put(r, 4, sumList.reduce((a, o) => a + o.lan, 0), T);
    r = Math.max(r + 2, 8);
    // chi tiết
    const head = ['STT', 'Mã Nhân Viên', 'Họ Và Tên', 'Mã Hóa Đơn/Mã đơn hàng', 'Tên Khách Hàng', 'Thời gian nhận Check', 'Thời gian trả Check', 'Thời gian nhận', 'NGÀY TRẢ CHECK', 'Thời gian trả check', 'PHỤ', 'ĐẠT/KO ĐẠT', 'Thứ ngày', 'Địa điểm chuyển hàng', 'Số KM', 'Mức Hỗ Trợ', 'Lệch ngày', 'Phương tiện', 'Người giao (trên app)', 'Ghi chú'];
    head.forEach((h, c) => put(r, c, h, H));
    const order = new Map(cfg.nhanVien.map((n, i) => [n.ma, i]));
    const det = rows.filter(daChon).map(x => ({ x, ma: tinhCho(x) })).sort((a, b) => ((order.get(a.ma) ?? 999) - (order.get(b.ma) ?? 999)) || a.x.giao.localeCompare(b.x.giao) || a.x.tra - b.x.tra);
    let stt = 0, tong = 0;
    det.forEach(({ x, ma }) => {
      r++; stt++;
      const t = tien.get(x.key) || { tien: 0 };
      tong += t.tien;
      const traDay = Math.floor(x.tra / 86400) * 86400;
      put(r, 0, stt); put(r, 1, ma); put(r, 2, ma ? tenOf(ma) : x.giao); put(r, 3, x.maDon); put(r, 4, x.khach);
      if (x.nhan !== null && x.nhan !== undefined) { put(r, 5, serial(x.nhan), null, 'dd/mm/yyyy hh:mm:ss'); put(r, 7, (((x.nhan % 86400) + 86400) % 86400) / 86400, null, 'hh:mm:ss'); }
      put(r, 6, serial(x.tra), null, 'dd/mm/yyyy hh:mm:ss');
      put(r, 8, serial(traDay), null, 'dd/mm/yyyy');
      put(r, 9, (x.tra - traDay) / 86400, null, 'hh:mm:ss');
      put(r, 10, x.moc / 86400, null, 'hh:mm:ss');
      put(r, 11, 'Đạt');
      put(r, 12, new Date(x.tra * 1000).getUTCDay() + 1);
      put(r, 13, x.diaChi); put(r, 14, x.km, null, '0.00'); put(r, 15, t.tien, null, '#,##0');
      if (x.nhan !== null && x.nhan !== undefined) put(r, 16, Math.max(0, Math.floor((x.tra - x.nhan) / 86400)));
      put(r, 17, x.xe); put(r, 18, x.giao);
      put(r, 19, [ghiChuOf(x), t.trung ? 'Trùng khách trong ngày' : '', t.trungDon ? `Đơn đã thưởng lúc ${vnDM(t.trungDon.day)} ${hm(t.trungDon.tra)}` : '', ma && x.nv && ma !== x.nv.ma ? 'Đổi người tính' : ''].filter(Boolean).join('; '));
    });
    r++;
    put(r, 0, 'TỔNG CỘNG', T); for (let c = 1; c < 15; c++) put(r, c, '', T);
    merges.push({ s: { r, c: 0 }, e: { r, c: 14 } });
    put(r, 15, tong, T, '#,##0');
    ws['!ref'] = XL.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: 19 } });
    ws['!merges'] = merges;
    ws['!cols'] = [6, 12, 24, 30, 40, 19, 19, 10, 12, 10, 9, 10, 8, 40, 8, 12, 9, 11, 22, 45].map(w => ({ wch: w }));
    const wb = XL.utils.book_new();
    XL.utils.book_append_sheet(wb, ws, `Ngoài giờ T${+m}.${y}`);
    const out = XL.write(wb, { bookType: 'xlsx', type: 'array' });
    B().saveBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `Ngoài giờ T${+m}.${y}.xlsx`);
  });

  // ------------------------------------------------------------ nối với trang
  document.addEventListener('kvh:ngoai-gio', () => { fillFiles(); load($('ngFile').value); });
  document.addEventListener('kvh:data-changed', () => { loadedFor = null; });
})();
