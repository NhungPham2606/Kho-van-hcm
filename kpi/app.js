// Trang "Tổng hợp KPIs": danh sách NV theo kỳ, nạp nhiều file KPIs con (Excel Kho / PDF Kế toán),
// nhập điểm trừ, xếp loại + mức thưởng, dashboard, xuất Excel theo mẫu sheet "VP.HCM", xuất ảnh.
// Lưu theo kỳ trong trình duyệt và (nếu đã kết nối token) đồng bộ lên kho riêng tư thư mục kpi/.
(function () {
  'use strict';
  const root = document.getElementById('tk');
  if (!root) return;
  const K = window.KPI;
  const OWNER = root.dataset.owner, REPO = root.dataset.repo, DIR = root.dataset.dir;
  const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
  const LS_KEY = 'kvh-kpi-v1', LS_SEL = 'kvh-kpi-sel', TOKEN_KEY = 'kvh-gh-token';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const vnd = n => Math.round(n || 0).toLocaleString('vi-VN');
  const fmtD = n => (n === '' || n === null || n === undefined || !n) ? '' : String(Math.round(n * 100) / 100).replace('.', ',');
  const msg = (el, html, ok) => { if (el) el.innerHTML = html ? `<div class="${ok ? 'tk-okmsg' : 'tk-err'}">${html}</div>` : ''; };
  const kyLabel = k => /^\d{4}-\d{2}$/.test(k) ? `T${Number(k.slice(5))}/${k.slice(0, 4)}` : k;
  const pad2 = n => (n < 10 ? '0' : '') + n;

  // ------------------------------------------------------------ lưu trữ + đồng bộ
  let archive = {}; try { archive = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) {}
  let sel = ''; try { sel = localStorage.getItem(LS_SEL) || ''; } catch (e) {}
  let token = ''; try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
  const repoSha = {}, timers = {};
  // có token: chỉ tự sửa dữ liệu (vd tự thêm NV từ file) sau khi đã lấy bản trên hệ thống về, kẻo đóng dấu bản cũ trên máy là mới nhất
  let daPull = !token;
  let syncMsg = token ? 'Đang đồng bộ với hệ thống…' : 'Chưa kết nối hệ thống — dữ liệu chỉ lưu trên trình duyệt của máy này (kết nối ở Báo cáo giao hàng → Cập nhật dữ liệu).';
  const persist = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(archive)); localStorage.setItem(LS_SEL, sel); } catch (e) {} };
  async function gh(path, opts = {}) {
    const res = await fetch(API + path, { ...opts, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(opts.headers || {}) } });
    if (!res.ok) { let m = res.status + ''; try { m = (await res.json()).message || m; } catch (e) {} const err = new Error(m); err.status = res.status; throw err; }
    return res.status === 204 ? null : res.json();
  }
  const b64enc = t => { const b = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
  async function pull() {
    if (!token) return;
    try {
      let items = []; try { items = await gh(`/contents/${DIR}?ref=main&t=${Date.now()}`); } catch (e) { if (e.status !== 404) throw e; }
      for (const it of items.filter(i => /^\d{4}-\d{2}\.json$/.test(i.name))) {
        const k = it.name.replace('.json', ''); repoSha[k] = it.sha;
        const remote = JSON.parse(b64dec((await gh(`/contents/${DIR}/${it.name}?ref=main`)).content || '') || '{}');
        if (!archive[k] || (remote.savedAt || '') >= (archive[k].savedAt || '')) archive[k] = remote;
        else save(k, 0); // bản trên máy mới hơn (lần lưu trước bị lỗi) -> đẩy lên
      }
      for (const k of Object.keys(archive)) if (!repoSha[k]) save(k, 0);
      carryTs(); daPull = true;
      syncMsg = 'Đã đồng bộ với hệ thống — mở trên máy khác cũng thấy.'; persist(); renderAll();
    } catch (e) { syncMsg = 'Không đồng bộ được với hệ thống: ' + e.message + '. Dữ liệu vẫn lưu trên máy này.'; renderTop(); }
  }
  const saving = {}, saveAgain = {};
  function save(k, delay = 1200) {
    if (!token) return;
    clearTimeout(timers[k]);
    timers[k] = setTimeout(() => putKy(k), delay);
  }
  async function putKy(k) {
    if (!archive[k]) return;
    if (saving[k]) { saveAgain[k] = true; return; }
    saving[k] = true;
    const path = `/contents/${DIR}/${k}.json`;
    try {
      for (let lan = 0; lan < 3; lan++) {
        const body = { message: `KPIs ${k} (tu web)`, content: b64enc(JSON.stringify(archive[k])), branch: 'main' };
        if (repoSha[k]) body.sha = repoSha[k];
        try {
          const r = await gh(path, { method: 'PUT', body: JSON.stringify(body) });
          repoSha[k] = r.content.sha; syncMsg = `Đã lưu kỳ ${kyLabel(k)} lên hệ thống lúc ${new Date().toLocaleTimeString('vi-VN')}.`;
          break;
        } catch (e) {
          if ((e.status === 409 || e.status === 422) && lan < 2) {
            try { repoSha[k] = (await gh(`${path}?ref=main&t=${Date.now()}`)).sha; } catch (e2) { if (e2.status === 404) delete repoSha[k]; else throw e2; }
            continue;
          }
          throw e;
        }
      }
    } catch (e) { syncMsg = `Chưa lưu được kỳ ${kyLabel(k)} lên hệ thống (${e.message}). Thử thao tác lại hoặc tải lại trang.`; }
    saving[k] = false;
    renderTop();
    if (saveAgain[k]) { saveAgain[k] = false; putKy(k); }
  }
  const touch = k => { archive[k].savedAt = new Date().toISOString(); persist(); save(k); };

  // ------------------------------------------------------------ trạng thái
  const kys = () => Object.keys(archive).sort().reverse();
  const cur = () => archive[sel] ? sel : (kys()[0] || '');
  let rows = null, startOpen = false;
  const TABS = ['tong-hop', 'dashboard', 'file-kpi', 'di-muon', 'bao-cao', 'danh-sach', 'cai-dat'];
  const tab = () => TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tong-hop';
  // ---- ngày phép từ trang Chấm công (cột P của sheet tháng, theo Mã NV)
  const CC_LS = 'kvh-chamcong-v1', ccRemote = {};
  function ccSheet(k) {
    let loc = null; try { loc = (JSON.parse(localStorage.getItem(CC_LS) || '{}'))[k] || null; } catch (e) {}
    const rem = ccRemote[k] || null;
    return loc && rem ? ((rem.savedAt || '') > (loc.savedAt || '') ? rem : loc) : (loc || rem);
  }
  async function pullCC(k) {
    if (!token || !k || k in ccRemote) return;
    ccRemote[k] = null;
    try { const m = await gh(`/contents/cham-cong/${k}.json?ref=main&t=${Date.now()}`); ccRemote[k] = JSON.parse(b64dec(m.content || '') || 'null'); renderAll(); } catch (e) {}
  }
  function phepCC(k) {
    const CC = window.CC; if (!CC) return {};
    const sh0 = ccSheet(k); if (!sh0) return {};
    const sh = JSON.parse(JSON.stringify(sh0));
    if (sh.ky >= '2026-09' && CC.normCodes) CC.normCodes(sh);
    if (CC.autoFill) CC.autoFill(sh);
    const ev = CC.evaluator({ [sh.id]: sh }), out = {};
    sh.rows.forEach((r, i) => {
      if (r.t !== 'nv') return;
      const so = Number(ev.tailVal(sh, 8 + i, CC.T.P)) || 0;
      if (!so) return;
      const ngay = r.d.map((v, j) => {
        const p = String(v || '').toLowerCase().split('/').find(x => x === 'p' || x === 'p.s' || x === 'p.c');
        return p ? `${j + 1}${p === 'p' ? '' : p === 'p.s' ? ' sáng' : ' chiều'}` : '';
      }).filter(Boolean);
      out[r.ma] = { so, ngay: ngay.length ? 'ngày ' + ngay.join(', ') + `/${sh.thang}` : '' };
    });
    return out;
  }
  let ccInfo = '';
  // người có file KPIs mà chưa có trong danh sách kỳ (nhân viên mới chưa có trong file tổng hợp) -> tự thêm theo bảng chấm công
  // dòng nhân viên của bảng chấm công cùng tháng: [{ma, ten, pb, cv, ghiChu}] hoặc null nếu chưa có
  function ccRows(k) {
    const sh = ccSheet(k); if (!sh || !sh.rows) return null;
    return sh.rows.filter(r => r && r.t === 'nv').map(r => ({ ma: r.ma, ten: r.ten, pb: r.pb, cv: r.cv, ghiChu: (r.tail || []).map(x => x && typeof x.v === 'string' ? x.v : '').join(' ') }));
  }
  // danh sách kỳ liền trước (tháng trước) nếu đã lưu — để biết ai đã có trong bảng KPIs tháng trước (tháng thử việc đầu)
  function rosterTruoc(k) {
    const y = +k.slice(0, 4), m = +k.slice(5, 7), p = m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`;
    return archive[p] && (archive[p].roster || []).length ? archive[p].roster : null;
  }
  function themTuFile(k) {
    const e = archive[k]; if (!daPull || !e || !(e.files || []).length) return;
    const cc = ccRows(k); if (!cc) return;
    const kq = K.nvTuFile(e.roster || [], e.files, cc, k, e.khongTuThem || [], rosterTruoc(k));
    if (kq.them.length) { e.roster = kq.roster; touch(k); }
  }
  // TV1 trong file tổng hợp: đối chiếu kỳ trước / ngày nhận việc (TV1 chép nhầm từ tháng trước -> TV2); lưu ngày nhận việc của người thử việc
  function doiChieu(k) {
    const e = archive[k]; if (!daPull || !e || !(e.roster || []).length) return;
    if (K.doiChieuTV(e.roster, ccRows(k), k, rosterTruoc(k)).length) touch(k);
  }
  const loaiChu = l => l === 'TV1' ? 'TV tháng đầu (không thưởng)' : l === 'TV2' ? 'TV từ tháng 2 (có thưởng)' : 'CT';
  function recompute() {
    const k = cur(); if (!k) { rows = null; return; }
    pullCC(k); themTuFile(k); doiChieu(k);
    const pc = phepCC(k); const sh = ccSheet(k);
    ccInfo = sh ? `Ngày phép lấy tự động từ bảng chấm công "${sh.ten}" (${Object.keys(pc).length} người có phép) — gõ số khác vào ô để sửa tay, xóa trống để lấy lại số từ chấm công.` : `Chưa có bảng chấm công tháng ${kyLabel(k)} (trang Chấm Công) — nhập ngày phép tay.`;
    rows = K.compute(archive[k].roster || [], archive[k].files || [], archive[k].inputs || {}, k, pc, muonCua(k));
  }
  // cho mục Tổng hợp quý: bảng đã tính của 1 kỳ đã lưu (cùng cách tính bảng tháng)
  window.KPI_rowsOf = k => archive[k] ? K.compute(archive[k].roster || [], archive[k].files || [], archive[k].inputs || {}, k, phepCC(k), muonCua(k)) : null;
  // điểm trừ đi muộn của kỳ (tab "Trừ điểm đi muộn") -> { maNV: { lan, diem, ngay } }
  function muonCua(k) { return K.gopDiMuon(((archive[k] || {}).diMuon || {}).ds); }
  const groupsOf = list => { const g = []; list.forEach(e => { if (!g.includes(e.group)) g.push(e.group); }); return g; };
  function filt(list) {
    const g = $('fGroup').value, q = $('fSearch').value.trim().toLowerCase();
    return list.filter(r => (!g || r.group === g) && (!q || r.ma.includes(q) || r.ten.toLowerCase().includes(q)));
  }
  // tạo kỳ mới: chép danh sách kỳ gần nhất; TV1 -> TV2
  function ensureKy(k) {
    if (archive[k]) return archive[k];
    const prev = kys().find(x => x < k) || kys()[0];
    const roster = prev ? (archive[prev].roster || []).map(e => { const c = Object.assign({}, e, { loai: e.loai === 'TV1' ? 'TV2' : e.loai }, e.ts ? { ts: Object.assign({}, e.ts) } : {}); delete c.tsOff; delete c.tuDong; delete c.kiemTV; delete c.tvSua; return c; }) : [];
    archive[k] = { roster, files: [], inputs: {} };
    return archive[k];
  }
  // nghỉ thai sản tick 1 lần là đi theo các kỳ sau (kể cả khi danh sách kỳ sau được nạp lại từ file tổng hợp),
  // đến khi qua ngày đi làm lại. Bỏ tick tay ở một kỳ (tsOff) thì kỳ đó không tự tick lại.
  // Có token thì chỉ gọi sau khi pull() xong, để không đẩy bản cũ trên máy đè lên hệ thống.
  function carryTs() {
    const ks = kys().reverse(), doi = [];
    ks.forEach((k, i) => {
      const dau = `${k}-01`; let co = false;
      (archive[k].roster || []).forEach(e => {
        if (e.tsOff) return;
        let tr = null;
        for (let j = i - 1; j >= 0 && !tr; j--) tr = (archive[ks[j]].roster || []).find(x => x.ma === e.ma);
        const p = tr && tr.ts;
        if (!p || !p.on || (p.den && p.den < dau)) return;
        // tick lại ở kỳ này mà chưa nhập ngày (mặc định ngày 1) -> dùng ngày nghỉ thật của kỳ trước
        const macDinh = e.ts && e.ts.on && !e.ts.den && e.ts.tu === dau && p.tu && p.tu < dau;
        if (!e.ts || macDinh) { e.ts = Object.assign({}, p); co = true; }
      });
      if (co) doi.push(k);
    });
    doi.forEach(touch);
  }
  // sửa ngày / bỏ tick ở một kỳ -> các kỳ sau đang mang đúng bản cũ đó cũng đổi theo
  function doiTsKySau(k, ma, cu, moi) {
    if (!cu) return;
    for (const x of kys().filter(v => v > k).reverse()) {
      const e = (archive[x].roster || []).find(v => v.ma === ma);
      if (!e || !e.ts || e.ts.tu !== cu.tu || (e.ts.den || '') !== (cu.den || '')) break;
      if (moi) e.ts = Object.assign({}, moi); else delete e.ts;
      touch(x);
    }
  }

  // ------------------------------------------------------------ render
  function renderTop() {
    const has = !!(rows && cur()), quy = location.hash === '#tong-hop-quy';
    $('tkQuy').hidden = !quy;
    if (quy) { $('tkTop').hidden = $('tkStart').hidden = $('tkMainView').hidden = true; if (window.KPI_quyRender) window.KPI_quyRender(); return; }
    $('tkTop').hidden = !has;
    $('tkStart').hidden = has && !startOpen;
    $('startCancelRow').hidden = !has;
    $('tkMainView').hidden = !has;
    const k = cur(), e = k ? archive[k] : null;
    $('rosterInfo').textContent = e && e.roster && e.roster.length ? `Kỳ ${kyLabel(k)} đang có ${e.roster.length} nhân viên.` : 'Chưa có danh sách nhân viên.';
    $('filesInfo').textContent = e && e.files ? `Kỳ ${kyLabel(k)} đã nạp ${e.files.length} file.` : '';
    const mk = bcMau(k);
    $('bcInfo').innerHTML = e && e.bc ? `✓ Kỳ ${kyLabel(k)} đã có sheet <b>${esc(e.bc.sheet)}</b>${(e.bc.them || []).map(t => ` + <b>${esc(t)}</b>`).join('')} (từ "${esc(e.bc.file)}") — khi Xuất Excel đổi sang tuần của ${kyLabel(k)} và điền số ở tab <a href="#bao-cao">Thống kê báo cáo</a> · <a href="#" data-bcbo="1">bỏ sheet này</a>`
      : mk ? `Kỳ ${kyLabel(k)} dùng mẫu sheet <b>${esc(archive[mk].bc.sheet)}</b> của kỳ ${kyLabel(mk)} (xuất ra đổi tên "${bcViDu(k)}", tuần của ${kyLabel(k)}). Thả file khác vào đây nếu mẫu tháng này thay đổi.`
      : (k ? `Kỳ ${kyLabel(k)} chưa có sheet BC — file Excel xuất ra chỉ có sheet VP.HCM.` : '');
    if (!has) return;
    $('tkChips').innerHTML = kys().map(x => `<button type="button" class="b sm${x === k ? ' pri' : ''}" data-ky="${x}">${kyLabel(x)}</button>`).join('');
    const lam = rows.filter(r => !r.ts), nop = lam.filter(r => r.nop).length, nts = rows.length - lam.length;
    $('tkBanner').innerHTML = `✓ Kỳ <b>${kyLabel(k)}</b> · ${rows.length} nhân viên${nts ? ` (${nts} nghỉ thai sản)` : ''} · ${(e.files || []).length} file KPIs đã nạp · ${nop}/${lam.length} người đã nộp`;
    const seen = {}, dup = rows.filter(r => (seen[r.ma] = (seen[r.ma] || 0) + 1) === 2);
    if (dup.length) $('tkBanner').innerHTML += `<div class="tk-err" style="margin-top:6px">⚠ Mã NV bị trùng trong danh sách (sẽ tính thưởng 2 lần): ${dup.map(r => `${esc(r.ma)} ${esc(r.ten)}`).join(', ')} — vào tab "Danh sách NV" xóa dòng thừa.</div>`;
    // người được tự thêm từ file KPIs (chưa có trong file tổng hợp) — báo đến khi bấm "Đã kiểm tra"
    const tdMoi = (e.roster || []).filter(x => x.tuDong && !x.tuDong.xem);
    if (tdMoi.length) $('tkBanner').innerHTML += `<div class="tk-okmsg" style="margin-top:6px">ℹ Đã <b>tự thêm vào bảng thưởng</b> ${tdMoi.length} người có file KPIs nhưng chưa có trong file tổng hợp (bộ phận, KV lấy theo người cùng chức vụ trên bảng chấm công): ${tdMoi.map(x => `<b>${esc(x.ten)}</b> (${esc(x.ma)}) → ${esc(x.group)} · ${esc(x.kv)} · ${loaiChu(x.loai)}${x.tuDong.nhanViec ? `, nhận việc ${K.ngayVN(x.tuDong.nhanViec)}` : ''}`).join('; ')}. Sai bộ phận / loại thì sửa ở tab <a href="#danh-sach">Danh sách NV</a>. <button type="button" class="b sm" data-tdxem="1">Đã kiểm tra</button></div>`;
    const tvMoi = (e.roster || []).filter(x => x.tvSua && !x.tvSua.xem);
    if (tvMoi.length) $('tkBanner').innerHTML += `<div class="tk-okmsg" style="margin-top:6px">ℹ File tổng hợp ghi <b>TV1</b> (tháng đầu, không thưởng) nhưng ${tvMoi.length > 1 ? 'những người này' : 'người này'} đã có trong bảng KPIs tháng trước, nên tính <b>TV từ tháng 2 (có thưởng)</b>: ${tvMoi.map(x => `<b>${esc(x.ten)}</b> (${esc(x.ma)})${x.nhanViec ? `, nhận việc ${K.ngayVN(x.nhanViec)}` : ''}`).join('; ')}. Không đúng thì đổi Loại ở tab <a href="#danh-sach">Danh sách NV</a>. <button type="button" class="b sm" data-tdxem="1">Đã kiểm tra</button></div>`;
    // file đã nạp mà không khớp ai -> điểm KHÔNG vào bảng thưởng: báo ngay ở đây (trước chỉ báo trong tab File KPIs)
    const un = (e.files || []).filter(f => !K.matchFile(e.roster || [], f));
    if (un.length) $('tkBanner').innerHTML += `<div class="tk-err" style="margin-top:6px">⚠ ${un.length} file KPIs chưa khớp nhân viên nào nên <b>chưa vào bảng thưởng</b>: ${un.map(f => `${esc(f.fileName)}${f.ten || f.ma ? ` (${esc([f.ten, f.ma].filter(Boolean).join(' – '))})` : ''}`).join('; ')} — vào tab <a href="#file-kpi">File KPIs đã nạp</a> bấm "+ Thêm vào danh sách", hoặc Xóa nếu nạp nhầm.</div>`;
    $('tkSync').textContent = syncMsg;
  }
  function renderStats() {
    const L = filt(rows), cnt = l => L.filter(r => r.loai === l).length;
    const lam = L.filter(r => !r.ts), nop = lam.filter(r => r.nop).length, tien = L.reduce((s, r) => s + r.thuong, 0), nts = L.length - lam.length;
    $('stNV').textContent = L.length; $('stNVSub').textContent = `${groupsOf(L).length} bộ phận${nts ? ` · ${nts} nghỉ thai sản` : ''}`;
    $('stNop').textContent = `${nop}/${lam.length}`; $('stNopSub').textContent = lam.length - nop ? `${lam.length - nop} người chưa nộp` : 'Đủ cả';
    $('stXL').innerHTML = ['A', 'B', 'C', 'D'].map(l => `<span class="xl ${l}">${cnt(l)}</span>`).join(' ');
    $('stXLSub').textContent = `A ${cnt('A')} · B ${cnt('B')} · C ${cnt('C')} · D ${cnt('D')}`;
    $('stTien').textContent = vnd(tien) + 'đ'; $('stTienSub').textContent = `Kế toán ${vnd(L.filter(r => K.isKeToan(r.kv)).reduce((s, r) => s + r.thuong, 0))}đ · Kho/GH/LX ${vnd(L.filter(r => !K.isKeToan(r.kv)).reduce((s, r) => s + r.thuong, 0))}đ`;
  }
  function renderTH() {
    $('ccInfo').textContent = ccInfo;
    const k = cur(), [y, m] = [k.slice(0, 4), Number(k.slice(5))];
    $('titleTH').innerHTML = `DANH SÁCH XÉT THƯỞNG KPIs THÁNG ${m} NĂM ${y}<br>Bộ phận: Kế toán - Kho vận CN Hồ Chí Minh`;
    const L = filt(rows); let html = '', stt = 0, g = null;
    L.forEach(r => {
      if (r.group !== g) { g = r.group; html += `<tr class="grp"><td colspan="19">${esc(g || '(chưa có bộ phận)')}</td></tr>`; }
      stt++;
      const tsO = archiveTs(r.ma) || {};
      html += `<tr class="${r.ts ? 'tsan' : r.nop ? '' : 'nonop'}" data-ma="${esc(r.ma)}"><td class="r">${stt}</td><td>${esc(r.ma)}</td><td class="name">${esc(r.ten)}${r.ts ? ' <span class="src">(nghỉ thai sản)</span>' : r.nop ? '' : ' <span class="src">(chưa nộp)</span>'}${r.tuDong ? ` <span class="src" title="Chưa có trong file tổng hợp — tự thêm từ file &quot;${esc(r.tuDong.file)}&quot;">(tự thêm)</span>` : ''}</td>
        <td class="r">${r.nop ? fmtD(r.ban) : ''}</td><td class="r">${fmtD(r.tFile)}</td>
        <td class="r"><input class="cell${r.phepNguon === 'cc' ? ' cc' : ''}" type="number" min="0" step="0.5" data-f="phep" value="${esc(r.phep)}" title="${r.phepNguon === 'cc' ? 'Lấy từ bảng chấm công — gõ số khác để sửa tay' : 'Số ngày nghỉ phép'}"></td>
        <td class="r"><input class="cell" type="number" min="0" step="1" data-f="truKhac" value="${esc(r.truKhac)}" title="Điểm trừ khác"></td>
        <td class="r"${r.tMuon ? ` title="Đi muộn ${r.muonLan} lần — ${esc(r.muonCT || r.muonNgay)} — sửa ở tab Trừ điểm đi muộn"` : ''}>${r.tMuon ? `<a href="#di-muon" class="muon">${fmtD(r.tMuon)}</a><div class="src">${r.muonLan} lần</div>` : ''}</td>
        <td class="r bold">${fmtD(r.tru)}</td><td class="r bold">${r.nop ? fmtD(r.conLai) : 0}</td><td class="r">${r.nop ? (r.pct * 100).toFixed(1).replace('.', ',') + '%' : '0%'}</td>
        <td><span class="xl ${r.loai}">${r.loai}</span></td><td class="r">${vnd(r.muc)}</td><td class="r money">${vnd(r.thuong)}</td>
        <td${r.nhanViec ? ` title="Nhận việc ${K.ngayVN(r.nhanViec)}${r.nhanViecTay ? ' (nhập tay)' : ' (theo chấm công)'}"` : ''}>${r.loaiHD === 'TV1' || r.loaiHD === 'TV2' ? 'TV' : 'CT'}${r.loaiHD === 'TV1' ? ' <span class="src">tháng đầu</span>' : r.loaiHD === 'TV2' ? ' <span class="src">từ tháng 2</span>' : ''}${r.nhanViec && /^TV/.test(r.loaiHD) ? `<div class="src">NV ${K.ngayVN(r.nhanViec)}</div>` : ''}</td>
        <td class="ts-cell tv-cell"><label class="ts-chk"><input type="checkbox" data-tv="on"${/^TV/.test(r.loaiHD) ? ' checked' : ''}> Thử việc</label>${/^TV/.test(r.loaiHD) ? `
          <span class="ts-d">nhận việc từ <input class="cell d" type="date" data-tv="tu" value="${esc(r.nhanViec || '')}" title="${r.nhanViecTay ? 'Nhập tay' : r.nhanViec ? 'Theo ghi chú Nhận việc trên bảng chấm công — sửa được' : 'Chọn ngày nhận việc'}"></span>
          <span class="ts-d"><select class="cell tv-sel" data-tv="loai"><option value="TV1"${r.loaiHD === 'TV1' ? ' selected' : ''}>Tháng đầu – không thưởng</option><option value="TV2"${r.loaiHD === 'TV2' ? ' selected' : ''}>Từ tháng 2 – có thưởng</option></select></span>` : ''}</td>
        <td class="kv-badge">${esc(r.kv)}</td>
        <td class="ts-cell"><label class="ts-chk"><input type="checkbox" data-ts="on"${tsO.on ? ' checked' : ''}> Nghỉ TS</label>${tsO.on ? `
          <span class="ts-d">từ <input class="cell d" type="date" data-ts="tu" value="${esc(tsO.tu || '')}"></span><span class="ts-d">đến <input class="cell d" type="date" data-ts="den" value="${esc(tsO.den || '')}" title="Ngày đi làm lại — bỏ trống nếu chưa biết"></span>` : ''}</td>
        <td><input class="cell txt" type="text" data-f="lyDo" value="${esc(r.lyDoKhac)}" placeholder="${r.ts ? 'Nghỉ thai sản – không tính thưởng' : 'Lý do trừ khác…'}" title="${esc(r.lyDo)}"></td></tr>`;
    });
    $('thBody').innerHTML = html || '<tr><td colspan="19" style="text-align:center;color:#9ca3af;padding:20px">Chưa có nhân viên — nạp file tổng hợp tháng trước ở bước ①</td></tr>';
    $('thFoot').innerHTML = `<td colspan="13">Tổng cộng (${L.length} nhân viên)</td><td class="r">${vnd(L.reduce((s, r) => s + r.thuong, 0))}</td><td colspan="5"></td>`;
    // ô "Trạng thái" (fix loai text) — hiển thị đúng loại
    L.forEach(r => { const tr = $('thBody').querySelector(`tr[data-ma="${CSS.escape(r.ma)}"] td:nth-child(12) .xl`); if (tr) { tr.className = 'xl ' + r.loai; tr.textContent = r.loai; } });
  }
  function bars(list, colorOf) {
    const max = Math.max(1, ...list.map(r => r.v));
    return `<div class="bars">${list.map(r => `<div class="bar-row" title="${esc(r.tip || '')}"><span class="lbl">${esc(r.l)}</span><span class="track"><span class="fill" style="display:block;width:${Math.max(0.5, r.v / max * 100)}%;background:${colorOf(r)}"></span></span><span class="val">${esc(r.t)}</span></div>`).join('')}</div>`;
  }
  function renderDash() {
    const L = filt(rows), G = groupsOf(L);
    const byG = G.map(g => { const rs = L.filter(r => r.group === g); const nop = rs.filter(r => r.nop); return { g, rs, nop, tien: rs.reduce((s, r) => s + r.thuong, 0), avg: nop.length ? nop.reduce((s, r) => s + r.conLai, 0) / nop.length : 0 }; });
    const XLC = { A: '#0e9f6e', B: '#1a56db', C: '#d97706', D: '#e02424' };
    const xl = ['A', 'B', 'C', 'D'].map(l => { const n = L.filter(r => r.loai === l).length; return { l: 'Loại ' + l, v: n, t: `${n} người`, c: XLC[l] }; });
    const tru = L.filter(r => r.tru > 0).sort((a, b) => b.tru - a.tru).slice(0, 10).map(r => ({ l: `${r.ma} · ${r.ten}`, v: r.tru, t: `−${fmtD(r.tru)} điểm`, tip: r.lyDo }));
    const chua = L.filter(r => !r.nop && !r.ts);
    $('dash').innerHTML = `
      <div class="chart"><h4>Tổng thưởng theo bộ phận</h4><div class="sub">${vnd(L.reduce((s, r) => s + r.thuong, 0))}đ · ${L.length} nhân viên</div>
        ${bars(byG.map(o => ({ l: o.g, v: o.tien, t: vnd(o.tien) + 'đ', tip: `${o.g}: ${o.rs.length} người` })), () => '#1a56db')}</div>
      <div class="chart"><h4>Điểm KPIs bình quân theo bộ phận</h4><div class="sub">Tổng điểm còn lại, chỉ tính người đã nộp</div>
        ${bars(byG.map(o => ({ l: o.g, v: o.avg, t: fmtD(Math.round(o.avg * 10) / 10), tip: `${o.nop.length}/${o.rs.length} đã nộp` })), r => r.v >= 951 ? '#0e9f6e' : r.v >= 901 ? '#1a56db' : r.v >= 850 ? '#d97706' : '#e02424')}</div>
      <div class="chart"><h4>Phân bố xếp loại</h4><div class="sub">A &gt; 950 · B 901–950 · C 850–900 · D &lt; 850 hoặc không nộp</div>${bars(xl, r => r.c)}</div>
      <div class="chart"><h4>Bị trừ điểm nhiều nhất</h4><div class="sub">Rê chuột để xem lý do</div>${tru.length ? bars(tru, () => '#e02424') : '<div class="muted">Không ai bị trừ điểm.</div>'}</div>
      <div class="chart" style="grid-column:1/-1"><h4>Chưa nộp KPIs (${chua.length})</h4><div class="sub">Xếp loại D, không thưởng</div>
        ${chua.length ? `<div class="tk-notes">${chua.map(r => `• ${esc(r.ma)} — ${esc(r.ten)} <span class="muted">(${esc(r.group)})</span>`).join('<br>')}</div>` : '<div class="muted">Mọi người đã nộp đủ.</div>'}</div>`;
  }
  function renderFiles() {
    const e = archive[cur()], R = e.roster || [];
    const fs = (e.files || []).map(f => ({ f, nv: K.matchFile(R, f) })).sort((a, b) => !a.nv - !b.nv || (a.nv ? a.nv.ma : '').localeCompare(b.nv ? b.nv.ma : ''));
    const un = fs.filter(x => !x.nv);
    $('unmatched').innerHTML = un.length ? `<div class="tk-err" style="margin-bottom:12px">${un.length} file <b>chưa khớp được nhân viên nào</b> (không có Mã NV và họ tên không trùng danh sách) — bấm "Thêm vào danh sách" hoặc kiểm tra lại.</div>` : '';
    const k = cur();
    $('fileBody').innerHTML = fs.length ? fs.map(({ f, nv }) => `<tr><td style="white-space:normal">${esc(f.fileName)}</td><td>${f.loaiFile === 'pdf' ? 'PDF' : 'Excel'}${f.ocr ? ` <span class="${f.ocrOk ? 'src' : 'xl D'}" title="PDF không có lớp chữ, điểm được nhận dạng từ ảnh">${f.ocrOk ? 'đọc từ ảnh' : 'đọc từ ảnh – cần đối chiếu'}</span>` : ''}</td>
      <td>${nv ? esc(nv.ma) : esc(f.ma)}${nv && nv.ma !== f.ma ? ` <span class="src">${f.ma ? `(file ghi ${esc(f.ma)}) ` : ''}khớp theo tên</span>` : ''}</td><td>${esc(nv ? nv.ten : f.ten)}</td>
      <td>${f.thang ? `T${f.thang}/${f.nam}` : ''}${f.thang && `${f.nam}-${pad2(f.thang)}` !== k ? ' <span class="xl D">khác kỳ</span>' : ''}</td><td class="r bold">${fmtD(f.tongDiem)}</td><td class="r">${fmtD(f.truFile)}</td>
      <td>${nv ? '✓' : `<button class="b sm" type="button" data-addfrom="${esc(f.fileName)}">+ Thêm vào danh sách</button>`}</td>
      <td><button class="b sm del" type="button" data-rmfile="${esc(f.fileName)}">Xóa</button></td></tr>`).join('')
      : '<tr><td colspan="9" style="text-align:center;color:#9ca3af;padding:20px">Chưa nạp file KPIs nào</td></tr>';
  }
  function renderRoster() {
    const e = archive[cur()], R = e.roster || [];
    $('groupList').innerHTML = groupsOf(R).map(g => `<option value="${esc(g)}">`).join('');
    $('kvList').innerHTML = [...new Set(R.map(r => r.kv).filter(Boolean))].map(v => `<option value="${esc(v)}">`).join('');
    $('rosterBody').innerHTML = R.length ? R.map((r, i) => `<tr><td>${esc(r.group)}</td><td>${esc(r.ma)}</td><td>${esc(r.ten)}${r.tuDong ? ` <span class="src" title="Tự thêm từ file &quot;${esc(r.tuDong.file)}&quot; theo chấm công: ${esc(r.tuDong.pb)} · ${esc(r.tuDong.cv)}${r.tuDong.nhanViec ? ' · nhận việc ' + K.ngayVN(r.tuDong.nhanViec) : ''}">(tự thêm từ file KPIs)</span>` : ''}</td><td>${esc(r.kv)}</td><td>${K.isKeToan(r.kv) ? 'Kế toán' : 'Kho/GH/LX'}</td>
      <td><input class="cell d" type="date" data-nvd="${i}" value="${esc(r.nhanViec || '')}" title="${r.nhanViecTay ? 'Ngày nhận việc nhập tay — xóa trống để lấy lại theo chấm công' : r.nhanViec ? 'Theo ghi chú Nhận việc trên chấm công — sửa được' : 'Ngày nhận việc (ghi vào Lý do khi thử việc tháng đầu)'}">${r.nhanViecTay ? ' <span class="src">nhập tay</span>' : ''}</td>
      <td><select class="cell" data-loai="${i}"><option value="CT"${r.loai === 'CT' ? ' selected' : ''}>CT – Chính thức</option><option value="TV1"${r.loai === 'TV1' ? ' selected' : ''}>TV – tháng đầu (không thưởng)</option><option value="TV2"${r.loai === 'TV2' ? ' selected' : ''}>TV – từ tháng 2</option></select></td>
      <td><button class="b sm del" type="button" data-rmnv="${i}">Xóa</button></td></tr>`).join('')
      : '<tr><td colspan="8" style="text-align:center;color:#9ca3af;padding:20px">Chưa có nhân viên</td></tr>';
  }
  function renderTabs() {
    const t = tab();
    document.querySelectorAll('#tkTabs [data-tab]').forEach(a => a.classList.toggle('pri', a.dataset.tab === t));
    document.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t; });
    $('tkFilter').hidden = !['tong-hop', 'dashboard'].includes(t);
    $('tkFoot').hidden = true;
  }
  function renderAll() {
    recompute(); renderTop();
    if (!rows || !cur()) return;
    const gv = $('fGroup').value, G = groupsOf(archive[cur()].roster || []);
    $('fGroup').innerHTML = '<option value="">Tất cả bộ phận</option>' + G.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
    $('fGroup').value = G.includes(gv) ? gv : '';
    renderStats(); renderTH(); renderDash(); renderFiles(); renderMuon(); renderBaoCao(); renderRoster(); renderTabs();
    window.dispatchEvent(new Event('kpi:render'));
  }
  const refilter = () => { renderStats(); renderTH(); renderDash(); };

  // ------------------------------------------------------------ sự kiện chung
  window.addEventListener('hashchange', () => {
    if (location.hash === '#nap-du-lieu') { startOpen = true; renderTop(); $('tkStart').scrollIntoView({ behavior: 'smooth' }); return; }
    renderTop(); if (rows && cur()) renderTabs();
  });
  $('fGroup').addEventListener('change', refilter);
  $('fSearch').addEventListener('input', refilter);
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-ky],[data-rmfile],[data-rmnv],[data-addfrom],[data-tdxem]'); if (!t) return;
    const k = cur();
    if (t.dataset.ky) { sel = t.dataset.ky; persist(); renderAll(); return; }
    if (t.dataset.tdxem) { (archive[k].roster || []).forEach(x => { if (x.tuDong) x.tuDong.xem = true; if (x.tvSua) x.tvSua.xem = true; }); touch(k); renderAll(); return; }
    if (t.dataset.rmfile) { archive[k].files = archive[k].files.filter(f => f.fileName !== t.dataset.rmfile); touch(k); renderAll(); return; }
    if (t.dataset.rmnv !== undefined) {
      const r = archive[k].roster[+t.dataset.rmnv];
      if (!confirm(`Xóa ${r.ten} (${r.ma}) khỏi danh sách kỳ ${kyLabel(k)}?`)) return;
      archive[k].roster.splice(+t.dataset.rmnv, 1);
      // người này có file KPIs -> ghi nhớ để không tự thêm lại từ file
      const maFile = (archive[k].files || []).filter(f => K.matchFile([r], f)).map(f => K.normMa(f.ma)).filter(Boolean);
      if (maFile.length) archive[k].khongTuThem = [...new Set([...(archive[k].khongTuThem || []), r.ma, ...maFile])];
      touch(k); renderAll(); return;
    }
    if (t.dataset.addfrom) {
      const f = archive[k].files.find(x => x.fileName === t.dataset.addfrom); if (!f) return;
      location.hash = '#danh-sach';
      $('nMa').value = f.ma; $('nTen').value = f.ten.toLowerCase().replace(/(^|\s)\S/g, s => s.toUpperCase()); $('nLoai').value = 'TV1';
      $('nGroup').focus(); msg($('nMsg'), 'Chọn Bộ phận, KV, Loại rồi bấm "+ Thêm nhân viên".', true);
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.loai !== undefined) { const k = cur(), r = archive[k].roster[+t.dataset.loai]; r.loai = t.value; delete r.kiemTV; delete r.tvSua; touch(k); renderAll(); }
    if (t.dataset && t.dataset.nvd !== undefined) {
      const k = cur(), r = archive[k].roster[+t.dataset.nvd];
      if (t.value) { r.nhanViec = t.value; r.nhanViecTay = true; } else { delete r.nhanViec; delete r.nhanViecTay; }
      touch(k); renderAll();
    }
  });
  // nhập ngày phép / trừ khác / lý do trên bảng tổng hợp
  function archiveTs(ma) { const k = cur(), e = k && (archive[k].roster || []).find(x => x.ma === ma); return e && e.ts; }
  // ngày "Nhận việc" của 1 người theo ghi chú cuối dòng bảng chấm công cùng tháng ('' nếu không có)
  function nvChamCong(k, ma) { const c = (ccRows(k) || []).find(x => x.ma === ma); return c ? K.ngayNhanViec(c.ghiChu) : ''; }
  $('thBody').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset && t.dataset.tv) {
      const k = cur(), ma = t.closest('tr').dataset.ma, nv = (archive[k].roster || []).find(x => x.ma === ma);
      if (!nv) return;
      if (t.dataset.tv === 'on') {
        if (t.checked) {
          if (!nv.nhanViec) { const d = nvChamCong(k, ma); if (d) nv.nhanViec = d; }
          // tháng thử việc đầu = tháng đầu có trong bảng KPIs (chưa có ở tháng trước); không có tháng trước thì theo ngày nhận việc
          nv.loai = K.thangDauTV(ma, k, nv.nhanViec, rosterTruoc(k)) || 'TV1';
        } else nv.loai = 'CT';
      } else if (t.dataset.tv === 'tu') {
        if (t.value) {
          nv.nhanViec = t.value; nv.nhanViecTay = true;
          if (!rosterTruoc(k)) { const l = K.thangDauTV(ma, k, t.value, null); if (l) nv.loai = l; }
        } else { delete nv.nhanViec; delete nv.nhanViecTay; const d = nvChamCong(k, ma); if (d) nv.nhanViec = d; }
      } else if (t.dataset.tv === 'loai') nv.loai = t.value;
      delete nv.kiemTV; delete nv.tvSua;
      touch(k);
      const y = window.scrollY; renderAll(); window.scrollTo(0, y);
      return;
    }
    if (t.dataset && t.dataset.ts) {
      const k = cur(), ma = t.closest('tr').dataset.ma, nv = (archive[k].roster || []).find(x => x.ma === ma);
      if (!nv) return;
      const cu = nv.ts ? Object.assign({}, nv.ts) : null;
      const ts = nv.ts = nv.ts || {};
      if (t.dataset.ts === 'on') {
        ts.on = t.checked;
        if (t.checked) { delete nv.tsOff; if (!ts.tu) ts.tu = `${k}-01`; } else { delete nv.ts; nv.tsOff = true; }
      } else ts[t.dataset.ts] = t.value;
      touch(k); doiTsKySau(k, ma, cu, nv.ts); carryTs();
      const y = window.scrollY; renderAll(); window.scrollTo(0, y);
      return;
    }
    if (!t.dataset || !t.dataset.f) return;
    const k = cur(), ma = t.closest('tr').dataset.ma;
    const inp = archive[k].inputs = archive[k].inputs || {};
    const o = inp[ma] = inp[ma] || {};
    if (t.value === '') delete o[t.dataset.f]; else o[t.dataset.f] = t.dataset.f === 'lyDo' ? t.value : Number(t.value);
    if (!Object.keys(o).length) delete inp[ma];
    touch(k);
    const y = window.scrollY, f = t.dataset.f;
    renderAll(); window.scrollTo(0, y);
    const nx = $('thBody').querySelector(`tr[data-ma="${CSS.escape(ma)}"] [data-f="${f}"]`); // giữ chỗ nhập
    if (nx && f !== 'lyDo') nx.blur();
  });
  $('nAdd').addEventListener('click', () => {
    const k = cur(); if (!k) return;
    const r = { group: $('nGroup').value.trim(), ma: K.normMa($('nMa').value), ten: $('nTen').value.trim(), kv: $('nKV').value.trim().toUpperCase(), loai: $('nLoai').value };
    if (!r.group || !r.ma || !r.ten || !r.kv) { msg($('nMsg'), 'Nhập đủ Bộ phận, Mã NV, Họ và tên, KV.'); return; }
    if ((archive[k].roster || []).some(x => x.ma === r.ma)) { msg($('nMsg'), `Mã NV ${esc(r.ma)} đã có trong danh sách.`); return; }
    const R = archive[k].roster = archive[k].roster || [];
    K.chenNV(R, r);
    if (archive[k].khongTuThem) archive[k].khongTuThem = archive[k].khongTuThem.filter(m => m !== r.ma);
    ['nMa', 'nTen'].forEach(id => { $(id).value = ''; });
    msg($('nMsg'), `Đã thêm ${esc(r.ten)} vào "${esc(r.group)}".`, true); setTimeout(() => msg($('nMsg'), ''), 5000);
    touch(k); renderAll();
  });
  $('btnFiles').addEventListener('click', () => $('fileKpi').click());
  $('btnNewKy').addEventListener('click', () => {
    const d = new Date(); const def = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    const v = prompt('Tạo kỳ mới (năm-tháng), vd 2026-09:', def); if (!v) return;
    if (!/^\d{4}-\d{2}$/.test(v.trim())) { alert('Nhập dạng YYYY-MM, vd 2026-09'); return; }
    const k = v.trim(); ensureKy(k); sel = k; touch(k); renderAll();
    msg($('tkMsg'), `Đã tạo kỳ ${kyLabel(k)} (chép danh sách nhân viên kỳ trước). Kéo thả file KPIs để nạp điểm.`, true);
  });
  $('startCancel').addEventListener('click', () => { startOpen = false; renderTop(); });
  $('tkDelete').addEventListener('click', () => {
    const k = cur(); if (!k || !confirm(`Xoá dữ liệu kỳ ${kyLabel(k)}${token ? ' trên máy này và trên hệ thống' : ''}?`)) return;
    delete archive[k]; if (sel === k) sel = ''; persist();
    if (token && repoSha[k]) gh(`/contents/${DIR}/${k}.json`, { method: 'DELETE', body: JSON.stringify({ message: `Xoa KPIs ${k} (tu web)`, sha: repoSha[k], branch: 'main' }) }).then(() => { delete repoSha[k]; }).catch(() => {});
    renderAll();
  });

  // ------------------------------------------------------------ nạp file
  function readBuf(file) { return new Promise((ok, fail) => { const r = new FileReader(); r.onload = e => ok(e.target.result); r.onerror = () => fail(new Error('Không đọc được file')); r.readAsArrayBuffer(file); }); }
  function loadScript(src) { return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Không tải được thư viện ' + src)); document.head.appendChild(s); }); }
  async function pdfText(doc) {
    let out = '';
    for (let i = 1; i <= doc.numPages; i++) { const c = await (await doc.getPage(i)).getTextContent(); out += c.items.map(it => it.str).join(' ') + '\n'; }
    return out;
  }
  // xóa đường kẻ bảng trên ảnh trang: có kẻ bảng thì bộ nhận dạng bỏ sót cả dòng "Tổng cộng"
  function xoaKeBang(c) {
    const w = c.width, h = c.height, g = c.getContext('2d'), im = g.getImageData(0, 0, w, h), d = im.data;
    const toi = new Uint8Array(w * h), xoa = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) toi[j] = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 < 160 ? 1 : 0;
    const ngang = Math.round(w * .05), doc = Math.round(h * .03);
    for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x <= w; x++) { if (x < w && toi[y * w + x]) n++; else { if (n >= ngang) for (let q = x - n; q < x; q++) xoa[y * w + q] = 1; n = 0; } } }
    for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y <= h; y++) { if (y < h && toi[y * w + x]) n++; else { if (n >= doc) for (let q = y - n; q < y; q++) xoa[q * w + x] = 1; n = 0; } } }
    for (let j = 0; j < w * h; j++) if (xoa[j]) d[j * 4] = d[j * 4 + 1] = d[j * 4 + 2] = 255;
    g.putImageData(im, 0, 0);
  }
  async function pdfOcr(doc) {
    if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    const worker = await window.Tesseract.createWorker('vie', 1);
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      let out = '';
      for (let i = 1; i <= Math.min(doc.numPages, 3); i++) {
        const page = await doc.getPage(i), vp = page.getViewport({ scale: 3 });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise; // 'print': vẫn vẽ khi người dùng chuyển sang tab khác
        xoaKeBang(c);
        out += (await worker.recognize(c)).data.text + '\n';
      }
      return out;
    } finally { await worker.terminate(); }
  }
  // PDF in bằng "Microsoft Print to PDF" không có lớp chữ (chữ thành nét vẽ) -> nhận dạng từ ảnh
  async function readPdf(buf, name) {
    if (!window.pdfjsLib) {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const text = await pdfText(doc);
    if (text.replace(/\s/g, '').length >= 20) return K.parsePdfText(text, name);
    const cach = 'Nhờ nhân viên in lại file: ở mục Máy in chọn "Lưu dưới dạng PDF" (Save as PDF), không chọn "Microsoft Print to PDF".';
    note(`⏳ "${esc(name)}" là PDF không có lớp chữ — đang nhận dạng từ ảnh, chờ khoảng 10–30 giây…`, true);
    let ocr;
    try { ocr = await pdfOcr(doc); } catch (err) { throw new Error(`PDF không có lớp chữ và không tải được bộ nhận dạng ảnh (${err && err.message || err}). ${cach}`); }
    try { return K.parsePdfText(ocr, name, true); } catch (err) { throw new Error(`PDF không có lớp chữ, nhận dạng từ ảnh cũng ${err.message}. ${cach}`); }
  }
  async function importRoster(file) {
    try {
      const buf = await readBuf(file), wb = XLSX.read(buf, { type: 'array' });
      const r = K.parseRoster(XLSX, wb);
      // danh sách theo tháng ghi trong file; các kỳ sau tự chép danh sách này
      let k = r.thang ? `${r.nam}-${pad2(r.thang)}` : cur();
      if (!k) { const d = new Date(); k = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
      const e = archive[k] || (archive[k] = { roster: [], files: [], inputs: {} });
      // file tổng hợp không chứa dấu nghỉ thai sản -> giữ lại dấu đã tick của kỳ này, còn lại carryTs lấy từ kỳ trước
      const cu = {}; (e.roster || []).forEach(x => { cu[x.ma] = x; });
      r.list.forEach(x => { const o = cu[x.ma]; if (o && o.ts) x.ts = o.ts; if (o && o.tsOff) x.tsOff = true; if (o && o.nhanViecTay) { x.nhanViec = o.nhanViec; x.nhanViecTay = true; } });
      // người đã tự thêm từ file KPIs mà file tổng hợp vẫn chưa có -> giữ lại (kể cả Loại đã sửa tay)
      (e.roster || []).filter(x => x.tuDong && !r.list.some(y => y.ma === x.ma)).forEach(x => K.chenNV(r.list, x));
      e.roster = r.list; sel = k; touch(k); carryTs(); startOpen = true; renderAll();
      const nts = r.list.filter(x => K.tsTrongKy(x.ts, k)).length;
      const thongBao = `Đã nạp ${r.list.length} nhân viên từ "${esc(file.name)}"${r.thang ? ` (T${r.thang}/${r.nam})` : ''} làm danh sách cho kỳ <b>${kyLabel(k)}</b>${nts ? `, giữ dấu nghỉ thai sản của ${nts} người` : ''}. Giờ kéo thả các file KPIs của kỳ này vào ô ②.`;
      note(thongBao, true);
      // file tổng hợp đúng tháng của kỳ -> giữ luôn sheet "BC T… HCM" để kèm khi xuất
      if (/\.xlsx$/i.test(file.name) && laTongHop(buf)) luuBC(buf, file.name, k, true).then(b => { if (b) note(`${thongBao}<br>Đã lưu kèm sheet <b>${esc(b.sheet)}</b> để có trong file Xuất Excel.`, true); }).catch(() => {});
    } catch (err) { note('File danh sách: ' + esc(err.message)); }
  }
  const note = (html, ok) => { msg($('startMsg'), html, ok); msg($('tkMsg'), html, ok); };
  async function importFiles(fileList) {
    try { await importFilesInner(fileList); } catch (err) { note('Lỗi khi nạp file: ' + esc(err && err.message || err)); console.error(err); }
  }
  // ảnh (png/jpg…) không bao giờ là file KPIs -> coi là ảnh chụp danh sách đi muộn
  const laAnh = f => /^image\//.test(f.type || '') || /\.(png|jpe?g|webp|bmp|gif|jfif|heic)$/i.test(f.name || '');
  // file Excel không có "TỔNG ĐIỂM" nhưng có cột Mã NV + TG vào -> file danh sách đi muộn thả nhầm ô
  function laExcelDiMuon(buf) {
    try {
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      return wb.SheetNames.some(n => { try { return K.parseDiMuonSheet(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })).length > 0; } catch (x) { return false; } });
    } catch (x) { return false; }
  }
  function sangDiMuon(files) {
    if (!cur()) { note('Chưa có kỳ nào — bấm "Tạo kỳ mới" trước, rồi thả ảnh danh sách đi muộn vào tab "Trừ điểm đi muộn".'); return; }
    startOpen = false;
    if (location.hash !== '#di-muon') location.hash = '#di-muon';
    renderTop(); if (rows && cur()) renderTabs();
    $('dmZone').scrollIntoView({ behavior: 'smooth', block: 'center' });
    napMuon(files);
  }
  async function importFilesInner(fileList) {
    let files = [...(fileList || [])];
    if (!files.length) { note('Trình duyệt không nhận được file nào. Nếu kéo file từ Zalo / Outlook, hãy <b>lưu file về một thư mục trên máy</b> trước, rồi bấm "Nạp file KPI" chọn từ thư mục đó.'); return; }
    const muon = files.filter(laAnh); files = files.filter(f => !laAnh(f));
    if (!files.length && tab() === 'bao-cao') { sangBaoCao(muon); return; }
    if (!files.length) { note(`Ảnh ${muon.map(f => '"' + esc(f.name || 'ảnh dán') + '"').join(', ')} được đưa sang tab <b>Trừ điểm đi muộn</b> (ô File KPIs chỉ nhận .xlsx / .pdf). Ảnh chụp nhóm Viber thì thả vào ô ③ hoặc tab <b>Thống kê báo cáo</b>.`, true); sangDiMuon(muon); return; }
    note(`⏳ Đang đọc ${files.length} file…`, true);
    const ok = [], bad = [], tongHop = [];
    for (const f of files) {
      let buf;
      try {
        buf = await readBuf(f);
        if (/\.xlsx$/i.test(f.name) && laTongHop(buf)) { tongHop.push({ f, buf }); continue; }
        const p = /\.pdf$/i.test(f.name) ? await readPdf(buf, f.name) : K.parseKpiFile(XLSX, XLSX.read(buf, { type: 'array' }), f.name);
        ok.push(p);
      } catch (err) {
        if (buf && /\.xlsx?$/i.test(f.name) && laExcelDiMuon(buf)) muon.push(f);
        else bad.push(`${esc(f.name)}: ${esc(err.message)}`);
      }
    }
    if (muon.length) setTimeout(() => sangDiMuon(muon), 0);
    let diMuonNote = muon.length ? `<br>ℹ ${muon.map(f => '"' + esc(f.name || 'ảnh dán') + '"').join(', ')} là danh sách đi muộn → đã đưa sang tab <b>Trừ điểm đi muộn</b>.` : '';
    for (const t of tongHop) {
      const kk = cur();
      if (!kk) { bad.push(`${esc(t.f.name)}: là file tổng hợp — tạo kỳ trước rồi thả lại để lấy sheet BC`); continue; }
      try {
        const r = await luuBC(t.buf, t.f.name, kk, false);
        if (r) diMuonNote += `<br>ℹ "${esc(t.f.name)}" là file tổng hợp → đã lưu sheet <b>${esc(r.sheet)}</b> để kèm khi <b>Xuất Excel</b>${r.lech ? ` (⚠ sheet tháng ${kyLabel(r.lech)}, khác kỳ ${kyLabel(kk)})` : ''}. Danh sách nhân viên thì thả vào ô ①.`;
      } catch (x) { bad.push(`${esc(t.f.name)}: không lấy được sheet BC (${esc(x.message || x)})`); }
    }
    if (ok.length) {
      // kỳ = kỳ đang mở (file hay ghi nhầm tháng do chép mẫu tháng trước); chưa có kỳ nào thì lấy tháng ghi trong đa số file
      const kyFile = p => p.thang ? `${p.nam}-${pad2(p.thang)}` : '';
      const cnt = {}; ok.forEach(p => { const kk = kyFile(p); if (kk) cnt[kk] = (cnt[kk] || 0) + 1; });
      const k = cur() || Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      if (!k) { note('Không xác định được kỳ (tháng) trong file — bấm "Tạo kỳ mới" trước.'); return; }
      const khacKy = ok.filter(p => kyFile(p) && kyFile(p) !== k);
      const e = ensureKy(k);
      // mỗi nhân viên giữ 1 file (file nạp sau thay file trước); khóa = mã NV đã khớp, không khớp thì theo mã/tên trong file
      const R = e.roster || [];
      const key = x => { const nv = K.matchFile(R, x); return nv ? 'nv:' + nv.ma : x.ma ? 'ma:' + x.ma : 'ten:' + K.nameKey(x.ten || x.fileName); };
      const byKey = {}; (e.files || []).forEach(x => { byKey[key(x)] = x; }); ok.forEach(p => { byKey[key(p)] = p; });
      e.files = Object.values(byKey); sel = k; touch(k); renderAll();
      const lech = ok.filter(p => !K.matchFile(R, p)).length;
      const ocr = ok.filter(p => p.ocr), ocrSai = ocr.filter(p => !p.ocrOk);
      note(`Đã nạp ${ok.length} file vào kỳ <b>${kyLabel(k)}</b>${lech ? ` · <b>${lech}</b> file chưa khớp được nhân viên nào (xem tab "File KPIs đã nạp")` : ''}${ocr.length ? `<br>${ocrSai.length ? '⚠' : 'ℹ'} ${ocr.length} file PDF không có lớp chữ, điểm được nhận dạng từ ảnh — đối chiếu lại với file: ${ocr.map(p => `${esc(p.fileName)} → ${esc(p.ten)} (${esc(p.ma)}), ${esc(fmtD(p.tongDiem))} điểm${p.ocrOk ? '' : ' <b>(các số trên dòng Tổng cộng không khớp nhau, có thể đọc sai)</b>'}`).join('; ')}` : ''}${khacKy.length ? `<br>⚠ ${khacKy.length} file ghi tháng khác kỳ đang mở (vẫn nạp vào kỳ ${kyLabel(k)} — nếu muốn nạp kỳ khác, chọn kỳ đó trước): ${khacKy.map(p => `${esc(p.fileName)} (tháng ${p.thang}/${p.nam})`).join(', ')}` : ''}${bad.length ? `<br>Không đọc được ${bad.length} file:<br>${bad.join('<br>')}` : ''}${diMuonNote}`, !bad.length && !khacKy.length && !ocrSai.length);
    } else if (bad.length) note(`Không đọc được file nào:<br>${bad.join('<br>')}${diMuonNote}`);
    else note(diMuonNote.slice(4), true);
  }
  function wireZone(zone, input, handler) {
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('change', () => { handler(input.multiple ? input.files : input.files[0]); input.value = ''; });
    zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
    zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('drag'); handler(input.multiple ? e.dataTransfer.files : e.dataTransfer.files[0]); });
  }
  wireZone($('zoneRoster'), $('fileRoster'), f => f && importRoster(f));
  wireZone($('zoneFiles'), $('fileKpi'), fs => fs && importFiles(fs));
  // thả file KPIs ở bất kỳ đâu trên trang (ngoài 2 ô) cũng nạp được, tránh trình duyệt tự mở file
  document.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (e.defaultPrevented || location.hash === '#tong-hop-quy' || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    if (tab() === 'di-muon' && !startOpen) napMuon(e.dataTransfer.files);
    else if (tab() === 'bao-cao' && !startOpen) napBaoCao(e.dataTransfer.files);
    else importFiles(e.dataTransfer.files);
  });

  // ------------------------------------------------------------ sheet "BC Tm.yy HCM" (thống kê báo cáo Kế toán) — kèm nguyên vào file Excel xuất
  // Lấy từ file tổng hợp tháng người dùng thả (ô ③, ô ② / thả bất kỳ đâu; ô ① nếu đúng tháng): tách riêng sheet thành file nhỏ,
  // lưu ở repo kpi/bc/<kỳ>.xlsx + bản sao trong máy; archive[k].bc = {sheet, file, luc}.
  const BC_RE = /^\s*BC\s*T\s*(\d{1,2})\s*[.\-\/_ ]\s*(\d{2,4})/i;
  const loadExcelJS = () => window.ExcelJS ? Promise.resolve() : loadScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
  const bcKy = ten => { const m = String(ten || '').match(BC_RE); return m ? `${m[2].length === 2 ? 2000 + +m[2] : +m[2]}-${pad2(m[1])}` : ''; };
  const bufB64 = buf => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const b64Buf = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0)).buffer;
  const bcCache = k => 'kvh-kpi-bc-' + k;
  const laTongHop = buf => { try { return XLSX.read(buf, { type: 'array', bookSheets: true }).SheetNames.some(n => BC_RE.test(n)); } catch (e) { return false; } };
  async function luuBC(buf, fileName, k, chiKhopKy) {
    await loadExcelJS();
    const src = new window.ExcelJS.Workbook(); await src.xlsx.load(buf);
    const cac = src.worksheets.filter(w => BC_RE.test(w.name)); if (!cac.length) return null;
    const ws = cac.find(w => bcKy(w.name) === k) || cac[0];
    if (chiKhopKy && bcKy(ws.name) !== k) return null;
    const out = new window.ExcelJS.Workbook(); window.KPI_XUAT.chepSheet(ws, out);
    // các sheet khác của file tổng hợp (vd "Sheet1" = bảng mức thưởng A/B/C/D) chép kèm để file xuất giữ đủ sheet như file gốc;
    // bỏ VP.HCM (trang tự tạo lại), sheet BC khác, "Ký nhận" (người dùng đã bỏ), sheet ẩn / trống
    const them = src.worksheets.filter(w => w !== ws && w.state === 'visible' && !BC_RE.test(w.name) && !/^\s*vp\W*hcm/i.test(w.name) && !/k[yý]\s*nh[aậ]n/i.test(w.name) && w.actualRowCount > 0);
    them.forEach(w => window.KPI_XUAT.chepSheet(w, out));
    const b64 = bufB64(await out.xlsx.writeBuffer()), luc = new Date().toISOString();
    try { localStorage.setItem(bcCache(k), JSON.stringify({ luc, b64 })); } catch (e) {}
    const e = ensureKy(k); e.bc = { sheet: ws.name, them: them.map(w => w.name), file: fileName, luc, cau: window.KPI_BC ? window.KPI_BC.cauTruc(ws) : null }; touch(k);
    let loiLuu = '';
    if (token) {
      const path = `/contents/${DIR}/bc/${k}.xlsx`;
      try {
        let sha; try { sha = (await gh(`${path}?ref=main&t=${Date.now()}`)).sha; } catch (x) { if (x.status !== 404) throw x; }
        await gh(path, { method: 'PUT', body: JSON.stringify(Object.assign({ message: `KPIs ${k}: sheet ${ws.name} (tu web)`, content: b64, branch: 'main' }, sha ? { sha } : {})) });
      } catch (x) { loiLuu = x.message || String(x); }
    }
    renderTop();
    return { sheet: ws.name, lech: bcKy(ws.name) && bcKy(ws.name) !== k ? bcKy(ws.name) : '', loiLuu };
  }
  // sheet BC (sheet đầu của file lưu) — các sheet kèm theo ở layBCWb(k).worksheets.slice(1)
  const layBC = k => layBCWb(k).then(wb => wb ? wb.worksheets[0] || null : null);
  async function layBCWb(k) {
    const bc = (archive[k] || {}).bc; if (!bc) return null;
    let b64 = '';
    try { const c = JSON.parse(localStorage.getItem(bcCache(k)) || 'null'); if (c && c.luc === bc.luc) b64 = c.b64; } catch (e) {}
    if (!b64 && token) {
      const r = await gh(`/contents/${DIR}/bc/${k}.xlsx?ref=main&t=${Date.now()}`);
      b64 = String(r.content || '').replace(/\s/g, '');
      try { localStorage.setItem(bcCache(k), JSON.stringify({ luc: bc.luc, b64 })); } catch (e) {}
    }
    if (!b64) return null;
    await loadExcelJS();
    const wb = new window.ExcelJS.Workbook(); await wb.xlsx.load(b64Buf(b64));
    return wb;
  }
  async function boBC(k) {
    const e = archive[k]; if (!e || !e.bc) return;
    delete e.bc; try { localStorage.removeItem(bcCache(k)); } catch (x) {}
    touch(k); renderTop();
    if (token) {
      const path = `/contents/${DIR}/bc/${k}.xlsx`;
      try { const sha = (await gh(`${path}?ref=main&t=${Date.now()}`)).sha; await gh(path, { method: 'DELETE', body: JSON.stringify({ message: `KPIs ${k}: bo sheet BC (tu web)`, sha, branch: 'main' }) }); } catch (x) {}
    }
  }
  const bcViDu = k => `BC T${+k.slice(5)}.${k.slice(2, 4)} HCM`;
  async function napBC(file) {
    const k = cur();
    if (!k) { note('Chưa có kỳ nào — nạp danh sách nhân viên (ô ①) trước.'); return; }
    if (!/\.xlsx$/i.test(file.name || '')) { note(`"${esc(file.name)}": cần file <b>.xlsx</b> có sheet "${bcViDu(k)}".`); return; }
    note(`⏳ Đang lấy sheet BC từ "${esc(file.name)}"…`, true);
    try {
      const r = await luuBC(await readBuf(file), file.name, k, false);
      if (!r) { note(`"${esc(file.name)}" không có sheet nào tên "BC T…" (vd "${bcViDu(k)}").`); return; }
      note(`Đã lưu sheet <b>${esc(r.sheet)}</b> cho kỳ ${kyLabel(k)} — bấm <b>Xuất Excel</b> sẽ có kèm sheet này.${r.lech ? ` ⚠ Tên sheet là tháng ${kyLabel(r.lech)}, khác kỳ đang mở.` : ''}${r.loiLuu ? ` (Chưa lưu được lên hệ thống: ${esc(r.loiLuu)} — chỉ có trên máy này.)` : ''}`, !r.lech && !r.loiLuu);
    } catch (err) { note('Không lấy được sheet BC: ' + esc(err.message || err)); }
  }
  // ô ③ nhận cả ảnh: ảnh chụp nhóm Viber -> tab Thống kê báo cáo; file .xlsx -> lấy sheet BC làm mẫu
  wireZone($('zoneBC'), $('fileBC'), fs => {
    const arr = [...(fs || [])]; if (!arr.length) return;
    const anh = arr.filter(laAnh), con = arr.filter(f => !laAnh(f));
    if (anh.length) sangBaoCao(anh);
    if (con.length) napBC(con[0]);
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-bcbo]')) return;
    e.preventDefault();
    const k = cur(), bc = k && (archive[k] || {}).bc;
    if (bc && confirm(`Bỏ sheet "${bc.sheet}" khỏi kỳ ${kyLabel(k)}? (File Excel xuất ra sẽ không còn sheet này.)`)) boBC(k);
  });

  // ------------------------------------------------------------ xuất Excel theo mẫu "VP.HCM" (+ sheet "BC Tm.yy HCM" nếu đã thả) — trình bày ở xuat-excel.js
  $('tkExport').addEventListener('click', async () => {
    if (!rows) return;
    const k = cur(), y = +k.slice(0, 4), m = +k.slice(5), btn = $('tkExport');
    btn.disabled = true;
    try {
      await loadExcelJS();
      const hd = {}; (archive[k].roster || []).forEach(e => { hd[e.ma] = e.loai; });
      const mk = bcMau(k), coBC = !!mk; let bc = null, bcLoi = '', cau = null, them = [];
      if (coBC) { try { const wbBC = await layBCWb(mk); bc = wbBC ? wbBC.worksheets[0] || null : null; them = wbBC ? wbBC.worksheets.slice(1) : []; cau =bc && window.KPI_BC ? (archive[mk].bc.cau || window.KPI_BC.cauTruc(bc)) : null; } catch (x) { bcLoi = x.message || String(x); } }
      const dem = cau ? bcDem(k, cau).cuoi : {}, tenBC = bc ? (mk !== k ? bcViDu(k) : bc.name) : '';
      const soLan = Object.values(dem).reduce((s, o) => s + Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0), 0);
      const wb = window.KPI_XUAT.build(window.ExcelJS, { rows, ky: k, loaiHD: hd, bcSheet: bc, bcTen: tenBC, bcDien: cau ? { cau, dem } : null, them });
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `00 TỔNG HỢP THƯỞNG KPIS VP.HCM ${m}.${y}.xlsx`;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
      msg($('tkMsg'), bc ? `Đã xuất file Excel (sheet VP.HCM + sheet <b>${esc(tenBC)}</b>${them.length ? them.map(w => ` + sheet <b>${esc(w.name)}</b>`).join('') : ''}${cau ? ` — tuần của ${kyLabel(k)}, ${soLan ? `điền ${soLan} lần nộp báo cáo từ tab Thống kê báo cáo` : 'chưa có số báo cáo nào (thả ảnh Viber ở tab Thống kê báo cáo)'}` : ''}).`
          + (archive[mk].bc.them ? '' : ' <br>Muốn kèm cả các sheet khác của file gốc (vd <b>Sheet1</b> — bảng mức thưởng): bấm <b>Nạp file KPI</b> và thả lại file tổng hợp tháng vào ô ③ một lần.')
        : coBC ? `Đã xuất file Excel nhưng <b>không lấy được sheet BC</b>${bcLoi ? ' (' + esc(bcLoi) + ')' : ''} — bấm <b>Nạp file KPI</b> và thả lại file tổng hợp vào ô ③.`
        : `Đã xuất file Excel. Chưa kèm sheet "${bcViDu(k)}" — muốn kèm, bấm <b>Nạp file KPI</b> rồi thả file tổng hợp tháng này (có sheet đó) vào ô ③.`, !!bc);
    } catch (err) { msg($('tkMsg'), 'Không xuất được file Excel: ' + esc(err && err.message || err)); console.error(err); }
    finally { btn.disabled = false; }
  });

  // ------------------------------------------------------------ xuất ảnh (bảng tổng hợp / dashboard)
  function loadH2C() { return window.html2canvas ? Promise.resolve() : loadScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'); }
  async function snapPng() {
    await loadH2C();
    const t = tab() === 'dashboard' ? 'dashboard' : 'tong-hop', k = cur();
    const wrap = document.createElement('div'); wrap.className = 'tk snap' + (t === 'dashboard' ? '' : ' snap-table');
    const g = $('fGroup').value;
    wrap.innerHTML = `<div class="snap-head"><img src="../assets/logo.png?v=2" alt="CPC1HN"><div><h2>${t === 'dashboard' ? `DASHBOARD KPIs · KẾ TOÁN - KHO VẬN CN HCM · THÁNG ${+k.slice(5)}/${k.slice(0, 4)}` : 'Kho Vận CN.HCM'}</h2><p>${g ? esc(g) : 'Tất cả bộ phận'} · Xuất lúc ${new Date().toLocaleString('vi-VN')}</p></div></div>`;
    if (t === 'dashboard') { wrap.append(document.querySelector('#tkMainView .tk-stats').cloneNode(true)); const d = $('dash').cloneNode(true); d.removeAttribute('id'); wrap.append(d); }
    else {
      const pane = document.querySelector('[data-pane="tong-hop"]').cloneNode(true); pane.hidden = false;
      pane.querySelectorAll('.no-snap').forEach(x => x.remove());
      // bỏ 2 cột nhập (ngày phép, trừ khác), ô lý do -> chữ đầy đủ
      pane.querySelectorAll('tr').forEach(tr => { if (tr.classList.contains('grp')) { const td = tr.querySelector('td'); if (td) td.colSpan = 16; return; } if (tr.parentElement.tagName === 'TFOOT') return; [...tr.children].forEach((c, i) => { if (i === 5 || i === 6 || i === 15) c.remove(); }); });
      pane.querySelectorAll('tfoot td').forEach((c, i) => { if (i === 0) c.colSpan = 11; if (i === 2) c.colSpan = 4; });
      pane.querySelectorAll('tbody tr[data-ma]').forEach(tr => { const ma = tr.dataset.ma, r = rows.find(x => x.ma === ma), td = tr.lastElementChild; if (td) td.textContent = r ? r.lyDo : ''; });
      const card = document.createElement('div'); card.className = 'snap-card'; card.append(pane); wrap.append(card);
    }
    const foot = document.createElement('div'); foot.className = 'snap-foot'; foot.textContent = 'Kho Vận CN.HCM'; wrap.append(foot);
    document.body.appendChild(wrap);
    try {
      await Promise.all([...wrap.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
      const scale = Math.max(1, Math.min(2, 30000 / Math.max(wrap.scrollHeight, 1)));
      const canvas = await window.html2canvas(wrap, { scale, backgroundColor: '#f0f2f5', useCORS: true, logging: false, windowWidth: wrap.scrollWidth + 40 });
      return { blob: await new Promise(ok => canvas.toBlob(ok, 'image/png')), name: `${t === 'dashboard' ? 'Dashboard_KPIs' : 'TongHop_KPIs'}_T${+k.slice(5)}-${k.slice(0, 4)}.png` };
    } finally { wrap.remove(); }
  }
  async function snap(copy) {
    const btn = copy ? $('tkSnapCopy') : $('tkSnap'), label = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'Đang tạo ảnh…';
    try {
      const { blob, name } = await snapPng();
      if (copy) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); msg($('tkMsg'), 'Đã sao chép ảnh — dán (Ctrl + V) vào Zalo / email / Word.', true); }
      else { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); msg($('tkMsg'), `Đã tải ảnh ${name}.`, true); }
    } catch (e) { msg($('tkMsg'), esc(e.message || String(e))); }
    btn.disabled = false; btn.innerHTML = label;
  }
  $('tkSnap').addEventListener('click', () => snap(false));
  $('tkSnapCopy').addEventListener('click', () => snap(true));

  // ------------------------------------------------------------ tab "Trừ điểm đi muộn"
  // Thả ảnh chụp bảng "DANH SÁCH ĐI MUỘN THÁNG m/yyyy" (đọc chữ bằng tesseract.js, như PDF không có lớp chữ) hoặc file Excel đó.
  // Mỗi lượt = 1 dòng {id, ma, maDoc?, raw, ten, bp, ngay, gio, diem, diemDoan?, bo?} trong archive[k].diMuon.ds; thả thêm ảnh thì gộp, dòng trùng (cùng mã + ngày) bỏ qua.
  let muonAnh = '', muonDang = false;
  async function anhOcr(file) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('không mở được ảnh')); i.src = url; });
    const sc = Math.max(1, Math.min(4, 3200 / img.naturalWidth));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    xoaKeBang(c);
    if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    const worker = await window.Tesseract.createWorker('vie', 1);
    try { await worker.setParameters({ tessedit_pageseg_mode: '6' }); const { data } = await worker.recognize(c); muonAnh = url; return data.text; }
    finally { await worker.terminate(); }
  }
  const muonKey = (ma, ngay) => ma + '|' + ngay;
  async function napMuon(files) {
    const k = cur(); if (!k || muonDang) return;
    const arr = [...(files || [])].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|bmp|gif|xlsx|xls)$/i.test(f.name));
    if (!arr.length) { msg($('dmMsg'), 'Chỉ nhận ảnh (png, jpg, webp…) hoặc file Excel danh sách đi muộn.'); return; }
    muonDang = true;
    const e = archive[k], dm = e.diMuon || (e.diMuon = { ds: [], nguon: [] }), R = e.roster || [];
    const kq = [], loi = [];
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i], anh = !/\.(xlsx|xls)$/i.test(f.name);
      msg($('dmMsg'), `⏳ Đang đọc ${anh ? 'ảnh' : 'file'} ${i + 1}/${arr.length}: <b>${esc(f.name || 'ảnh dán')}</b>${anh ? ' — lần đầu cần tải bộ nhận dạng chữ, khoảng 10–30 giây…' : '…'}`, true);
      try {
        let list;
        if (anh) list = K.parseDiMuonText(await anhOcr(f), k);
        else {
          const wb = XLSX.read(await readBuf(f), { type: 'array', cellDates: true }); list = null; let err = null;
          for (const n of wb.SheetNames) { try { list = K.parseDiMuonSheet(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null })); if (list.length) break; } catch (x) { err = x; } }
          if (!list) throw err || new Error('không đọc được');
        }
        if (!list.length) throw new Error(anh ? 'không đọc ra dòng nào có Mã NV + ngày giờ vào (ảnh mờ / bị cắt?) — thử chụp rõ hơn hoặc thả file Excel' : 'không có dòng nào có Mã NV + TG vào');
        K.ganMaDiMuon(list, R); K.suaDiemTongDiMuon(list);
        const co = new Set(dm.ds.flatMap(y => [muonKey(y.ma, y.ngay), y.maDoc ? muonKey(y.maDoc, y.ngay) : '']));
        let moi = 0;
        list.forEach(x => { if (co.has(muonKey(x.ma, x.ngay)) || (x.maDoc && co.has(muonKey(x.maDoc, x.ngay)))) return; co.add(muonKey(x.ma, x.ngay)); dm.ds.push(Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }, x)); moi++; });
        dm.nguon.push({ file: f.name || 'ảnh dán', luc: new Date().toISOString(), n: list.length, moi });
        kq.push({ f: f.name || 'ảnh dán', n: list.length, moi, diem: list.reduce((s, x) => s + x.diem, 0), thang: [...new Set(list.map(x => x.ngay.slice(0, 7)))] });
      } catch (x) { loi.push(`${esc(f.name || 'ảnh dán')}: ${esc(x.message || x)}`); }
    }
    muonDang = false;
    if (kq.length) touch(k);
    const lech = [...new Set(kq.flatMap(x => x.thang))].filter(t => t !== k);
    msg($('dmMsg'), kq.map(x => `✓ <b>${esc(x.f)}</b>: đọc được <b>${x.n}</b> lượt đi muộn (tổng ${x.diem} điểm)${x.moi < x.n ? ` — ${x.n - x.moi} lượt đã có từ trước, bỏ qua` : ''}.`).join('<br>')
      + (kq.length ? '<br>So từng dòng với ảnh / file gốc bên dưới; sai thì sửa ô <b>Mã NV</b> / <b>Điểm trừ</b>, bỏ tick để không trừ.' : '')
      + (lech.length ? `<br>⚠ Có ngày thuộc tháng ${lech.map(t => kyLabel(t)).join(', ')} — khác kỳ đang mở (${kyLabel(k)}). Nếu thả nhầm kỳ, bấm "Xóa danh sách" rồi chọn đúng kỳ trước khi thả.` : '')
      + (loi.length ? `<br>❌ Không đọc được: ${loi.join('<br>')}` : ''), !loi.length && !lech.length);
    renderAll();
  }
  function renderMuon() {
    const k = cur(), e = archive[k] || {}, ds = (e.diMuon || {}).ds || [], R = e.roster || [];
    const byMa = {}; R.forEach(r => { byMa[r.ma] = r; });
    const L = ds.slice().sort((a, b) => (byMa[b.ma] ? 1 : 0) - (byMa[a.ma] ? 1 : 0) || a.ma.localeCompare(b.ma) || (a.ngay + a.gio).localeCompare(b.ngay + b.gio));
    const gop = K.gopDiMuon(ds.filter(x => byMa[x.ma])), ngoai = {};
    ds.filter(x => !byMa[x.ma] && !x.bo).forEach(x => { ngoai[x.ma] = ngoai[x.ma] || (x.ten || x.raw || x.ma); });
    const tong = Object.values(gop).reduce((s, o) => s + o.diem, 0);
    const muc = K.mucDiMuon(ds.filter(x => byMa[x.ma])), gopAll = K.gopDiMuon(ds), dauNguoi = {};
    $('dmSum').innerHTML = !ds.length ? '' : `<div class="dm-sum"><b>Kỳ ${kyLabel(k)}:</b> ${ds.filter(x => !x.bo).length} lượt đi muộn · trừ <b>${fmtD(tong)}</b> điểm của <b>${Object.keys(gop).length}</b> người trong danh sách KPIs${Object.keys(gop).length ? ': ' + Object.keys(gop).map(m => `${esc(byMa[m].ten)} <b>−${fmtD(gop[m].diem)}</b> (${gop[m].lan} lần)`).join(', ') : ''}.`
      + (Object.keys(ngoai).length ? `<br><span class="muted">${Object.keys(ngoai).length} người không có trong danh sách KPIs VP.HCM của kỳ → không trừ: ${Object.keys(ngoai).map(m => `${esc(ngoai[m])} (${esc(m)})`).join(', ')}.</span>` : '') + '</div>';
    $('dmAnhBox').hidden = !muonAnh; if (muonAnh) $('dmAnh').src = muonAnh;
    $('dmXoa').hidden = !ds.length;
    $('dmBody').innerHTML = L.length ? L.map(x => {
      const nv = byMa[x.ma], lech = nv && !x.bo && Number(x.diem) !== muc;
      const ghi = [!nv ? 'Không có trong danh sách KPIs — không trừ' : '', x.maDoc ? `Mã đọc được ${esc(x.maDoc)}, khớp theo họ tên` : '', x.diemDoan ? `Không đọc được điểm — để mặc định ${K.DIEM_DI_MUON}` : '',
        lech ? `⚠ <b>Điểm lượt này ${esc(x.diem)}</b> khác mức thường ${muc}/lần — ô này là điểm của <b>1 lần</b> đi muộn, không phải cột "Tổng KPI trừ" trên ảnh` : '',
        ...(x.kiem || []).map(v => '⚠ ' + esc(v))].filter(Boolean).join(' · ');
      const g = gopAll[x.ma], dau = !dauNguoi[x.ma] && (dauNguoi[x.ma] = 1);
      const tongNguoi = dau && g ? `<b>${fmtD(g.diem)}</b><div class="src">${g.lan} lần</div>` : '';
      return `<tr class="${!nv || x.bo ? 'off' : ''}${nv && !x.bo && ((x.kiem || []).length || x.diemDoan || lech) ? ' kiem' : ''}" data-id="${esc(x.id)}"><td style="text-align:center"><input type="checkbox" data-dm="bo"${x.bo ? '' : ' checked'} title="Tính trừ điểm lượt này"></td>
        <td><input class="cell ma" data-dm="ma" value="${esc(x.ma)}"></td><td class="name">${nv ? esc(nv.ten) : '<span class="src">—</span>'}</td>
        <td style="white-space:normal;max-width:280px">${esc(x.ten ? x.ten + (x.bp ? ' · ' + x.bp : '') : x.raw)}</td>
        <td>${esc(x.ngay.slice(8, 10) + '/' + x.ngay.slice(5, 7) + '/' + x.ngay.slice(0, 4))}</td><td>${esc(x.gio)}</td>
        <td class="r"><input class="cell" type="number" min="0" step="5" data-dm="diem" value="${esc(x.diem)}"></td>
        <td class="r">${tongNguoi}</td>
        <td style="white-space:normal;max-width:260px" class="src">${ghi}</td><td><button class="b sm del" type="button" data-dmxoa="1" title="Xóa dòng này">×</button></td></tr>`;
    }).join('') : `<tr><td colspan="10" style="text-align:center;color:#9ca3af;padding:20px">Kỳ ${kyLabel(k)} chưa có danh sách đi muộn — thả ảnh chụp hoặc file Excel vào ô phía trên.</td></tr>`;
  }
  const dmZone = $('dmZone');
  dmZone.addEventListener('click', () => $('dmFile').click());
  dmZone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('dmFile').click(); } });
  dmZone.addEventListener('dragover', e => { e.preventDefault(); dmZone.classList.add('drag'); });
  dmZone.addEventListener('dragleave', () => dmZone.classList.remove('drag'));
  dmZone.addEventListener('drop', e => { e.preventDefault(); dmZone.classList.remove('drag'); napMuon(e.dataTransfer.files); });
  $('dmFile').addEventListener('change', () => { napMuon($('dmFile').files); $('dmFile').value = ''; });
  // dán ảnh chụp màn hình (Ctrl+V) khi đang mở tab này
  document.addEventListener('paste', e => {
    if (tab() !== 'di-muon' || !cur() || /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) return;
    const fs = [...((e.clipboardData || {}).items || [])].filter(it => it.kind === 'file' && /^image\//.test(it.type)).map(it => it.getAsFile()).filter(Boolean);
    if (fs.length) { e.preventDefault(); napMuon(fs); }
  });
  $('dmBody').addEventListener('change', e => {
    const t = e.target.closest('[data-dm]'); if (!t) return;
    const k = cur(), x = ((archive[k].diMuon || {}).ds || []).find(v => v.id === t.closest('tr').dataset.id); if (!x) return;
    if (t.dataset.dm === 'bo') x.bo = !t.checked;
    else if (t.dataset.dm === 'ma') { const v = t.value.replace(/\D/g, ''); x.ma = v.length && v.length < 6 ? v.padStart(6, '0') : v; delete x.maDoc; delete x.kiem; }
    else if (t.dataset.dm === 'diem') { x.diem = Math.max(0, Number(t.value) || 0); delete x.diemDoan; delete x.kiem; }
    touch(k); renderAll();
  });
  $('dmBody').addEventListener('click', e => {
    if (!e.target.closest('[data-dmxoa]')) return;
    const k = cur(), id = e.target.closest('tr').dataset.id;
    archive[k].diMuon.ds = archive[k].diMuon.ds.filter(v => v.id !== id); touch(k); renderAll();
  });
  $('dmXoa').addEventListener('click', () => {
    const k = cur(); if (!confirm(`Xóa toàn bộ danh sách đi muộn của kỳ ${kyLabel(k)}? (Điểm trừ đi muộn trên bảng tổng hợp sẽ về 0.)`)) return;
    delete archive[k].diMuon; muonAnh = ''; msg($('dmMsg'), ''); touch(k); renderAll();
  });

  // ------------------------------------------------------------ tab "Thống kê báo cáo" (sheet "BC Tm.yy HCM")
  // Đọc tin báo cáo trong nhóm Viber (ảnh chụp / chữ copy) -> archive[k].baoCao = { ds:[tin], sua:{'ma|cột': số sửa tay}, alias:{tên Viber: ma} };
  // mỗi tin {id, ngayGui, gio, nguoi, ma, loai, ngay, ngayRo, tuan, tuanTay?, nd, nguon, bo?}. Số trong sheet = số ngày báo cáo khác nhau của
  // (nhân viên, loại, tuần). Mẫu sheet: kỳ này, không có thì kỳ gần nhất trước đó.
  const BCX = window.KPI_BC;
  function bcMau(k) {
    if (!k) return '';
    if ((archive[k] || {}).bc) return k;
    return kys().filter(x => x < k && archive[x].bc)[0] || kys().find(x => archive[x].bc) || '';
  }
  const bcMoCau = {}, bcLoiCau = {};
  function bcTaiCau(mk) {
    const bc = archive[mk].bc;
    if (!bcMoCau[mk] || bcMoCau[mk].luc !== bc.luc) {
      const p = layBC(mk).then(ws => { if (!ws) throw new Error('chưa có bản sheet trên máy này / hệ thống'); bc.cau = BCX.cauTruc(ws); delete bcLoiCau[mk]; touch(mk); renderBaoCao(); return bc.cau; })
        .catch(x => { bcLoiCau[mk] = `Không mở được sheet mẫu "${esc(bc.sheet)}": ${esc(x.message || x)} — thả lại file tổng hợp vào ô ③ (Nạp file KPI).`; renderBaoCao(); throw x; });
      p.luc = bc.luc; bcMoCau[mk] = p;
    }
    return bcMoCau[mk];
  }
  function bcCau(k) {
    const mk = bcMau(k); if (!mk || !BCX) return null;
    if (archive[mk].bc.cau) return archive[mk].bc.cau;
    bcTaiCau(mk).catch(() => {});
    return null;
  }
  async function bcCauCho(k) { const mk = bcMau(k); if (!mk || !BCX) return null; return archive[mk].bc.cau || await bcTaiCau(mk); }
  function sangBaoCao(files) {
    if (!cur()) { note('Chưa có kỳ nào — nạp danh sách nhân viên (ô ①) trước, rồi thả ảnh Viber vào tab "Thống kê báo cáo".'); return; }
    startOpen = false;
    if (location.hash !== '#bao-cao') location.hash = '#bao-cao';
    renderTop(); if (rows && cur()) renderTabs();
    $('bcZone').scrollIntoView({ behavior: 'smooth', block: 'center' });
    napBaoCao(files);
  }
  const bcData = k => { const e = archive[k]; return e.baoCao || (e.baoCao = { ds: [], sua: {}, alias: {} }); };
  // từ khóa người dùng thêm cho từng loại (gộp mọi kỳ, kỳ sau đè kỳ trước)
  function bcTuKhoa() { const m = {}; kys().slice().reverse().forEach(x => Object.assign(m, ((archive[x] || {}).baoCao || {}).tuKhoa || {})); Object.keys(m).forEach(l => { if (!String(m[l] || '').trim()) delete m[l]; }); return m; }
  function bcAlias() { const m = {}; kys().slice().reverse().forEach(x => Object.assign(m, ((archive[x] || {}).baoCao || {}).alias || {})); return m; }
  // tên cột hiển thị = đúng tên cột trong sheet mẫu của người dùng (vd "Báo cáo đơn hàng/Báo lỗi không phát sinh đơn hàng hàng tuần của TDV")
  const bcTenCot = o => String((o && o.ten) || '').replace(/\s+/g, ' ').trim() || BCX.TEN_LOAI[o && o.loai] || (o && o.loai) || '';
  const bcTenLoai = (loai, cau) => bcTenCot((cau && cau.cot.find(o => o.loai === loai)) || { loai });
  function bcViTri(x, cau) {
    if (!x.ma) return { loi: 'Chưa rõ nhân viên — chọn ở cột Nhân viên' };
    if (!cau.nv.some(n => n.ma === x.ma)) return { loi: 'Nhân viên này không có dòng trong sheet BC' };
    if (x.tuan === 0) return { loi: 'Báo cáo của tháng trước — không tính vào kỳ này' };
    if (x.tuan === -1) return { loi: 'Ngày báo cáo sau tháng của kỳ — không tính' };
    if (!x.tuan) return { loi: 'Chưa rõ ngày — chọn tuần' };
    const o = cau.cot.find(c => c.nhom === x.tuan - 1 && c.loai === x.loai);
    if (!o) return { loi: `Tuần ${x.tuan} trong sheet không có cột "${bcTenLoai(x.loai, cau)}" — đổi tuần / loại nếu đọc sai` };
    return { c: o.c };
  }
  function bcDem(k, cau) {
    const d = (archive[k] || {}).baoCao || {}, sua = d.sua || {}, tu = {}, canh = {};
    (d.ds || []).forEach(x => {
      const v = bcViTri(x, cau); canh[x.id] = v.loi || '';
      if (x.bo || !v.c) return;
      const o = tu[x.ma] = tu[x.ma] || {}; (o[v.c] = o[v.c] || new Set()).add(x.ngay || x.id);
    });
    const auto = {}, cuoi = {};
    cau.nv.forEach(n => {
      if (!n.ma) return; auto[n.ma] = {}; cuoi[n.ma] = {};
      cau.cot.forEach(o => { const sl = tu[n.ma] && tu[n.ma][o.c] ? tu[n.ma][o.c].size : 0, a = BCX.DEM_NGAY[o.loai] ? sl : Math.min(sl, 1), s = sua[n.ma + '|' + o.c]; auto[n.ma][o.c] = a; cuoi[n.ma][o.c] = s !== undefined ? s : a; });
    });
    return { auto, cuoi, canh };
  }
  const dmy4 = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
  function renderBaoCao() {
    const k = cur(); if (!k || !BCX || !$('bcGrid')) return;
    const mk = bcMau(k), cau = bcCau(k), B = BCX.tuanCua(k);
    $('bcMau').innerHTML = (mk ? `Mẫu: sheet <b>${esc(archive[mk].bc.sheet)}</b>${mk !== k ? ` của kỳ ${kyLabel(mk)} — khi xuất đổi tên thành "${bcViDu(k)}"` : ''}. Khi bấm <b>Xuất Excel</b>, sheet này được đổi nhãn tuần theo ${kyLabel(k)}, xóa số cũ và điền số dưới đây.`
      : `<span class="tk-err" style="display:inline-block;margin:0">Chưa có sheet mẫu "${bcViDu(k)}" — bấm <b>Nạp file KPI</b> rồi thả file tổng hợp có sheet đó vào ô ③.</span>`)
      + `<br>Tuần của ${kyLabel(k)}: ${B.map((b, i) => `<b>T${i + 1}</b> ${b.tu.slice(8)}/${b.tu.slice(5, 7)}–${b.den.slice(8)}/${b.den.slice(5, 7)}`).join(' · ')} <span class="src">(thứ 2 – thứ 7; tin gửi chủ nhật tính vào tuần vừa xong · báo cáo tuần gửi nhiều lần trong tuần vẫn tính 1, riêng thu tiền ngay / chấm công đếm theo số ngày gửi)</span>`;
    const nvs = cau ? cau.nv.filter(n => n.ma) : [], giu = $('bcNguoi').value;
    $('bcNguoi').innerHTML = '<option value="">— theo tên trong tin —</option>' + nvs.map(n => `<option value="${esc(n.ma)}">${esc(n.ten)}${n.bp ? ' · ' + esc(n.bp) : ''}</option>`).join('');
    $('bcNguoi').value = nvs.some(n => n.ma === giu) ? giu : '';
    $('bcAnhBox').hidden = !bcAnhUrl; if (bcAnhUrl) $('bcAnh').src = bcAnhUrl;
    if (!cau) { $('bcTitle').textContent = ''; $('bcGrid').innerHTML = mk ? `<tbody><tr><td style="padding:20px;color:#9ca3af">${bcLoiCau[mk] ? '<span class="tk-err" style="display:inline-block;margin:0">' + bcLoiCau[mk] + '</span>' : '⏳ Đang mở sheet mẫu…'}</td></tr></tbody>` : ''; $('bcBody').innerHTML = ''; $('bcXoa').hidden = true; $('bcDsTitle').textContent = 'Tin báo cáo đã đọc'; return; }
    const d = (archive[k] || {}).baoCao || {}, ds = d.ds || [], sua = d.sua || {}, { auto, cuoi, canh } = bcDem(k, cau);
    $('bcTitle').textContent = `THỐNG KÊ BÁO CÁO THÁNG ${+k.slice(5)}.${k.slice(2, 4)}_CN HCM`;
    // bảng giống sheet: tuần -> các cột báo cáo
    const dauNhom = new Set(cau.nhom.map(g => g.c1));
    // chỉ hiện các tuần có trong tháng — nhóm cột tuần thừa của mẫu (vd tuần 6) không hiện, khi xuất Excel thì ẩn cột
    const cot = cau.cot.filter(o => BCX.nhanTuan(k, o.nhom));
    let h1 = '<tr><th rowspan="2" class="r">STT</th><th rowspan="2">Mã NV</th><th rowspan="2" style="min-width:150px">Họ tên</th><th rowspan="2">BP</th>';
    cau.nhom.forEach((g, i) => { const n = cau.cot.filter(o => o.nhom === i).length; if (n && BCX.nhanTuan(k, i)) h1 += `<th class="wk" colspan="${n}">${esc(BCX.nhanTuan(k, i))}</th>`; });
    h1 += '<th rowspan="2" class="r">Tổng</th></tr>';
    const h2 = '<tr>' + cot.map(o => `<th class="ty${dauNhom.has(o.c) ? ' n0' : ''}" title="${esc(bcTenCot(o))}">${esc(bcTenCot(o))}</th>`).join('') + '</tr>';
    const tongCot = {}; let tongAll = 0;
    const body = cau.nv.map((n, i) => {
      let tong = 0;
      const tds = cot.map(o => {
        if (!n.ma) return `<td${dauNhom.has(o.c) ? ' class="n0"' : ''}></td>`;
        const key = n.ma + '|' + o.c, v = Number(cuoi[n.ma][o.c]) || 0, a = auto[n.ma][o.c], laSua = key in sua;
        tong += v; tongCot[o.c] = (tongCot[o.c] || 0) + v;
        return `<td${dauNhom.has(o.c) ? ' class="n0"' : ''}><input class="cell${laSua ? ' sua' : v ? ' co' : ''}" data-bcma="${esc(n.ma)}" data-bcc="${o.c}" value="${v || ''}" inputmode="numeric" title="${esc(o.ten)}${laSua ? ` — sửa tay (tự đếm: ${a})` : ''}"></td>`;
      }).join('');
      tongAll += tong;
      return `<tr><td class="r">${i + 1}</td><td>${esc(n.ma)}</td><td class="name">${esc(n.ten)}</td><td class="kv-badge">${esc(n.bp)}</td>${tds}<td class="tong">${tong || ''}</td></tr>`;
    }).join('');
    const foot = `<tr><td colspan="4">TỔNG CỘNG</td>${cot.map(o => `<td style="text-align:center"${dauNhom.has(o.c) ? ' class="n0"' : ''}>${tongCot[o.c] || ''}</td>`).join('')}<td class="tong">${tongAll || ''}</td></tr>`;
    $('bcGrid').innerHTML = `<thead>${h1}${h2}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot>`;
    // danh sách tin đã đọc
    const loaiDs = []; cau.cot.forEach(o => { if (!loaiDs.includes(o.loai)) loaiDs.push(o.loai); });
    const tk = bcTuKhoa();
    $('bcTkBody').innerHTML = loaiDs.map(l => `<tr><td>${esc(bcTenLoai(l, cau))}</td><td style="white-space:normal;max-width:360px">${esc(BCX.TU_KHOA[l] || '— (cột riêng của sheet, chưa có từ khóa)')}</td><td><input class="cell txt" type="text" data-bctk="${esc(l)}" value="${esc(tk[l] || '')}" placeholder="vd ${l === 'ctkm' ? 'km hcm, bc km' : 'viết tắt 1, viết tắt 2'}"></td></tr>`).join('');
    const L = ds.slice().sort((a, b) => (a.ngay || a.ngayGui || '9').localeCompare(b.ngay || b.ngayGui || '9') || (a.ma || '').localeCompare(b.ma || '') || (a.ngayGui + a.gio).localeCompare(b.ngayGui + b.gio));
    const tinh = ds.filter(x => !x.bo && !canh[x.id]).length;
    $('bcDsTitle').textContent = `Tin báo cáo đã đọc (${ds.length}${ds.length ? ` · ${tinh} tin được tính` : ''})`;
    $('bcXoa').hidden = !ds.length;
    $('bcBody').innerHTML = L.length ? L.map(x => {
      const loi = canh[x.id], lo = loaiDs.includes(x.loai) ? loaiDs : [...loaiDs, x.loai];
      return `<tr class="${x.bo || loi ? 'off' : ''}${loi && !x.bo ? ' kiem' : ''}" data-id="${esc(x.id)}"><td style="text-align:center"><input type="checkbox" data-bc="bo"${x.bo ? '' : ' checked'} title="Tính tin này"></td>
        <td style="white-space:nowrap">${esc(dmy4(x.ngayGui))}${x.gio ? `<div class="src">${esc(x.gio)}</div>` : ''}</td>
        <td>${esc(x.nguoi || '—')}</td>
        <td><select class="cell" data-bc="ma"><option value="">— chọn —</option>${nvs.map(n => `<option value="${esc(n.ma)}"${n.ma === x.ma ? ' selected' : ''}>${esc(n.ten)}</option>`).join('')}</select></td>
        <td><select class="cell" data-bc="loai">${lo.map(l => `<option value="${esc(l)}"${l === x.loai ? ' selected' : ''}>${esc(bcTenLoai(l, cau))}</option>`).join('')}</select></td>
        <td><input class="cell d" type="date" data-bc="ngay" value="${esc(x.ngay || '')}" title="${x.ngayRo ? 'Không thấy ngày gửi — lấy ngày ghi trong tin' : 'Ngày gửi (dòng ngày trên ảnh)'}"></td>
        <td><select class="cell" data-bc="tuan"><option value=""${x.tuan === '' ? ' selected' : ''}>—</option><option value="0"${x.tuan === 0 ? ' selected' : ''}>tháng trước</option>${B.map((b, i) => `<option value="${i + 1}"${x.tuan === i + 1 ? ' selected' : ''}>T${i + 1}</option>`).join('')}</select></td>
        <td class="bc-nd">${esc(x.nd)}<div class="src">${esc(x.nguon || '')}</div></td>
        <td style="white-space:normal;max-width:240px" class="src">${loi ? '⚠ ' + esc(loi) : ''}</td>
        <td><button class="b sm del" type="button" data-bcxoa="1" title="Xóa tin này">×</button></td></tr>`;
    }).join('') : `<tr><td colspan="10" style="text-align:center;color:#9ca3af;padding:20px">Kỳ ${kyLabel(k)} chưa có tin báo cáo nào — thả ảnh chụp nhóm Viber hoặc dán chữ copy vào ô phía trên.</td></tr>`;
  }
  function bcCtx(k, cau, state) {
    const ma = $('bcNguoi').value;
    return { k, nv: cau.nv, alias: bcAlias(), tuKhoa: bcTuKhoa(), nguoi: ma ? { raw: '', ma } : null, ngayGui: (state && state.ngayGui) || $('bcNgay').value || '' };
  }
  // Chỉ tính tin nằm dưới tên người gửi: ảnh / đoạn chữ có tên thì bỏ các tin phía trên tên đầu tiên (bị cắt mất tên);
  // không có tên nào thì chỉ tính khi đã chọn ô "Người gửi". -> r.items còn lại, r.boTren = số tin bỏ.
  function bcLocTen(r) {
    const giu = r.coTen ? r.items.filter(x => !x.truocTen) : $('bcNguoi').value ? r.items : [];
    r.boTren = r.items.length - giu.length; r.items = giu; giu.forEach(x => { delete x.truocTen; });
    return r;
  }
  function bcThem(k, items, nguon) {
    const d = bcData(k); let moi = 0;
    items.forEach(x => { x.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); x.nguon = nguon; if (BCX.gopTin(d.ds, x)) moi++; });
    return moi;
  }
  function bcTomTat(r) {
    const chuaRo = r.items.filter(x => !x.ma).length, khongNgay = r.items.filter(x => x.tuan === '').length;
    return `đọc được <b>${r.items.length}</b> báo cáo${r.moi < r.items.length ? ` (${r.items.length - r.moi} tin đã có, bỏ qua)` : ''}${r.khac ? ` · ${r.khac} tin khác (không phải báo cáo) bỏ qua` : ''}`
      + (r.boTren ? ` · bỏ ${r.boTren} tin ${r.coTen ? 'phía trên, không thấy tên người gửi' : 'vì không thấy tên người gửi (chọn ô Người gửi nếu cả ảnh / đoạn là của 1 người)'}` : '')
      + (chuaRo ? ` · ⚠ ${chuaRo} tin chưa nhận ra người gửi` : '') + (khongNgay ? ` · ⚠ ${khongNgay} tin chưa rõ ngày` : '');
  }
  // ảnh chụp Viber -> chữ theo thứ tự trên ảnh, kèm dòng "@@NGAY …" (dòng ngày nền xám) và "@@NGUOI …" (tên cạnh ảnh đại diện)
  function nhiPhan(g, W, H, dao) {
    const im = g.getImageData(0, 0, W, H), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, v = dao ? (l > 215 ? 0 : 255) : (l < 190 ? 0 : 255); d[i] = d[i + 1] = d[i + 2] = v; }
    g.putImageData(im, 0, 0);
  }
  async function docAnhViber(file, worker) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('không mở được ảnh')); i.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight;
    const c1 = document.createElement('canvas'); c1.width = w; c1.height = h;
    const g1 = c1.getContext('2d', { willReadFrequently: true }); g1.fillStyle = '#fff'; g1.fillRect(0, 0, w, h); g1.drawImage(img, 0, 0);
    const vien = BCX.timVien(g1, w, h), ava = BCX.timAvatar(g1, w, h), dong = [];
    const vung = async (b, sc, dao) => {
      const W = b.x2 - b.x1 + 1, H = b.y2 - b.y1 + 1; if (W < 8 || H < 6) return '';
      const c = document.createElement('canvas'); c.width = Math.round(W * sc) + 24; c.height = Math.round(H * sc) + 24;
      const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
      g.drawImage(img, b.x1, b.y1, W, H, 12, 12, Math.round(W * sc), Math.round(H * sc));
      nhiPhan(g, c.width, c.height, dao);
      await worker.setParameters({ tessedit_pageseg_mode: '7' });
      return (await worker.recognize(c)).data.text.replace(/\s+/g, ' ').trim();
    };
    for (const b of vien) { const p = Math.round((b.y2 - b.y1) / 2), t = await vung({ x1: b.x1 + p, x2: b.x2 - p, y1: b.y1, y2: b.y2 }, 3, true); if (t) dong.push({ y: b.y1, x: -1, t: '@@NGAY ' + t }); }
    for (const a of ava) {
      const b = { x1: Math.min(w - 2, a.x2 + 6), x2: Math.min(w - 1, a.x2 + 6 + Math.round(w * 0.45)), y1: Math.max(0, a.cy - 12), y2: Math.min(h - 1, a.cy + 12) };
      vien.forEach(v => { if (v.y1 <= b.y2 && v.y2 >= b.y1 && v.x1 > b.x1) b.x2 = Math.min(b.x2, v.x1 - 4); }); // dòng ngày nằm cùng hàng với tên -> cắt bớt
      const t = await vung(b, 3, false); if (t) dong.push({ y: a.y1, x: -1, t: '@@NGUOI ' + t });
    }
    const sc = Math.min(3, Math.max(1.5, 1800 / w));
    const c = document.createElement('canvas'); c.width = Math.round(w * sc); c.height = Math.round(h * sc);
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    vien.forEach(b => g.fillRect(b.x1 * sc - 2, b.y1 * sc - 2, (b.x2 - b.x1 + 1) * sc + 4, (b.y2 - b.y1 + 1) * sc + 4));
    nhiPhan(g, c.width, c.height, false);
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const r = await worker.recognize(c, {}, { text: true, blocks: true });
    let co = 0;
    (r.data.blocks || []).forEach(bl => (bl.paragraphs || []).forEach(p => (p.lines || []).forEach(l => { const t = (l.text || '').trim(); if (t) { co++; dong.push({ y: l.bbox.y0 / sc, x: l.bbox.x0 / sc, t }); } })));
    if (!co) String(r.data.text || '').split('\n').forEach((t, i) => { if (t.trim()) dong.push({ y: 1e6 + i, x: 0, t: t.trim() }); });
    dong.sort((a, b) => a.y - b.y || a.x - b.x);
    return { text: dong.map(x => x.t).join('\n'), url };
  }
  let bcDang = false, bcAnhUrl = '';
  async function napBaoCao(files) {
    const k = cur(); if (!k || !BCX) return;
    if (bcDang) { msg($('bcMsg'), '⏳ Đang đọc ảnh trước, chờ xong rồi thả tiếp.', true); return; }
    // thứ tự đọc = theo tên file (ảnh chụp lần lượt có tên tăng dần) -> người gửi / ngày của ảnh trước nối sang ảnh sau
    const arr = [...(files || [])].filter(laAnh).sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
    if (!arr.length) { msg($('bcMsg'), 'Ô này nhận <b>ảnh</b> chụp màn hình (png, jpg, webp…). Chữ copy từ Viber thì dán vào ô bên phải rồi bấm <b>Đọc đoạn chữ</b>.'); return; }
    bcDang = true;
    let cau = null;
    try { msg($('bcMsg'), '⏳ Đang mở sheet mẫu BC…', true); cau = await bcCauCho(k); } catch (x) { cau = null; }
    if (!cau) { bcDang = false; msg($('bcMsg'), bcMau(k) ? (bcLoiCau[bcMau(k)] || 'Không mở được sheet mẫu BC.') : `Chưa có sheet mẫu "${bcViDu(k)}" — bấm <b>Nạp file KPI</b> rồi thả file tổng hợp có sheet đó vào ô ③.`); return; }
    const kq = [], loi = []; let worker = null, state = null;
    try {
      msg($('bcMsg'), '⏳ Đang tải bộ nhận dạng chữ (lần đầu khoảng 10–30 giây)…', true);
      if (!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
      worker = await window.Tesseract.createWorker('vie', 1);
      for (let i = 0; i < arr.length; i++) {
        const f = arr[i], ten = f.name && !/^image\.(png|jpe?g)$/i.test(f.name) ? f.name : `ảnh dán ${new Date().toLocaleTimeString('vi-VN')}`;
        msg($('bcMsg'), `⏳ Đang đọc ảnh ${i + 1}/${arr.length}: <b>${esc(ten)}</b>… (mỗi ảnh khoảng 5–10 giây${arr.length > 3 ? `, còn khoảng ${Math.ceil((arr.length - i) * 7 / 60)} phút` : ''} — để nguyên trang này)`, true);
        try {
          const { text, url } = await docAnhViber(f, worker);
          const r = bcLocTen(BCX.docChu(text, bcCtx(k, cau, state))); state = r.state;
          r.moi = bcThem(k, r.items, ten); kq.push({ ten, r });
          if (bcAnhUrl) URL.revokeObjectURL(bcAnhUrl); bcAnhUrl = url;
        } catch (x) { loi.push(`${esc(ten)}: ${esc(x.message || x)}`); }
      }
    } catch (x) { loi.push('Không tải được bộ nhận dạng chữ: ' + esc(x.message || x)); }
    finally { if (worker) { try { await worker.terminate(); } catch (x) {} } bcDang = false; }
    if (kq.some(o => o.r.items.length)) touch(k);
    msg($('bcMsg'), kq.map(o => `✓ <b>${esc(o.ten)}</b>: ${bcTomTat(o.r)}.`).join('<br>')
      + (kq.length ? '<br>Đối chiếu bảng tin bên dưới với ảnh; sai người / loại / tuần thì chọn lại, bỏ tick tin không tính.' : '')
      + (loi.length ? `<br>❌ Không đọc được: ${loi.join('<br>')}` : ''), !loi.length && !kq.some(o => o.r.items.some(x => !x.ma || x.tuan === '')));
    renderAll();
  }
  async function docDoanChu() {
    const k = cur(), t = $('bcText').value; if (!k || !BCX) return;
    if (!t.trim()) { msg($('bcMsg'), 'Dán chữ copy từ Viber vào ô trước, rồi bấm <b>Đọc đoạn chữ</b>.'); return; }
    let cau = null; try { cau = await bcCauCho(k); } catch (x) { cau = null; }
    if (!cau) { msg($('bcMsg'), bcMau(k) ? (bcLoiCau[bcMau(k)] || 'Không mở được sheet mẫu BC.') : `Chưa có sheet mẫu "${bcViDu(k)}" — bấm <b>Nạp file KPI</b> rồi thả file tổng hợp có sheet đó vào ô ③.`); return; }
    const r = bcLocTen(BCX.docChu(t, bcCtx(k, cau, null))); r.moi = bcThem(k, r.items, 'chữ dán');
    if (r.items.length) { touch(k); $('bcText').value = ''; }
    msg($('bcMsg'), r.items.length ? `✓ Đoạn chữ: ${bcTomTat(r)}.` : `Không thấy tin báo cáo nào trong đoạn chữ${r.khac ? ` (${r.khac} tin không có tên loại báo cáo)` : ''}. Tin phải có tên loại báo cáo (vd "BC thu tiền ngay", "BCCL tồn kho SS-TT", "CTKM", "công nợ"…); không có tên người gửi thì chọn ở ô <b>Người gửi</b>.`, r.items.length && !r.items.some(x => !x.ma || x.tuan === ''));
    renderAll();
  }
  const bcZone = $('bcZone');
  bcZone.addEventListener('click', () => $('bcFile').click());
  bcZone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('bcFile').click(); } });
  bcZone.addEventListener('dragover', e => { e.preventDefault(); bcZone.classList.add('drag'); });
  bcZone.addEventListener('dragleave', () => bcZone.classList.remove('drag'));
  bcZone.addEventListener('drop', e => { e.preventDefault(); bcZone.classList.remove('drag'); napBaoCao(e.dataTransfer.files); });
  $('bcFile').addEventListener('change', () => { napBaoCao($('bcFile').files); $('bcFile').value = ''; });
  $('bcDoc').addEventListener('click', docDoanChu);
  // Ctrl+V khi đang mở tab: ảnh -> đọc ảnh; chữ (không đứng trong ô nhập) -> đọc đoạn chữ
  document.addEventListener('paste', e => {
    if (tab() !== 'bao-cao' || !cur()) return;
    const ae = document.activeElement || {}, cd = e.clipboardData || {};
    const fs = [...(cd.items || [])].filter(it => it.kind === 'file' && /^image\//.test(it.type)).map(it => it.getAsFile()).filter(Boolean);
    if (fs.length) { if (/^(INPUT|SELECT)$/.test(ae.tagName || '')) return; e.preventDefault(); napBaoCao(fs); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    const t = cd.getData ? cd.getData('text/plain') : '';
    if (t && t.trim()) { e.preventDefault(); $('bcText').value = t; docDoanChu(); }
  });
  $('bcGrid').addEventListener('change', e => {
    const t = e.target.closest('[data-bcma]'); if (!t) return;
    const k = cur(), d = bcData(k), cau = bcCau(k); if (!cau) return;
    const key = t.dataset.bcma + '|' + t.dataset.bcc, v = t.value.trim(), a = (bcDem(k, cau).auto[t.dataset.bcma] || {})[t.dataset.bcc] || 0;
    d.sua = d.sua || {};
    if (v === '' || (Number(v) || 0) === a) delete d.sua[key]; else d.sua[key] = Math.max(0, Math.round(Number(v.replace(',', '.')) || 0));
    touch(k); const y = window.scrollY; renderBaoCao(); window.scrollTo(0, y);
  });
  $('bcBody').addEventListener('change', e => {
    const t = e.target.closest('[data-bc]'); if (!t) return;
    const k = cur(), d = bcData(k), x = d.ds.find(v => v.id === t.closest('tr').dataset.id); if (!x) return;
    const f = t.dataset.bc;
    if (f === 'bo') x.bo = !t.checked;
    else if (f === 'ma') {
      x.ma = t.value;
      const ten = BCX.tenKey(x.nguoi || '');
      if (ten && t.value) { d.alias = d.alias || {}; d.alias[ten] = t.value; d.ds.forEach(v => { if (BCX.tenKey(v.nguoi || '') === ten) v.ma = t.value; }); }
    } else if (f === 'loai') x.loai = t.value;
    else if (f === 'ngay') { x.ngay = t.value; x.ngayRo = !!t.value; x.tuan = BCX.tuanSo(k, t.value); delete x.tuanTay; }
    else if (f === 'tuan') { x.tuan = t.value === '' ? '' : Number(t.value); x.tuanTay = true; }
    touch(k); const y = window.scrollY; renderBaoCao(); window.scrollTo(0, y);
  });
  $('bcBody').addEventListener('click', e => {
    if (!e.target.closest('[data-bcxoa]')) return;
    const k = cur(), d = bcData(k), id = e.target.closest('tr').dataset.id;
    d.ds = d.ds.filter(v => v.id !== id); touch(k); renderBaoCao();
  });
  $('bcTkBody').addEventListener('change', e => {
    const t = e.target.closest('[data-bctk]'); if (!t) return;
    const k = cur(), d = bcData(k); d.tuKhoa = d.tuKhoa || {};
    d.tuKhoa[t.dataset.bctk] = t.value.trim();
    // (xóa trống ở kỳ này -> ô trống đè lên từ khóa của kỳ trước khi gộp, tức là bỏ từ khóa đó)
    touch(k); msg($('bcMsg'), `Đã lưu từ khóa cho "${esc(bcTenLoai(t.dataset.bctk, bcCau(k)))}" — dùng cho ảnh / chữ đọc từ bây giờ.`, true);
  });
  $('bcXoa').addEventListener('click', () => {
    const k = cur(), d = (archive[k] || {}).baoCao; if (!d) return;
    if (!confirm(`Xóa toàn bộ ${d.ds.length} tin báo cáo và số sửa tay của kỳ ${kyLabel(k)}? (Tên Viber đã gán cho nhân viên vẫn giữ.)`)) return;
    d.ds = []; d.sua = {}; if (bcAnhUrl) URL.revokeObjectURL(bcAnhUrl); bcAnhUrl = ''; msg($('bcMsg'), ''); touch(k); renderBaoCao();
  });

  if (location.hash === '#nap-du-lieu') startOpen = true;
  if (!token) carryTs();
  renderAll();
  pull();
})();
