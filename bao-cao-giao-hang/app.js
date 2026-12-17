// Trang "Báo cáo giao hàng": kết nối kho riêng tư trên GitHub (token do người
// dùng tự dán, lưu trong trình duyệt), tải file dữ liệu lên, xem kết quả đã
// tính (hệ thống GitHub Actions tính, trang này chỉ đọc) và sửa chính sách
// (config/chinh_sach.json). Mọi phép tính lương nằm ở script Python trên hệ
// thống — trang này KHÔNG tự tính để tránh lệch số.
(function () {
  'use strict';
  const app = document.getElementById('app');
  if (!app) return;
  const OWNER = app.dataset.owner, REPO = app.dataset.repo, DIR = app.dataset.dir;
  const POLICY = app.dataset.policy, WORKFLOW = app.dataset.workflow;
  const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
  const TOKEN_KEY = 'kvh-gh-token';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  const fmt = n => { if (n === null || n === undefined || n === '') return ''; if (typeof n !== 'number') return esc(n); const r = Math.round(n * 1000) / 1000; return Number.isInteger(r) ? String(r) : String(r).replace('.', ','); };
  const pathOf = name => `${encodeURIComponent(DIR)}/${encodeURIComponent(name)}`;

  let token = '';
  try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
  let connected = false;
  let readOnly = false;      // token khong co quyen ghi (mat khau nguoi xem) -> chi xem
  let files = [];            // [{name, sha, size}] trong data/
  let latestName = null;     // file dùng làm tháng hiện tại (tải lên gần nhất)

  // ------------------------------------------------------------ GitHub API
  async function gh(path, opts = {}) {
    if (readOnly && opts.method && opts.method !== 'GET') {
      const err = new Error('Đang ở chế độ chỉ xem — không sửa được dữ liệu.'); err.status = 403; throw err;
    }
    const res = await fetch(API + path, {
      ...opts,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
    });
    if (!res.ok) {
      let msg = res.status + '';
      try { msg = (await res.json()).message || msg; } catch (e) {}
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return opts.raw ? res : res.json();
  }
  async function getRaw(path) {
    const res = await gh(`/contents/${path}?ref=main&t=${Date.now()}`, { raw: true, headers: { Accept: 'application/vnd.github.raw' } });
    return res;
  }
  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function setStatus(el, html, kind) {
    el.hidden = !html;
    el.className = 'up-status' + (kind ? ' ' + kind : '');
    el.innerHTML = html || '';
  }

  // Theo dõi lần tự động tính lại ứng với 1 commit, gọi onDone(success) khi xong.
  async function watchRun(sha, statusEl, prefix, onDone) {
    const started = Date.now();
    while (Date.now() - started < 6 * 60 * 1000) {
      await new Promise(r => setTimeout(r, 6000));
      let run = null;
      try {
        const r = await gh(`/actions/workflows/${WORKFLOW}/runs?head_sha=${sha}&per_page=1`);
        run = r.workflow_runs && r.workflow_runs[0];
      } catch (e) { break; }
      if (!run) continue;
      const link = `<a href="${run.html_url}" target="_blank" rel="noopener">xem chi tiết ↗</a>`;
      if (run.status !== 'completed') { setStatus(statusEl, `${prefix} ⏳ Hệ thống đang tính lại… (${link})`, 'good'); continue; }
      if (run.conclusion === 'success') {
        setStatus(statusEl, `${prefix} ✅ Đã tính lại xong — xem ở mục <a href="#ket-qua">Kết quả tính</a>. ${prefix.includes('tải lên') ? 'Nếu là file tháng đang chạy và có số liệu mới, mail hằng ngày đã được gửi luôn (ngày mới chưa chấm công thì mail chờ đến khi lưu chấm công). Duyệt giao ngoài giờ hôm qua ở mục <a href="#ngoai-gio">Ngoài giờ</a>' : 'Không gửi mail'}. (${link})`, 'good');
        kqLoadedFor = null;
        if (onDone) onDone(true);
      } else {
        setStatus(statusEl, `${prefix} ❌ Tính lại bị lỗi — ${link}`, 'bad');
        if (onDone) onDone(false);
      }
      return;
    }
    setStatus(statusEl, `${prefix} Xem tiến trình tính lại tại <a href="https://github.com/${OWNER}/${REPO}/actions" target="_blank" rel="noopener">tab Actions ↗</a>`, 'good');
  }

  // ------------------------------------------------------------ kết nối
  function renderConnection() {
    $('upConnect').hidden = connected;
    $('upViewer').hidden = connected;
    $('nxCard').hidden = !connected || readOnly;
    document.body.classList.toggle('chi-xem', connected && readOnly);
    $('upMain').hidden = !connected;
    document.querySelectorAll('[data-need-connect]').forEach(el => { el.hidden = connected; });
    $('kqCard').hidden = !connected;
    $('polForm').hidden = !connected;
    $('nvCard').hidden = !connected;
    $('ltCard').hidden = !connected;
    $('xnCard').hidden = !connected;
    $('ngCard').hidden = !connected;
    if ($('ctCard')) $('ctCard').hidden = !connected;
    if ($('ccCard')) $('ccCard').hidden = !connected;
  }
  // Token co GHI duoc khong? repo.permissions la quyen cua TAI KHOAN (chu kho luon push=true), khong phai
  // cua token -> thu tao 1 nhanh voi sha gia (0000…): token chi doc bi 403/404, token ghi duoc bi 422
  // (sha khong ton tai) -> khong tao/sua gi trong kho.
  async function thuGhi() {
    try {
      await gh('/git/refs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'refs/heads/kvh-thu-quyen-ghi', sha: '0'.repeat(40) }) });
      return true;
    } catch (e) { return !(e.status === 403 || e.status === 404); }
  }
  // onErr: noi hien loi rieng (o mat khau nguoi xem); khong co thi hien o o token.
  async function connect(t, onErr) {
    token = t; readOnly = false;
    if (!onErr) $('upConnectMsg').textContent = 'Đang kiểm tra…';
    try {
      const repo = await gh('');
      // token khong co quyen ghi (token chi doc cua nguoi xem) -> van ket noi, o che do chi xem
      readOnly = !(repo.permissions && repo.permissions.push) || !(await thuGhi());
      try { localStorage.setItem(TOKEN_KEY, t); } catch (e) {}
      $('upWho').textContent = repo.full_name + (readOnly ? ' (chỉ xem)' : '');
      $('upConnectMsg').textContent = '';
      connected = true;
      renderConnection();
      await refreshList();
      loadSectionData(location.hash.slice(1));
      return true;
    } catch (e) {
      token = ''; connected = false; readOnly = false;
      renderConnection();
      if (onErr) { onErr(e); return false; }
      $('upConnectMsg').textContent = e.status === 401 ? 'Token không đúng hoặc đã hết hạn.'
        : e.status === 404 ? `Token không truy cập được kho ${OWNER}/${REPO} — kiểm tra mục "Repository access".`
        : 'Không kết nối được: ' + e.message;
      return false;
    }
  }
  $('upConnectBtn').addEventListener('click', () => { const t = $('upToken').value.trim(); if (t) connect(t); });
  $('upToken').addEventListener('keydown', e => { if (e.key === 'Enter') $('upConnectBtn').click(); });
  $('upLogout').addEventListener('click', () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    token = ''; connected = false; readOnly = false; $('upToken').value = '';
    kqLoadedFor = null; polLoaded = false; nvLoaded = false;
    renderConnection();
  });

  // ------------------------------------------------------------ danh sách file
  async function refreshList() {
    const body = $('upList');
    body.innerHTML = '<tr><td colspan="3" class="note">Đang tải danh sách…</td></tr>';
    try {
      const items = await gh(`/contents/${encodeURIComponent(DIR)}?ref=main&t=${Date.now()}`);
      files = items.filter(i => i.type === 'file' && /\.xlsx$/i.test(i.name)).map(i => ({ name: i.name, sha: i.sha, size: i.size }));
      // file "tháng hiện tại" = file có commit thêm vào gần nhất (giống cách hệ thống chọn)
      latestName = files.length ? files[files.length - 1].name : null;
      if (files.length > 1) {
        const added = await Promise.all(files.map(async f => {
          try {
            const c = await gh(`/commits?path=${encodeURIComponent(DIR + '/' + f.name)}&per_page=100`);
            return { name: f.name, t: c.length ? Date.parse(c[c.length - 1].commit.committer.date) : 0 };
          } catch (e) { return { name: f.name, t: 0 }; }
        }));
        added.sort((a, b) => b.t - a.t);
        latestName = added[0].name;
      }
      body.innerHTML = files.length ? files.map(f => `<tr>
          <td>${esc(f.name)}${f.name === latestName ? ' <span class="pill good">đang dùng</span>' : ''}</td><td>${kb(f.size)}</td>
          <td><button type="button" class="linkbtn" data-dl="${esc(f.name)}">Tải về</button></td></tr>`).join('')
        : '<tr><td colspan="3" class="note">Chưa có file nào.</td></tr>';
      fillFilePicker();
      $('ltList').innerHTML = files.length ? files.map(f => `<tr>
          <td>${esc(f.name)}${f.name === latestName ? ' <span class="pill good">đang dùng</span>' : ''}</td><td>${kb(f.size)}</td>
          <td><button type="button" class="primary nv-btn" data-dl="${esc(f.name)}">Tải về</button></td></tr>`).join('')
        : '<tr><td colspan="3" class="note">Chưa có file nào.</td></tr>';
    } catch (e) {
      body.innerHTML = `<tr><td colspan="3" class="note">Không đọc được danh sách: ${esc(e.message)}</td></tr>`;
    }
  }
  async function downloadFile(name, btn) {
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Đang tải…'; }
    try { saveBlob(await (await getRaw(pathOf(name))).blob(), name); }
    catch (err) { alert('Tải về thất bại: ' + err.message); }
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
  $('upList').addEventListener('click', e => { const n = e.target.dataset && e.target.dataset.dl; if (n) downloadFile(n, e.target); });
  $('upRefresh').addEventListener('click', refreshList);
  $('ltRefresh').addEventListener('click', refreshList);
  $('ltList').addEventListener('click', e => { const n = e.target.dataset && e.target.dataset.dl; if (n) downloadFile(n, e.target); });
  $('ltLatest').addEventListener('click', e => { if (latestName) downloadFile(latestName, e.currentTarget); else alert('Chưa có file nào trên hệ thống.'); });

  // ------------------------------------------------------------ kiểm tra 4 sheet
  function checkWorkbook(wb) {
    const names = wb.SheetNames;
    const found = { check: null, cc: null, gc: null, mnv: null };
    for (const n of names) {
      const low = n.toLowerCase();
      if (!found.cc && (low.includes('chấm công') || low.includes('cham cong'))) { found.cc = n; continue; }
      if (!found.gc && (low.includes('ghi chú') || low.includes('ghi chu'))) { found.gc = n; continue; }
      if (!found.mnv && n.trim().toUpperCase() === 'MNV') { found.mnv = n; continue; }
      if (!found.check) {
        const head = (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, range: 0, blankrows: false })[0] || []).map(v => String(v || '').toLowerCase());
        if (head.some(h => h.includes('mã các đơn hàng')) && head.some(h => h.includes('thời gian trả check'))) found.check = n;
      }
    }
    let thang = null, nam = null;
    const m = (found.cc || '').match(/T\s*(\d{1,2})\s*[.\-/]\s*(\d{2,4})/i);
    if (m) { thang = +m[1]; nam = +m[2] + (m[2].length === 2 ? 2000 : 0); }
    else { const m2 = (found.check || '').match(/th[áa]ng\s*(\d{1,2})/i); if (m2) thang = +m2[1]; }
    const known = new Set(Object.values(found).filter(Boolean));
    const outputs = /^(Đơn giao|Chi tiết giao hàng theo ngày|TH Tỷ lệ|Theo ngày|Tổng hợp NV)/;
    const extra = names.filter(n => !known.has(n) && !outputs.test(n));
    return { found, thang, nam, extra };
  }

  // ------------------------------------------------------------ tải file lên
  // 2 kiểu file: (1) file "Danh sách check kiện hàng" xuất từ phần mềm (chỉ sheet check) — chấm công / GHI CHÚ / MNV lấy
  // trên web (mục Chấm công & ghi chú), file được lưu thành file của tháng theo ngày trả check; (2) file tháng đủ 4 sheet
  // như trước (tháng đã có chấm công trên web thì 3 sheet trong file không được dùng).
  let picked = null;
  const p2 = n => String(n).padStart(2, '0');
  const foldName = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  function tenFileThang(ky) {
    const [y, m] = ky.split('-').map(Number);
    const hop = files.filter(f => { const a = foldName(f.name).match(/thang\s*0?(\d{1,2})\D{0,3}(\d{4})/); return a && +a[1] === m && +a[2] === y; });
    if (hop.length) return (hop.find(f => f.name === latestName) || hop[hop.length - 1]).name;
    return `GIAO HÀNG THÁNG ${m}.${y}.xlsx`;
  }
  function guessKy(rows) {
    const H = (rows[0] || []).map(v => String(v || '').toLowerCase());
    const c = H.findIndex(h => h.includes('thời gian trả check'));
    const cnt = {};
    if (c < 0 || !window.KVH_CC) return null;
    for (let i = 1; i < rows.length; i++) {
      const sec = rows[i] && window.KVH_CC.toSec(rows[i][c]);
      if (sec !== null && sec !== undefined) { const k = new Date(sec * 1000).toISOString().slice(0, 7); cnt[k] = (cnt[k] || 0) + 1; }
    }
    return Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null;
  }
  function pick(file) {
    const status = $('upStatus');
    if (!/\.xlsx$/i.test(file.name)) { setStatus(status, 'Chỉ nhận file <b>.xlsx</b>.', 'bad'); return; }
    setStatus(status, '');
    $('upDropTitle').textContent = 'Đã chọn file';
    $('upDropSub').innerHTML = `<span class="dz-file">📄 ${esc(file.name)}</span>`;
    const reader = new FileReader();
    reader.onload = async ev => {
      const buf = ev.target.result;
      picked = { file, bytes: new Uint8Array(buf), target: file.name, buf };
      let items = [], ok = true;
      $('upSend').disabled = true;
      $('upCheck').innerHTML = '<ul><li>Đang kiểm tra file…</li></ul>'; $('upCheck').hidden = false;
      try {
        const wb = XLSX.read(buf, { type: 'array', bookSheets: false, sheetRows: 2 });
        const r = checkWorkbook(wb);
        const du3 = !!(r.found.cc && r.found.gc && r.found.mnv);
        const line = (v, label) => v ? `<li class="good">✓ ${label}: <b>${esc(v)}</b></li>` : `<li class="bad">✗ Thiếu sheet ${label}</li>`;
        if (!r.found.check) {
          ok = false;
          items.push('<li class="bad">✗ Không thấy sheet dữ liệu check đơn (cần cột <code>Mã các đơn hàng</code>, <code>Thời gian trả Check</code>, <code>Người giao hàng</code>)</li>');
        } else {
          items.push(line(r.found.check, 'Dữ liệu check đơn'));
          const full = XLSX.read(buf, { type: 'array', sheets: [r.found.check] });
          const rows = XLSX.utils.sheet_to_json(full.Sheets[r.found.check], { header: 1, raw: true, defval: null });
          const ky = r.thang && r.nam ? `${r.nam}-${p2(r.thang)}` : guessKy(rows);
          picked.ky = ky;
          const kyTxt = ky ? `tháng ${+ky.slice(5)}/${ky.slice(0, 4)}` : '';
          let kt = { coWeb: false };
          if (ky && window.KVH_CC) { try { kt = await window.KVH_CC.kiemTraChoTaiLen(rows, ky); } catch (e) { kt = { coWeb: false, loi: e.message }; } }
          if (ky) items.push(`<li class="good">✓ Kỳ tính: <b>${kyTxt}</b>${kt.last ? ` · có trả check đến ngày <b>${p2(kt.last)}/${ky.slice(5)}</b>` : ''}</li>`);
          const nutNhap = '<button type="button" class="linkbtn" data-nhap3>Lấy 3 sheet trong file vào web</button>';
          if (kt.coWeb) {
            items.push(`<li class="good">✓ Chấm công, ghi chú &amp; MNV ${kyTxt}: <b>lấy trên web</b> (${kt.soNv} NV${kt.capNhat ? ', lưu lần cuối ' + esc(kt.capNhat) : ''}) — <a href="#cham-cong">xem / sửa</a></li>`);
            if (du3) items.push(`<li>• File có sẵn sheet Chấm công / GHI CHÚ / MNV — <b>không dùng</b> (tháng này lấy trên web). Muốn dùng số trong file: ${nutNhap}</li>`);
            if (kt.thieuMoi.length) items.push(`<li class="bad">⏳ Chưa chấm công: <b>${kt.thieuMoi.map(esc).join(', ')}</b> — <b>mail hằng ngày sẽ chờ</b>. Vẫn tải lên được; mail tự gửi khi bạn <a href="#cham-cong">chấm công</a> đủ những ngày này và bấm Lưu.</li>`);
            if (kt.thieuCu.length) items.push(`<li>• Có trả check nhưng chưa chấm công (ngày đã gửi mail, không được đánh giá): ${kt.thieuCu.map(esc).join(', ')}</li>`);
            if (kt.ngoai) items.push(`<li>• ${kt.ngoai} người giao hàng trong file không có trong MNV (không tính điểm) — xem ở thẻ <a href="#cham-cong">Nhân viên (MNV)</a>.</li>`);
            if (!du3) picked.target = tenFileThang(ky);
          } else if (du3) {
            items.push(line(r.found.cc, 'Chấm công'), line(r.found.gc, 'GHI CHÚ'), line(r.found.mnv, 'MNV'));
            items.push(`<li>• ${kyTxt ? kyTxt[0].toUpperCase() + kyTxt.slice(1) : 'Tháng này'} chưa có chấm công trên web — dùng 3 sheet trong file như trước. Muốn từ nay chỉ tick trên web: ${nutNhap}</li>`);
          } else {
            ok = false;
            items.push(`<li class="bad">✗ ${kyTxt ? 'Chưa có chấm công ' + kyTxt + ' trên web' : 'Không đọc được tháng'} và file không có đủ sheet Chấm công / GHI CHÚ / MNV — sang mục <a href="#cham-cong">Chấm công &amp; ghi chú</a> tạo ${kyTxt || 'tháng'} rồi tải lại.</li>`);
          }
        }
        if (r.extra.length && du3) items.push(`<li>• Sheet khác (${r.extra.map(esc).join(', ')}) được giữ nguyên, không dùng để tính.</li>`);
      } catch (err) {
        ok = false; items.push(`<li class="bad">✗ Không đọc được file: ${esc(err.message)}</li>`);
      }
      const exists = files.find(f => f.name === picked.target);
      if (ok) items.push(picked.target !== file.name
        ? `<li>${exists ? '↻' : '＋'} Lưu thành <b>${esc(picked.target)}</b> — ${exists ? '<b>ghi đè</b> file của tháng đang có (bản cũ vẫn lưu trong lịch sử)' : 'file mới của tháng'}.</li>`
        : exists
          ? `<li>↻ Sẽ <b>ghi đè</b> file cùng tên đang có (cập nhật trong tháng). Bản cũ vẫn lưu trong lịch sử.</li>`
          : `<li>＋ Là <b>file mới</b> — hệ thống sẽ dùng file này làm tháng hiện tại.</li>`);
      $('upCheck').innerHTML = `<ul>${items.join('')}</ul>`;
      $('upCheck').hidden = false;
      $('upSend').disabled = !ok;
      $('upSend').textContent = exists ? 'Cập nhật file lên hệ thống' : 'Tải file mới lên hệ thống';
    };
    reader.readAsArrayBuffer(file);
  }
  $('upCheck').addEventListener('click', async e => {
    if (!e.target.hasAttribute('data-nhap3') || !picked || !window.KVH_CC) return;
    const wb = XLSX.read(picked.buf, { type: 'array' });
    await window.KVH_CC.nhapTuWorkbook(wb, window.KVH_CC.kyTuWorkbook(wb) || picked.ky);
  });
  const dz = $('upDrop'), fileInput = $('upFile');
  dz.addEventListener('click', () => fileInput.click());
  dz.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) pick(fileInput.files[0]); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) pick(f); });

  $('upSend').addEventListener('click', async () => {
    if (!picked) return;
    const btn = $('upSend'), status = $('upStatus');
    btn.disabled = true;
    const name = picked.target || picked.file.name;
    setStatus(status, '⏳ Đang tải file lên…');
    try {
      await refreshList();
      const exists = files.find(f => f.name === name);
      const body = { message: `Cap nhat du lieu: ${name} (tai len tu web)`, content: toBase64(picked.bytes), branch: 'main' };
      if (exists) body.sha = exists.sha;
      const res = await gh(`/contents/${pathOf(name)}`, { method: 'PUT', body: JSON.stringify(body) });
      picked = null;
      setStatus(status, '✅ Đã tải lên.', 'good');
      await refreshList();
      kqLoadedFor = null;
      document.dispatchEvent(new CustomEvent('kvh:data-changed', { detail: name }));
      watchRun(res.commit.sha, status, '✅ Đã tải lên.', async okRun => {
        refreshList(); kqLoadedFor = null;
        if (!okRun || !window.KVH_CC) return;
        const g = await window.KVH_CC.trangThaiMail();
        if (g.cho_cham_cong) setStatus(status, `✅ Đã tải lên và tính lại xong. ⏳ <b>Mail hằng ngày đang chờ chấm công</b>: ${(g.cho_cham_cong.thieu || []).map(esc).join(', ')} — sang mục <a href="#cham-cong">Chấm công &amp; ghi chú</a> chấm xong rồi bấm <b>Lưu</b>, mail tự gửi.`, 'bad');
      });
    } catch (e) {
      setStatus(status, '❌ Tải lên thất bại: ' + esc(e.message), 'bad');
      btn.disabled = false;
    }
  });

  // ------------------------------------------------------------ kết quả tính
  let kqLoadedFor = null, kqBlob = null, kqName = null, kqDaily = [];
  function fillFilePicker() {
    const sel = $('kqFile');
    const cur = sel.value;
    sel.innerHTML = files.map(f => `<option value="${esc(f.name)}">${esc(f.name)}${f.name === latestName ? ' (đang dùng)' : ''}</option>`).join('');
    sel.value = files.some(f => f.name === cur) ? cur : (latestName || '');
  }
  $('kqFile').addEventListener('change', () => loadResults($('kqFile').value));

  function sheetRows(wb, name) { return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }); }
  async function loadResults(name) {
    if (!name) return;
    kqLoadedFor = name;
    $('kqInfo').textContent = 'Đang tải kết quả…';
    $('kqBody').innerHTML = ''; $('kqHead').innerHTML = ''; $('kqFoot').innerHTML = ''; $('kqTiles').innerHTML = ''; $('kqDetail').hidden = true;
    try {
      kqBlob = await (await getRaw(pathOf(name))).blob();
      kqName = name;
      const wb = XLSX.read(await kqBlob.arrayBuffer(), { type: 'array', cellDates: false });
      const thName = wb.SheetNames.find(n => n.startsWith('TH Tỷ lệ'));
      if (!thName) { $('kqInfo').textContent = 'File này chưa có kết quả tính (hệ thống có thể đang tính lại — thử lại sau 1–2 phút).'; return; }
      const rows = sheetRows(wb, thName);
      const hi = rows.findIndex(r => r && r[0] === 'Mã NV');
      const head = rows[hi];
      const body = rows.slice(hi + 1).filter(r => r && (r[1] || r[0] === 'TỔNG CỘNG'));
      const total = body.find(r => r[0] === 'TỔNG CỘNG');
      const emps = body.filter(r => r[0] !== 'TỔNG CỘNG');
      const col = label => head.indexOf(label);
      const show = ['Mã NV', 'Họ và tên', 'Số ngày công', 'Số đơn giao', 'Điểm hiệu lực', 'Hệ số lương BQ', 'Ngày đạt 100%', 'Ngày đạt 95%', 'Ngày đạt 85%', 'Phép (100% lương)', 'Ngày Lễ', 'Nghỉ khác (Ro)'].filter(l => col(l) >= 0);
      const short = { 'Số ngày công': 'Ngày công', 'Số đơn giao': 'Đơn giao', 'Điểm hiệu lực': 'Hiệu lực', 'Hệ số lương BQ': 'Hệ số BQ', 'Ngày đạt 100%': '100%', 'Ngày đạt 95%': '95%', 'Ngày đạt 85%': '85%', 'Phép (100% lương)': 'Phép', 'Nghỉ khác (Ro)': 'Ro', 'Ngày Lễ': 'Lễ' };
      $('kqHead').innerHTML = show.map(l => `<th>${esc(short[l] || l)}</th>`).join('');
      const hsCol = col('Hệ số lương BQ');
      $('kqBody').innerHTML = emps.map(r => `<tr class="clickable" data-nv="${esc(r[1])}">${show.map(l => {
        const v = r[col(l)];
        if (l === 'Hệ số lương BQ') { const p = v >= 0.98 ? 'good' : v >= 0.92 ? 'warn' : 'bad'; return `<td><span class="pill ${p}">${Number(v).toFixed(3).replace('.', ',')}</span></td>`; }
        return `<td>${fmt(v)}</td>`;
      }).join('')}</tr>`).join('');
      if (total) $('kqFoot').innerHTML = show.map((l, i) => `<td>${i === 0 ? 'Tổng cộng' : (l === 'Họ và tên' ? '' : fmt(total[col(l)]))}</td>`).join('');
      const avg = emps.length ? emps.reduce((s, r) => s + (Number(r[hsCol]) || 0), 0) / emps.length : 0;
      const sum = l => emps.reduce((s, r) => s + (Number(r[col(l)]) || 0), 0);
      $('kqTiles').innerHTML = [['Nhân viên', emps.length], ['Tổng ngày công', fmt(sum('Số ngày công'))], ['Tổng đơn giao', fmt(sum('Số đơn giao'))], ['Hệ số lương BQ', avg.toFixed(3).replace('.', ',')]]
        .map(([a, b]) => `<div class="tile"><div class="tile-label">${a}</div><div class="tile-value">${b}</div></div>`).join('');
      const title = (rows[0] && rows[0][0]) || thName;
      $('kqInfo').textContent = title;
      // chi tiết theo ngày
      const dName = wb.SheetNames.find(n => n === 'Chi tiết giao hàng theo ngày');
      kqDaily = dName ? sheetRows(wb, dName) : [];
    } catch (e) {
      $('kqInfo').textContent = 'Không tải được kết quả: ' + e.message;
    }
  }
  $('kqBody').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-nv]');
    if (!tr || !kqDaily.length) return;
    $('kqBody').querySelectorAll('tr').forEach(r => r.classList.toggle('sel', r === tr));
    const nv = tr.dataset.nv;
    const head = kqDaily[0];
    const idx = l => head.indexOf(l);
    const rows = kqDaily.slice(1).filter(r => r && r[0] === nv);
    const cols = ['Ngày', 'Định mức ngày', 'Số đơn giao', 'Điểm hiệu lực', 'Trạng thái', 'Hệ số lương', 'Ghi chú'];
    // ngay luu dang so serial Excel -> doi theo UTC de khong lech mui gio
    const d = v => { if (typeof v !== 'number') return fmt(v); const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return `${String(t.getUTCDate()).padStart(2, '0')}/${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
    $('kqDetail').innerHTML = `<p class="kq-detail-title">Chi tiết theo ngày — ${esc(nv)}</p>
      <div class="table-scroll"><table class="ledger"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${cols.map(c => { const v = r[idx(c)]; return `<td style="${c === 'Ghi chú' || c === 'Trạng thái' ? 'text-align:left;white-space:normal;min-width:180px' : ''}">${c === 'Ngày' ? d(v) : fmt(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
    $('kqDetail').hidden = false;
    $('kqDetail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('kqDownload').addEventListener('click', () => { if (kqBlob) saveBlob(kqBlob, kqName.replace(/\.xlsx$/i, '') + ' (đã tính).xlsx'); });

  // ------------------------------------------------------------ chính sách
  let polLoaded = false, polSha = null, polData = null;
  const form = $('polForm');
  const tableSpec = {
    polK: { key: 'heSoK', cols: [['tu', 'number'], ['den', 'number'], ['heSoK', 'number'], ['diem', 'number']] },
    polL: { key: 'heSoLuong', cols: [['tu', 'number'], ['den', 'number'], ['heSo', 'number'], ['trangThai', 'text']] },
  };
  function addRow(tableId, row = {}) {
    const spec = tableSpec[tableId];
    const tr = document.createElement('tr');
    tr.innerHTML = spec.cols.map(([k, t]) => `<td><input type="${t}" ${t === 'number' ? 'step="any"' : ''} data-k="${k}" value="${esc(row[k] ?? '')}" required></td>`).join('')
      + '<td><button type="button" class="linkbtn" data-del>Xoá</button></td>';
    $(tableId).querySelector('tbody').appendChild(tr);
  }
  form.addEventListener('click', e => {
    if (e.target.dataset.add) addRow(e.target.dataset.add);
    if (e.target.hasAttribute('data-del')) e.target.closest('tr').remove();
  });
  function fillPolicy(p) {
    ['dinhMucNgayThuong', 'dinhMucThu7', 'dinhMucNuaNgay', 'dinhMucNghiPhep', 'gioTraCheckTrongGio', 'gioTraCheckNgoaiGio', 'gioNhanCheckNgoaiGio', 'gioChiaSangChieu']
      .forEach(k => { form.elements[k].value = p[k] ?? ''; });
    form.elements.trangThaiDonDuocTinh.value = (p.trangThaiDonDuocTinh || []).join('\n');
    form.elements.loaiKhoiTongHop.value = (p.loaiKhoiTongHop || []).join('\n');
    Object.keys(tableSpec).forEach(id => {
      $(id).querySelector('tbody').innerHTML = '';
      (p[tableSpec[id].key] || []).forEach(r => addRow(id, r));
    });
  }
  async function loadPolicy() {
    setStatus($('polStatus'), 'Đang tải chính sách…');
    try {
      const meta = await gh(`/contents/${POLICY}?ref=main&t=${Date.now()}`);
      polSha = meta.sha;
      const bytes = Uint8Array.from(atob(meta.content.replace(/\n/g, '')), c => c.charCodeAt(0));
      polData = JSON.parse(new TextDecoder().decode(bytes));
      fillPolicy(polData);
      polLoaded = true;
      setStatus($('polStatus'), '');
    } catch (e) {
      setStatus($('polStatus'), 'Không tải được chính sách: ' + esc(e.message), 'bad');
    }
  }
  $('polReload').addEventListener('click', loadPolicy);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const num = k => Number(form.elements[k].value);
    const lines = k => form.elements[k].value.split('\n').map(s => s.trim()).filter(Boolean);
    const readTable = id => [...$(id).querySelectorAll('tbody tr')].map(tr => {
      const o = {};
      tr.querySelectorAll('input').forEach(inp => { o[inp.dataset.k] = inp.type === 'number' ? Number(inp.value) : inp.value.trim(); });
      return o;
    }).sort((a, b) => a.tu - b.tu);
    const next = Object.assign({}, polData, {
      heSoK: readTable('polK'), heSoLuong: readTable('polL'),
      dinhMucNgayThuong: num('dinhMucNgayThuong'), dinhMucThu7: num('dinhMucThu7'),
      dinhMucNuaNgay: num('dinhMucNuaNgay'), dinhMucNghiPhep: num('dinhMucNghiPhep'),
      gioTraCheckTrongGio: form.elements.gioTraCheckTrongGio.value, gioTraCheckNgoaiGio: form.elements.gioTraCheckNgoaiGio.value,
      gioNhanCheckNgoaiGio: form.elements.gioNhanCheckNgoaiGio.value, gioChiaSangChieu: form.elements.gioChiaSangChieu.value,
      trangThaiDonDuocTinh: lines('trangThaiDonDuocTinh'), loaiKhoiTongHop: lines('loaiKhoiTongHop'),
    });
    if (!next.heSoK.length || !next.heSoLuong.length) { setStatus($('polStatus'), 'Bảng hệ số K và hệ số lương phải có ít nhất 1 dòng.', 'bad'); return; }
    if (!next.trangThaiDonDuocTinh.length) { setStatus($('polStatus'), 'Cần ít nhất 1 trạng thái đơn được tính.', 'bad'); return; }
    if (!confirm('Lưu chính sách mới? Hệ thống sẽ tính lại file dữ liệu mới nhất theo chính sách này.')) return;
    const btn = $('polSave'); btn.disabled = true;
    setStatus($('polStatus'), '⏳ Đang lưu…');
    try {
      const text = JSON.stringify(next, null, 2) + '\n';
      const res = await gh(`/contents/${POLICY}`, { method: 'PUT', body: JSON.stringify({
        message: 'Cap nhat chinh sach (tu web)', content: toBase64(new TextEncoder().encode(text)), sha: polSha, branch: 'main' }) });
      polSha = res.content.sha; polData = next;
      setStatus($('polStatus'), '✅ Đã lưu chính sách.', 'good');
      kqLoadedFor = null;
      watchRun(res.commit.sha, $('polStatus'), '✅ Đã lưu chính sách.', () => { kqLoadedFor = null; });
    } catch (err) {
      setStatus($('polStatus'), err.status === 409 ? '❌ Chính sách vừa bị sửa ở nơi khác — bấm "Bỏ thay đổi" để tải bản mới rồi sửa lại.' : '❌ Lưu thất bại: ' + esc(err.message), 'bad');
      if (err.status === 409) polLoaded = false;
    }
    btn.disabled = false;
  });

  // ------------------------------------------------------------ nhân viên & mail (auto_mail/config.json)
  const CFG_PATH = 'auto_mail/config.json';
  let nvLoaded = false, nvSha = null, nvCfg = null, nvList = [], ccList = [], nvDirty = false;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function nvMsg(el, html, kind) { setStatus(el, html, kind); }
  function markDirty(v) {
    nvDirty = v;
    $('nvSave').disabled = !v;
    $('nvDirty').textContent = v ? 'Có thay đổi chưa lưu' : '';
  }
  function renderNv() {
    $('nvList').innerHTML = nvList.length ? nvList.map((n, i) => `<tr><td>${esc(n.maNV || '')}</td><td>${esc(n.hoTen)}</td><td>${esc(n.email)}</td>
      <td><button type="button" class="nv-del" data-nvdel="${i}">Xóa</button></td></tr>`).join('')
      : '<tr><td colspan="4" class="note" style="text-align:center;padding:18px">Chưa có nhân viên nào</td></tr>';
    $('ccList').innerHTML = ccList.length ? ccList.map((m, i) => `<tr><td>${esc(m)}</td><td><button type="button" class="nv-del" data-ccdel="${i}">Xóa</button></td></tr>`).join('')
      : '<tr><td colspan="2" class="note" style="text-align:center;padding:18px">Không CC ai</td></tr>';
  }
  async function loadNhanVien() {
    nvMsg($('nvSaveMsg'), 'Đang tải danh sách…');
    try {
      const meta = await gh(`/contents/${CFG_PATH}?ref=main&t=${Date.now()}`);
      nvSha = meta.sha;
      nvCfg = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(meta.content.replace(/\n/g, '')), c => c.charCodeAt(0))));
      nvList = nvCfg.nhan_vien ? nvCfg.nhan_vien.map(n => ({ ...n }))
        : Object.entries(nvCfg.employee_emails || {}).map(([hoTen, email]) => ({ maNV: '', hoTen, email }));
      ccList = [...(nvCfg.cc_list || [])];
      nvLoaded = true; markDirty(false); renderNv();
      nvMsg($('nvSaveMsg'), '');
    } catch (e) {
      nvMsg($('nvSaveMsg'), 'Không tải được danh sách: ' + esc(e.message), 'bad');
    }
  }
  $('nvAdd').addEventListener('click', () => {
    const maNV = $('nvMa').value.trim(), hoTen = $('nvTen').value.trim().replace(/\s+/g, ' '), email = $('nvMail').value.trim();
    if (!maNV || !hoTen || !email) { nvMsg($('nvMsg'), 'Nhập đủ Mã NV, Họ và tên, Email.', 'bad'); return; }
    if (!EMAIL_RE.test(email)) { nvMsg($('nvMsg'), 'Email chưa đúng dạng.', 'bad'); return; }
    if (nvList.some(n => (n.maNV || '') === maNV)) { nvMsg($('nvMsg'), `Mã NV ${esc(maNV)} đã có trong danh sách.`, 'bad'); return; }
    if (nvList.some(n => n.hoTen.toLowerCase() === hoTen.toLowerCase())) { nvMsg($('nvMsg'), `Tên "${esc(hoTen)}" đã có trong danh sách.`, 'bad'); return; }
    nvList.push({ maNV, hoTen, email });
    ['nvMa', 'nvTen', 'nvMail'].forEach(id => { $(id).value = ''; });
    nvMsg($('nvMsg'), `Đã thêm ${esc(hoTen)} — bấm <b>Lưu danh sách</b> để áp dụng.`, 'good');
    markDirty(true); renderNv();
  });
  $('ccAdd').addEventListener('click', () => {
    const m = $('ccMail').value.trim();
    if (!EMAIL_RE.test(m)) { nvMsg($('nvMsg'), 'Email CC chưa đúng dạng.', 'bad'); return; }
    if (ccList.some(x => x.toLowerCase() === m.toLowerCase())) { nvMsg($('nvMsg'), 'Email này đã có trong danh sách CC.', 'bad'); return; }
    ccList.push(m); $('ccMail').value = '';
    nvMsg($('nvMsg'), '');
    markDirty(true); renderNv();
  });
  document.getElementById('nvCard').addEventListener('click', e => {
    const d = e.target.dataset || {};
    if (d.nvdel !== undefined) {
      const n = nvList[+d.nvdel];
      if (!confirm(`Xoá ${n.hoTen} (${n.maNV || 'không mã'}) khỏi danh sách nhận mail?`)) return;
      nvList.splice(+d.nvdel, 1); markDirty(true); renderNv();
      nvMsg($('nvMsg'), `Đã xoá ${esc(n.hoTen)} — bấm <b>Lưu danh sách</b> để áp dụng.`, 'good');
    } else if (d.ccdel !== undefined) {
      ccList.splice(+d.ccdel, 1); markDirty(true); renderNv();
    }
  });
  $('nvReload').addEventListener('click', () => { nvMsg($('nvMsg'), ''); loadNhanVien(); });
  $('nvSave').addEventListener('click', async () => {
    const btn = $('nvSave'); btn.disabled = true;
    nvMsg($('nvSaveMsg'), '⏳ Đang lưu…');
    try {
      const next = Object.assign({}, nvCfg, { cc_list: ccList, nhan_vien: nvList });
      delete next.employee_emails;
      const text = JSON.stringify(next, null, 2) + '\n';
      const res = await gh(`/contents/${CFG_PATH}`, { method: 'PUT', body: JSON.stringify({
        message: 'Cap nhat danh sach nhan vien nhan mail (tu web)', content: toBase64(new TextEncoder().encode(text)), sha: nvSha, branch: 'main' }) });
      nvSha = res.content.sha; nvCfg = next; markDirty(false);
      nvMsg($('nvSaveMsg'), `✅ Đã lưu: ${nvList.length} nhân viên, ${ccList.length} CC. Áp dụng từ lần gửi mail kế tiếp.`, 'good');
      nvMsg($('nvMsg'), '');
    } catch (err) {
      nvMsg($('nvSaveMsg'), err.status === 409 ? '❌ Danh sách vừa bị sửa ở nơi khác — bấm "Bỏ thay đổi" để tải bản mới rồi làm lại.' : '❌ Lưu thất bại: ' + esc(err.message), 'bad');
      btn.disabled = false;
    }
  });
  window.addEventListener('beforeunload', e => { if (nvDirty) { e.preventDefault(); e.returnValue = ''; } });

  // ------------------------------------------------------------ Xác nhận số liệu (nút trong mail hằng ngày)
  // Nguồn: data/xac_nhan.json (mail đã gửi + phản hồi đã gom mỗi sáng) + đọc trực tiếp CSV câu trả lời Google Form
  // để thấy ngay người vừa bấm. Cùng quy tắc với auto_mail/xac_nhan.py.
  let xnLoaded = false;
  const vnD = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toUpperCase();
  function parseCsv(t) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  async function loadXacNhan() {
    xnLoaded = true;
    nvMsg($('xnMsg'), 'Đang tải…');
    try {
      const [store, cfg] = await Promise.all([
        getRaw('data/xac_nhan.json').then(r => r.json()).catch(e => { if (e.status === 404) return {}; throw e; }),
        getRaw(CFG_PATH).then(r => r.json()),
      ]);
      const gui = store.gui || {}, ph = (store.phan_hoi || []).slice(), seen = new Set(ph.map(p => p.msgId));
      const csvUrl = (cfg.xac_nhan_form || {}).csv;
      let csvNote = '';
      if (csvUrl) {
        try {
          const rows = parseCsv(await (await fetch(csvUrl + '&t=' + Date.now())).text());
          const H = (rows[0] || []).map(plain), col = k => H.findIndex(h => h.includes(k));
          const cMa = col('MA NV'), cNgay = col('SO LIEU DEN NGAY'), cKq = col('KET QUA'), cNd = col('NOI DUNG');
          const p2 = n => String(n).padStart(2, '0');
          rows.slice(1).forEach(r => {
            const ma = String(r[cMa] || '').replace(/\D/g, ''); if (!ma || ma === '000000') return;
            const key = `form|${(r[0] || '').trim()}|${ma}`; if (seen.has(key)) return;
            const m = String(r[cNgay] || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/), mt = String(r[0] || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/);
            const luc = mt ? `${mt[3]}-${p2(mt[2])}-${p2(mt[1])}T${p2(mt[4])}:${mt[5]}` : (r[0] || '');
            const ngay = m ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : luc.slice(0, 10);
            ph.push({ ma, ngay, loai: plain(r[cKq]).trim().startsWith('SAI') ? 'SAI' : 'DUNG', luc, noiDung: (r[cNd] || '').trim(), msgId: key });
            seen.add(key);
          });
        } catch (e) { csvNote = 'Chưa đọc được câu trả lời mới nhất từ Google Form — đang hiện dữ liệu gom lúc sáng.'; }
      }
      const nv = (cfg.nhan_vien || []).map(n => ({ ma: String(n.maNV || '').trim(), ten: n.hoTen }));
      const tenOf = ma => (nv.find(n => n.ma === ma) || {}).ten || '';
      const moiNhat = Object.values(gui).flat().sort().pop() || '';
      let nOk = 0, nSai = 0, nCho = 0;
      $('xnList').innerHTML = nv.map(n => {
        const ps = ph.filter(p => p.ma === n.ma).sort((a, b) => (a.ngay + a.luc).localeCompare(b.ngay + b.luc));
        const last = ps[ps.length - 1];
        const sent = gui[n.ma] || [];
        const cho = sent.filter(x => x > (last ? last.ngay : ''));
        let tt;
        if (last && last.loai === 'SAI' && !cho.length) { nSai++; tt = `<span class="xn-b sai">❌ Báo sai — số liệu đến ${vnD(last.ngay)}</span>${last.noiDung ? `<div class="note" style="white-space:pre-wrap">${esc(last.noiDung)}</div>` : ''}`; }
        else if (cho.length) { nCho++; tt = `<span class="xn-b ${cho.length >= 3 ? 'tre' : 'cho'}">⏳ Chưa xác nhận ${cho.length} mail (từ số liệu ${vnD(cho[0])})</span>${last ? ` <span class="note">· lần trước: ${last.loai === 'SAI' ? '❌ báo sai' : '✅ đúng'} đến ${vnD(last.ngay)}</span>` : ''}`; }
        else if (last) { nOk++; tt = `<span class="xn-b ok">✅ Đã xác nhận đúng đến ${vnD(last.ngay)}</span>`; }
        else tt = '<span class="note">Chưa có mail xác nhận nào</span>';
        return `<tr><td>${esc(n.ma)}</td><td>${esc(n.ten)}</td><td>${tt}</td><td>${last ? esc(String(last.luc).replace('T', ' ').slice(0, 16)) : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="note" style="text-align:center;padding:18px">Chưa có nhân viên</td></tr>';
      $('xnStats').innerHTML = `<span class="xn-b ok">✅ ${nOk} đã xác nhận</span> <span class="xn-b sai">❌ ${nSai} báo sai</span> <span class="xn-b cho">⏳ ${nCho} chưa xác nhận</span>`
        + (moiNhat ? ` <span class="note">· mail gần nhất: số liệu đến ${vnD(moiNhat)}</span>` : '');
      const byTime = ph.slice().sort((a, b) => String(b.luc).localeCompare(String(a.luc)));
      const sai = byTime.filter(p => p.loai === 'SAI');
      const when = p => esc(String(p.luc).replace('T', ' ').slice(0, 16));
      $('xnSai').innerHTML = sai.length ? sai.map(p => `<tr><td>${when(p)}</td><td>${esc(p.ma)} · ${esc(tenOf(p.ma))}</td><td>${vnD(p.ngay)}</td><td style="white-space:pre-wrap">${esc(p.noiDung) || '<span class="note">(không ghi nội dung)</span>'}</td></tr>`).join('')
        : '<tr><td colspan="4" class="note" style="text-align:center;padding:18px">Chưa ai báo sai</td></tr>';
      $('xnLog').innerHTML = byTime.length ? byTime.slice(0, 30).map(p => `<tr><td>${when(p)}</td><td>${esc(p.ma)} · ${esc(tenOf(p.ma))}</td><td>${vnD(p.ngay)}</td><td>${p.loai === 'SAI' ? '<span class="xn-b sai">❌ Sai</span>' : '<span class="xn-b ok">✅ Đúng</span>'}</td></tr>`).join('')
        : '<tr><td colspan="4" class="note" style="text-align:center;padding:18px">Chưa có phản hồi nào</td></tr>';
      nvMsg($('xnMsg'), csvNote, csvNote ? 'bad' : '');
    } catch (e) {
      xnLoaded = false;
      nvMsg($('xnMsg'), 'Không tải được: ' + esc(e.message), 'bad');
    }
  }
  $('xnRefresh').addEventListener('click', loadXacNhan);

  // ------------------------------------------------------------ nạp dữ liệu theo mục đang xem
  function loadSectionData(id) {
    if (!connected) return;
    if (id === 'ket-qua' && kqLoadedFor !== ($('kqFile').value || latestName)) loadResults($('kqFile').value || latestName);
    if (id === 'quy-tac' && !polLoaded) loadPolicy();
    if (id === 'nhan-vien' && !nvLoaded) loadNhanVien();
    if (id === 'luu-tru' && !files.length) refreshList();
    if (id === 'xac-nhan' && !xnLoaded) loadXacNhan();
    if (id === 'ngoai-gio') document.dispatchEvent(new CustomEvent('kvh:ngoai-gio'));
    if (id === 'chi-tiet-ngay') document.dispatchEvent(new CustomEvent('kvh:chi-tiet-ngay'));
    if (id === 'cham-cong') document.dispatchEvent(new CustomEvent('kvh:cham-cong'));
  }
  document.addEventListener('kvh:section', e => loadSectionData(e.detail));

  // Cầu nối cho các mục viết ở file riêng (ngoai-gio.js): dùng chung kết nối và danh sách file.
  window.KVH_BCGH = {
    gh, getRaw, toBase64, saveBlob, setStatus, esc, pathOf, connect, watchRun, OWNER, REPO,
    get connected() { return connected; }, get readOnly() { return readOnly; }, get files() { return files; }, get latestName() { return latestName; },
  };

  renderConnection();
  if (token) connect(token);
})();
