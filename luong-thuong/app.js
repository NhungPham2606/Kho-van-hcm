// Trang "Lương Thưởng": gom file lương thưởng của từng tháng (thưởng, KPIs, bốc hàng, ngoài giờ…) vào
// kho riêng tư BAO-CAO-GIAO-HANG (luong-thuong/file/<YYYY-MM>/), rồi gửi mail kèm file cho sếp & HCNS.
// Gửi mail: trang đặt 1 file yêu cầu vào luong-thuong/gui/<id>.json → workflow gui-mail-luong-thuong.yml
// gửi qua Gmail của hệ thống và ghi kết quả vào luong-thuong/da-gui/<id>.json (trang tự theo dõi).
(function () {
  'use strict';
  const root = document.getElementById('lt');
  if (!root) return;
  const OWNER = root.dataset.owner, REPO = root.dataset.repo, DIR = root.dataset.dir;
  const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
  const WF = 'gui-mail-luong-thuong.yml';
  const LS = 'kvh-luongthuong-v1', TOKEN_KEY = 'kvh-gh-token';
  const TOI_DA = 18 * 1024 * 1024;           // Gmail 25MB / mail, file base64 to thêm ~37%
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const kb = n => !n ? '0 KB' : n >= 1048576 ? (n / 1048576).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' MB'
    : Math.max(1, Math.round(n / 1024)).toLocaleString('vi-VN') + ' KB';
  const pad = n => String(n).padStart(2, '0');
  const kyTen = k => { const [y, m] = String(k).split('-'); return `${+m}/${y}`; };
  const gio = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const msg = (el, html, kind) => { el.innerHTML = html ? `<div class="${kind === 'ok' ? 'tk-okmsg' : kind === 'info' ? 'tk-info' : 'tk-err'}">${html}</div>` : ''; };

  const LOAI_MD = ['Tổng hợp KPIs', 'Phụ Cấp Bốc Hàng', 'Phụ Cấp CT&GH', 'Phụ Cấp GH Ngoài giờ', 'Thưởng kho', 'Thưởng sàn', 'Thưởng giao hàng', 'Thưởng khác', 'Chấm công', 'Bếp ăn', 'Bảng lương', 'Khác'];
  const CD_MD = {
    to: [], cc: [], replyTo: [],
    tenNguoiGui: 'Phạm Thị Nhung – Kho vận CN.HCM',
    chuKy: 'Trân trọng,\nPhạm Thị Nhung\nKho vận CN.HCM',
    mauTieuDe: 'Hồ sơ lương thưởng tháng {thang} – Kho vận CN.HCM',
    mauNoiDung: 'Kính gửi Anh/Chị,\n\nEm gửi hồ sơ lương thưởng tháng {thang} của Kho vận CN.HCM, gồm các file đính kèm như bảng dưới đây.\nAnh/Chị xem giúp em, có điều chỉnh gì em sẽ cập nhật và gửi lại ạ.',
    loai: LOAI_MD.slice(), canCo: ['Tổng hợp KPIs', 'Phụ Cấp GH Ngoài giờ'], daDung: [], loaiV: 2,
  };
  // Đoán loại hồ sơ theo tên file (không dấu, chữ thường). Thứ tự quan trọng: "BẢNG CHẤM GIAO HÀNG NGOÀI GIỜ" và
  // file tháng "GIAO HÀNG THÁNG mm.yyyy" (có sheet Ngoài giờ) là PC GH Ngoài giờ; "…CÔNG TÁC_GIAO HÀNG…" là PC CT&GH.
  function doanLoai(ten) {
    const s = ' ' + fold(ten).replace(/[_\-.()[\]]+/g, ' ') + ' ';
    const co = l => (cd.loai || []).includes(l) ? l : null;
    if (/ngoai gio|tang ca| ot |giao hang thang/.test(s)) return co('Phụ Cấp GH Ngoài giờ') || 'Khác';
    if (/boc hang| boc |nhap hang/.test(s)) return co('Phụ Cấp Bốc Hàng') || 'Khác';
    if (/cong tac/.test(s)) return co('Phụ Cấp CT&GH') || 'Khác';
    if (/kpi/.test(s)) return co('Tổng hợp KPIs') || 'Khác';
    if (/cham an|an trua|bep an|suat an/.test(s)) return co('Bếp ăn') || 'Khác';
    if (/cham cong| bcc /.test(s)) return co('Chấm công') || 'Khác';
    if (/ san /.test(s)) return co('Thưởng sàn') || 'Khác';
    if (/giao hang| gh /.test(s)) return co('Thưởng giao hàng') || 'Khác';
    if (/ kho |kien hang|dong goi/.test(s)) return co('Thưởng kho') || 'Khác';
    if (/ luong /.test(s)) return co('Bảng lương') || 'Khác';
    if (/thuong/.test(s)) return co('Thưởng khác') || 'Khác';
    return co('Khác') || (cd.loai || [])[0] || 'Khác';
  }
  // Tên file an toàn cho đường dẫn trong kho: NFC, bỏ / \ và ký tự điều khiển.
  const tenSach = n => { let s = String(n || 'file').normalize('NFC').replace(/[\\/\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim(); if (!s || s.startsWith('.')) s = '_' + s; return s; };

  // ------------------------------------------------------------ trạng thái (bộ nhớ đệm trên máy)
  let token = ''; try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (e) {}
  let luu = {}; try { luu = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) {}
  let cd = Object.assign({}, CD_MD, luu.cd ? { loaiV: 1 } : {}, luu.cd || {});
  const meta = luu.meta || {};        // ky -> {savedAt, files:{ten:{loai,ghiChu,kem,luc,size}}, tieuDe?, noiDung?}
  const ds = luu.ds || {};            // ky -> [{name, sha, size}] (danh sách file trong kho)
  const lichSu = luu.lichSu || {};    // id -> kết quả gửi (da-gui/<id>.json)
  const cho = luu.cho || {};          // id -> yêu cầu đang chờ hệ thống gửi
  let kys = luu.kys || [];
  let kyCur = luu.ky || '';
  let mailCfg = luu.mailCfg || {};
  let lsAll = false, syncText = '', dangTai = {};
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify({ cd, meta, ds, lichSu, cho, kys, ky: kyCur, mailCfg })); } catch (e) {} };
  const setSync = t => { syncText = t; $('ltSync').textContent = t; };
  if (!kyCur) { const d = new Date(); if (d.getDate() <= 20) d.setDate(0); kyCur = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }

  // ------------------------------------------------------------ GitHub
  async function gh(path, opts = {}) {
    const res = await fetch(API + path, { ...opts, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', ...(opts.headers || {}) } });
    if (!res.ok) { let m = res.status + ''; try { m = (await res.json()).message || m; } catch (e) {} const err = new Error(m); err.status = res.status; throw err; }
    return res.status === 204 ? null : res.json();
  }
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  const b64enc = t => bytesB64(new TextEncoder().encode(t));
  function bytesB64(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  const b64bytes = s => { const bin = atob(String(s || '').replace(/\s/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const b64dec = s => new TextDecoder().decode(b64bytes(s));
  const shaOf = {};
  async function docJson(path) {
    try { const r = await gh(`/contents/${DIR}/${enc(path)}?ref=main&t=${Date.now()}`); shaOf[path] = r.sha; return JSON.parse(b64dec(r.content) || 'null'); }
    catch (e) { if (e.status === 404) { delete shaOf[path]; return null; } throw e; }
  }
  async function lietKe(path) {
    try { const r = await gh(`/contents/${DIR}/${enc(path)}?ref=main&t=${Date.now()}`); return Array.isArray(r) ? r : []; }
    catch (e) { if (e.status === 404) return []; throw e; }
  }
  // Lưu 1 file JSON: mỗi đường dẫn chỉ 1 lần lưu chạy cùng lúc; lệch phiên bản -> lấy sha mới rồi lưu lại.
  const dangLuu = {}, luuLai = {}, hen = {};
  function henLuu(path, getObj, delay = 900) { if (!token) return; clearTimeout(hen[path]); hen[path] = setTimeout(() => putJson(path, getObj), delay); }
  async function putJson(path, getObj) {
    if (dangLuu[path]) { luuLai[path] = getObj; return; }
    dangLuu[path] = true;
    const url = `/contents/${DIR}/${enc(path)}`;
    try {
      for (let lan = 0; lan < 3; lan++) {
        const body = { message: `Luong thuong: ${path} (tu web)`, content: b64enc(JSON.stringify(getObj(), null, 1) + '\n'), branch: 'main' };
        if (shaOf[path]) body.sha = shaOf[path];
        try { const r = await gh(url, { method: 'PUT', body: JSON.stringify(body) }); shaOf[path] = r.content.sha; setSync(`Đã lưu lên hệ thống lúc ${new Date().toLocaleTimeString('vi-VN')}.`); break; }
        catch (e) {
          if ((e.status === 409 || e.status === 422) && lan < 2) {
            try { shaOf[path] = (await gh(`${url}?ref=main&t=${Date.now()}`)).sha; } catch (e2) { if (e2.status === 404) delete shaOf[path]; else throw e2; }
            continue;
          }
          throw e;
        }
      }
    } catch (e) { setSync(`Chưa lưu được lên hệ thống (${e.message}) — thao tác lại hoặc tải lại trang.`); }
    dangLuu[path] = false;
    if (luuLai[path]) { const g = luuLai[path]; luuLai[path] = null; putJson(path, g); }
  }
  // Ghi file (Excel/PDF…) vào kho; trùng tên thì thay bản cũ.
  async function putFile(path, b64, msgTxt, sha) {
    const url = `/contents/${DIR}/${enc(path)}`;
    for (let lan = 0; ; lan++) {
      const body = { message: msgTxt, content: b64, branch: 'main' };
      if (sha) body.sha = sha;
      try { return await gh(url, { method: 'PUT', body: JSON.stringify(body) }); }
      catch (e) {
        if ((e.status === 409 || e.status === 422) && lan < 2) {
          try { sha = (await gh(`${url}?ref=main&t=${Date.now()}`)).sha; } catch (e2) { if (e2.status === 404) sha = undefined; else throw e2; }
          continue;
        }
        throw e;
      }
    }
  }

  // ------------------------------------------------------------ dữ liệu tháng
  function metaOf(ky) {
    const m = meta[ky] || (meta[ky] = { savedAt: '', files: {}, loaiV: 2 });
    m.files = m.files || {};
    (ds[ky] || []).forEach(f => { if (!m.files[f.name]) m.files[f.name] = { loai: doanLoai(f.name), ghiChu: '', kem: true, luc: '', size: f.size }; });
    return m;
  }
  const now = () => new Date().toISOString();
  function luuMeta(ky) {
    const m = metaOf(ky);
    const co = new Set((ds[ky] || []).map(f => f.name));
    Object.keys(m.files).forEach(t => { if (!co.has(t)) delete m.files[t]; });
    m.savedAt = now(); persist(); henLuu(`ky/${ky}.json`, () => meta[ky]);
  }
  const luuCd = () => { cd.savedAt = now(); persist(); henLuu('cai-dat.json', () => cd); };
  const thuTu = l => { const i = (cd.loai || []).indexOf(l); return i < 0 ? 999 : i; };
  function filesOf(ky) {
    const m = metaOf(ky);
    return (ds[ky] || []).map(f => Object.assign({}, f, m.files[f.name]))
      .sort((a, b) => thuTu(a.loai) - thuTu(b.loai) || a.name.localeCompare(b.name, 'vi'));
  }
  const dangChoKy = (ky, chiThat) => Object.values(cho).filter(c => c.ky === ky && !c.loiHeThong && !c.quaLau && (!chiThat || !c.thu));
  const filesKem = ky => filesOf(ky).filter(f => f.kem !== false);
  const thayMau = (s, ky, n) => String(s || '').replace(/\{thang\}/g, kyTen(ky)).replace(/\{so_file\}/g, n);
  const tieuDe = ky => { const m = metaOf(ky); return m.tieuDe != null ? m.tieuDe : thayMau(cd.mauTieuDe, ky, filesKem(ky).length); };
  const noiDung = ky => { const m = metaOf(ky); return m.noiDung != null ? m.noiDung : thayMau(cd.mauNoiDung, ky, filesKem(ky).length); };
  function thieu(ky) {
    const co = new Set(filesOf(ky).map(f => f.loai));
    return (cd.canCo || []).filter(l => (cd.loai || []).includes(l) && !co.has(l));
  }

  // ------------------------------------------------------------ nội dung mail (trang dựng sẵn, hệ thống gửi đúng HTML này)
  function doanVan(txt) {
    return String(txt || '').replace(/\r/g, '').trim().split(/\n\s*\n/).filter(Boolean)
      .map(p => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  }
  function mailHtml(ky) {
    const files = filesKem(ky), coGhiChu = files.some(f => (f.ghiChu || '').trim());
    const td = 'border:1px solid #d6dbe3;padding:6px 10px;vertical-align:top;';
    const th = 'border:1px solid #0f4573;padding:7px 10px;text-align:left;font-weight:bold;';
    const bang = !files.length ? '' : `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 16px;font-size:13px;min-width:420px">
<thead><tr style="background:#0f4573;color:#ffffff"><th style="${th}text-align:center">STT</th><th style="${th}">Hồ sơ</th><th style="${th}">File đính kèm</th><th style="${th}text-align:right">Dung lượng</th>${coGhiChu ? `<th style="${th}">Ghi chú</th>` : ''}</tr></thead>
<tbody>${files.map((f, i) => `<tr style="background:${i % 2 ? '#f5f7fa' : '#ffffff'}"><td style="${td}text-align:center">${i + 1}</td><td style="${td}white-space:nowrap">${esc(f.loai)}</td><td style="${td}font-weight:bold;color:#1f2937">${esc(f.name)}</td><td style="${td}text-align:right;white-space:nowrap">${kb(f.size)}</td>${coGhiChu ? `<td style="${td}">${esc(f.ghiChu || '')}</td>` : ''}</tr>`).join('')}</tbody></table>`;
    return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;max-width:780px">${doanVan(noiDung(ky))}${bang}${doanVan(cd.chuKy)}</div>`;
  }

  // ------------------------------------------------------------ vẽ trang
  const TABS = ['ho-so', 'gui-mail', 'lich-su', 'cai-dat'];
  const tabNow = () => { const h = location.hash.slice(1); return TABS.includes(h) ? h : 'ho-so'; };
  function renderTabs() {
    const t = tabNow();
    root.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t; });
    root.querySelectorAll('#ltTabs [data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === t));
    if (t === 'lich-su') taiLichSu();
  }
  function renderKys() {
    const set = new Set(kys.concat([kyCur]));
    const list = [...set].sort().reverse();
    $('ltKys').innerHTML = list.slice(0, 14).map(k => `<button type="button" class="ky-chip${k === kyCur ? ' on' : ''}" data-ky="${k}">Tháng ${kyTen(k)}${(ds[k] || []).length ? '<span class="dot" title="Có file"></span>' : ''}</button>`).join('');
    $('ltKyMoi').value = kyCur;
    $('ltKyTen').textContent = `Hồ sơ lương thưởng tháng ${kyTen(kyCur)}`;
  }
  function ketQuaThatGanNhat(ky) {
    return Object.values(lichSu).filter(r => r.ky === ky && r.ok && !r.thu && !r.khongGui).sort((a, b) => (b.luc || '').localeCompare(a.luc || ''))[0];
  }
  function renderStats() {
    const fs = filesOf(kyCur), kem = fs.filter(f => f.kem !== false);
    const tong = fs.reduce((s, f) => s + (f.size || 0), 0), tongKem = kem.reduce((s, f) => s + (f.size || 0), 0);
    $('stFile').textContent = fs.length; $('stFileS').textContent = fs.length ? kb(tong) : 'Chưa có file';
    $('stKem').textContent = kem.length;
    $('stKemS').innerHTML = tongKem > TOI_DA ? `<span style="color:#b91c1c;font-weight:600">${kb(tongKem)} — quá 18 MB</span>` : kb(tongKem);
    const can = (cd.canCo || []).filter(l => (cd.loai || []).includes(l)), th = thieu(kyCur);
    $('stCan').textContent = can.length ? `${can.length - th.length}/${can.length}` : '–';
    $('stCanS').textContent = !can.length ? 'Chưa chọn ở Cài đặt' : th.length ? 'Còn thiếu: ' + th.join(', ') : 'Đủ hồ sơ';
    const dangCho = dangChoKy(kyCur, true);
    const kq = ketQuaThatGanNhat(kyCur);
    if (dangCho.length) { $('stGui').innerHTML = '<span class="spin"></span>Đang gửi…'; $('stGuiS').textContent = 'Đặt lệnh lúc ' + gio(dangCho[0].luc); }
    else if (kq) { $('stGui').textContent = 'Đã gửi'; $('stGuiS').textContent = `${gio(kq.luc)} · tới ${(kq.to || []).join(', ')}`; }
    else { $('stGui').textContent = 'Chưa gửi'; $('stGuiS').textContent = ''; }
  }
  function renderCheck() {
    const fs = filesOf(kyCur), dem = {};
    fs.forEach(f => { dem[f.loai] = (dem[f.loai] || 0) + 1; });
    const can = (cd.canCo || []).filter(l => (cd.loai || []).includes(l));
    const chips = can.map(l => dem[l] ? `<span class="chipk co">✓ ${esc(l)} (${dem[l]})</span>` : `<span class="chipk thieu">⚠ Chưa có: ${esc(l)}</span>`)
      .concat(Object.keys(dem).filter(l => !can.includes(l)).sort((a, b) => thuTu(a) - thuTu(b)).map(l => `<span class="chipk">${esc(l)} (${dem[l]})</span>`));
    $('ltCheck').innerHTML = chips.length ? '<span class="tk-lbl">Trong hồ sơ:</span>' + chips.join('') : '';
  }
  function renderFiles() {
    const fs = filesOf(kyCur);
    if (dangTai[kyCur] && !fs.length) { $('ltBody').innerHTML = '<tr><td colspan="7" class="muted" style="padding:16px"><span class="spin"></span>Đang tải danh sách file…</td></tr>'; return; }
    if (!fs.length) { $('ltBody').innerHTML = `<tr><td colspan="7" class="muted" style="padding:16px">Tháng ${kyTen(kyCur)} chưa có file nào — thả file vào ô phía trên.</td></tr>`; return; }
    const loais = l => (cd.loai || []).concat((cd.loai || []).includes(l) ? [] : [l]);
    $('ltBody').innerHTML = fs.map(f => `<tr class="${f.kem === false ? 'off' : ''}" data-ten="${esc(f.name)}">
      <td class="ck"><input type="checkbox" data-act="kem" ${f.kem === false ? '' : 'checked'} title="Gửi kèm mail"></td>
      <td><select data-act="loai">${loais(f.loai).map(l => `<option${l === f.loai ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
      <td class="fn">${esc(f.name)}</td>
      <td class="r">${kb(f.size)}</td>
      <td class="nw">${esc(gio(f.luc))}</td>
      <td><input type="text" data-act="ghiChu" value="${esc(f.ghiChu || '')}" placeholder="vd: bản đã ký, quý 4…"></td>
      <td class="nw"><button class="b xs" type="button" data-act="tai">Tải về</button> <button class="b xs del" type="button" data-act="xoa">Xóa</button></td></tr>`).join('');
  }
  const mailsDraw = {};
  function renderMail() {
    const ky = kyCur, kem = filesKem(ky), tongKem = kem.reduce((s, f) => s + (f.size || 0), 0);
    Object.values(mailsDraw).forEach(d => d());
    const a = document.activeElement;
    if (a !== $('ltSubj')) $('ltSubj').value = tieuDe(ky);
    if (a !== $('ltBodyTxt')) $('ltBodyTxt').value = noiDung(ky);
    if (a !== $('ltSign')) $('ltSign').value = cd.chuKy || '';
    if (a !== $('ltFromName')) $('ltFromName').value = cd.tenNguoiGui || '';
    const dl = new Set((mailCfg.goiY || []).concat(cd.daDung || []).map(x => x.toLowerCase()));
    $('ltMailList').innerHTML = [...dl].sort().map(x => `<option value="${esc(x)}">`).join('');
    const ds2 = l => l && l.length ? l.map(esc).join(', ') : '<span style="color:#b91c1c">(chưa có)</span>';
    $('ltPvHead').innerHTML = `<div><b>Từ</b>${esc(cd.tenNguoiGui || '')} &lt;${esc(mailCfg.gmail_user || 'Gmail hệ thống')}&gt;</div>
      <div><b>Đến</b>${ds2(cd.to)}</div>${(cd.cc || []).length ? `<div><b>CC</b>${ds2(cd.cc)}</div>` : ''}
      ${(cd.replyTo || []).length ? `<div><b>Trả lời về</b>${ds2(cd.replyTo)}</div>` : ''}
      <div><b>Tiêu đề</b><span style="color:#1f2937;font-weight:600">${esc(tieuDe(ky))}</span></div>
      <div><b>Đính kèm</b>${kem.length ? kem.map(f => `<span class="att">📎 ${esc(f.name)} <span class="muted">${kb(f.size)}</span></span>`).join('') : '<span class="muted">(không có file)</span>'}</div>`;
    $('ltPv').innerHTML = mailHtml(ky);
    const th = thieu(ky), canhBao = [];
    if (!(cd.to || []).length) canhBao.push('Chưa có email người nhận (ô "Gửi đến").');
    const sai = (cd.to || []).concat(cd.cc || [], cd.replyTo || []).filter(x => !EMAIL_RE.test(x));
    if (sai.length) canhBao.push('Email chưa đúng: ' + sai.map(esc).join(', '));
    if (tongKem > TOI_DA) canhBao.push(`Tổng file đính kèm ${kb(tongKem)} — quá giới hạn 18 MB của Gmail, bỏ tick ✉ bớt file ở tab Hồ sơ tháng.`);
    if (!kem.length) canhBao.push('Chưa có file nào được tick ✉ gửi kèm.');
    if (th.length) canhBao.push('Hồ sơ còn thiếu: ' + th.map(esc).join(', ') + ' (vẫn gửi được).');
    $('ltSendSum').innerHTML = `Mail tháng <b>${kyTen(ky)}</b> kèm <b>${kem.length}</b> file (${kb(tongKem)}).`
      + (canhBao.length ? `<div class="gh-warn" style="margin-top:8px">${canhBao.map(x => '• ' + x).join('<br>')}</div>` : '');
    const dangCho = dangChoKy(ky).length > 0;
    $('ltSend').disabled = !token || !(cd.to || []).length || !!sai.length || tongKem > TOI_DA || dangCho;
    $('ltTest').disabled = !token || !!sai.length || tongKem > TOI_DA || dangCho;
  }
  function renderLichSu() {
    const rows = Object.values(cho).map(c => Object.assign({ dangCho: true }, c))
      .concat(Object.values(lichSu))
      .filter(r => lsAll || r.ky === kyCur)
      .sort((a, b) => (b.luc || '').localeCompare(a.luc || ''));
    root.querySelectorAll('[data-ls]').forEach(b => b.classList.toggle('on', (b.dataset.ls === 'all') === lsAll));
    if (!rows.length) { $('ltLsBody').innerHTML = `<tr><td colspan="8" class="muted" style="padding:16px">Chưa gửi mail nào${lsAll ? '' : ' cho tháng ' + kyTen(kyCur)}.</td></tr>`; return; }
    $('ltLsBody').innerHTML = rows.map(r => {
      const fl = (r.files || []).map(f => typeof f === 'string' ? f : f.ten);
      const bo = `<br><button class="b xs" type="button" data-bo="${esc(r.id)}" style="margin-top:4px">Bỏ yêu cầu này</button>`;
      const kq = r.dangCho ? (r.loiHeThong ? `<span class="tag loi">Lỗi hệ thống</span> <span class="muted">${esc(r.loiHeThong)}</span>${bo}` : r.quaLau ? `<span class="tag cho">Chưa có kết quả</span>${bo}` : '<span class="tag cho"><span class="spin"></span>Đang gửi</span>')
        : r.ok ? (r.khongGui ? '<span class="tag cho">Chỉ kiểm tra</span>' : '<span class="tag ok">Đã gửi</span>') : `<span class="tag loi">Lỗi</span> <span style="color:#991b1b">${esc(r.loi)}</span>`;
      const toi = r.thu ? (r.guiToi || [mailCfg.test_recipient || 'hộp thư thử']) : (r.to || []);
      return `<tr><td class="nw">${esc(gio(r.luc))}</td><td class="nw">${esc(kyTen(r.ky))}</td><td>${r.thu ? '<span class="tag thu">Thử</span>' : '<span class="tag that">Thật</span>'}</td>
        <td>${toi.map(esc).join('<br>')}</td><td>${r.thu ? '' : (r.cc || []).map(esc).join('<br>')}</td><td style="min-width:200px">${esc(r.subject || '')}</td>
        <td style="min-width:200px">${fl.map(esc).join('<br>') || '<span class="muted">—</span>'}</td><td>${kq}</td></tr>`;
    }).join('');
  }
  function renderCaiDat() {
    const a = document.activeElement;
    if (a !== $('cdLoai')) $('cdLoai').value = (cd.loai || []).join('\n');
    if (a !== $('cdSubj')) $('cdSubj').value = cd.mauTieuDe || '';
    if (a !== $('cdBody')) $('cdBody').value = cd.mauNoiDung || '';
    veCan((cd.loai || []), cd.canCo || []);
  }
  function veCan(loai, chon) {
    $('cdCan').innerHTML = loai.map(l => `<label><input type="checkbox" value="${esc(l)}" ${chon.includes(l) ? 'checked' : ''}>${esc(l)}</label>`).join('');
  }
  function render() {
    $('ltNoToken').hidden = !!token; $('ltApp').hidden = !token;
    if (!token) return;
    renderKys(); renderStats(); renderCheck(); renderFiles(); renderMail(); renderLichSu(); renderCaiDat(); renderTabs0();
    $('ltSync').textContent = syncText;
  }
  function renderTabs0() {
    const t = tabNow();
    root.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== t; });
    root.querySelectorAll('#ltTabs [data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === t));
  }

  // ------------------------------------------------------------ tải dữ liệu từ hệ thống
  async function taiKy(ky) {
    dangTai[ky] = true; renderFiles();
    try {
      const [list, m] = await Promise.all([lietKe(`file/${ky}`), docJson(`ky/${ky}.json`)]);
      ds[ky] = list.filter(i => i.type === 'file').map(i => ({ name: i.name, sha: i.sha, size: i.size }));
      if (m && (!meta[ky] || (m.savedAt || '') >= (meta[ky].savedAt || ''))) meta[ky] = m;
      else if (meta[ky] && meta[ky].savedAt) henLuu(`ky/${ky}.json`, () => meta[ky], 0); // bản trên máy mới hơn -> đẩy lên
      if (chuanHoaMeta(ky)) luuMeta(ky);
      if (ds[ky].length && !kys.includes(ky)) kys.push(ky);
    } catch (e) { setSync('Không tải được hồ sơ tháng ' + kyTen(ky) + ': ' + e.message); }
    dangTai[ky] = false; persist(); render();
  }
  // 09/12/2026: đổi tên loại hồ sơ theo mail gửi HCNS (Thưởng bốc hàng -> Phụ Cấp Bốc Hàng, Ngoài giờ ->
  // Phụ Cấp GH Ngoài giờ, thêm Phụ Cấp CT&GH; thứ tự KPIs, Bốc hàng, CT&GH, GH Ngoài giờ). Trang tự đổi một lần
  // (cd.loaiV / meta.loaiV = 2) rồi tự lưu, nên không bị máy đang mở ghi đè.
  const DOI_TEN = { 'Thưởng bốc hàng': 'Phụ Cấp Bốc Hàng', 'Ngoài giờ': 'Phụ Cấp GH Ngoài giờ' };
  const DAU = ['Tổng hợp KPIs', 'Phụ Cấp Bốc Hàng', 'Phụ Cấp CT&GH', 'Phụ Cấp GH Ngoài giờ'];
  function chuanHoaCd() {
    if ((cd.loaiV || 1) >= 2) return false;
    const ren = a => [...new Set((a || []).map(l => DOI_TEN[l] || l))];
    const l = ren(cd.loai);
    cd.loai = DAU.concat(l.filter(x => !DAU.includes(x)));
    cd.canCo = ren(cd.canCo); cd.daDung = ren(cd.daDung);
    cd.loaiV = 2;
    return true;
  }
  function chuanHoaMeta(ky) {
    const m = meta[ky];
    if (!m || !m.files || (m.loaiV || 1) >= 2) return false;
    Object.entries(m.files).forEach(([ten, f]) => {
      if (DOI_TEN[f.loai]) f.loai = DOI_TEN[f.loai];
      if (f.loai === 'Thưởng giao hàng' || f.loai === 'Khác' || f.loai === 'Phụ Cấp GH Ngoài giờ') {
        const g = doanLoai(ten);
        if (DAU.includes(g) || g === 'Bếp ăn') f.loai = g;
      }
    });
    m.loaiV = 2;
    return true;
  }
  async function pull() {
    if (!token) return;
    setSync('Đang đồng bộ với hệ thống…');
    try {
      const [rc, dirs, metas] = await Promise.all([docJson('cai-dat.json'), lietKe('file'), lietKe('ky')]);
      if (rc && (rc.savedAt || '') >= (cd.savedAt || '')) cd = Object.assign({}, CD_MD, { loaiV: 1 }, rc);
      else if (cd.savedAt) henLuu('cai-dat.json', () => cd, 0);
      if (chuanHoaCd()) luuCd();
      kys = [...new Set(dirs.filter(d => d.type === 'dir' && /^\d{4}-\d{2}$/.test(d.name)).map(d => d.name)
        .concat(metas.filter(f => /^\d{4}-\d{2}\.json$/.test(f.name)).map(f => f.name.slice(0, 7))))];
      setSync('Đã đồng bộ với hệ thống — mở trên máy khác cũng thấy.');
    } catch (e) { setSync('Không đồng bộ được với hệ thống: ' + e.message); }
    persist(); render();
    await taiKy(kyCur);
    try { // địa chỉ gợi ý + Gmail hệ thống, đọc từ cấu hình mail chung
      const r = await gh(`/contents/auto_mail/config.json?ref=main&t=${Date.now()}`);
      const c = JSON.parse(b64dec(r.content)), tk = c.ton_kho || {};
      mailCfg = { gmail_user: c.gmail_user || '', test_recipient: c.test_recipient || '', goiY: [...new Set([].concat(c.cc_list || [], tk.to || [], tk.cc || []))] };
      persist(); renderMail();
    } catch (e) {}
    Object.keys(cho).forEach(theoDoi);
    taiLichSu();
  }
  let lsDang = false;
  async function taiLichSu(epLai) {
    if (!token || lsDang) return; lsDang = true;
    try {
      const items = await lietKe('da-gui');
      const can = items.filter(i => i.name.endsWith('.json')).filter(i => epLai || !lichSu[i.name.slice(0, -5)]);
      for (const it of can) {
        try { const r = await gh(`/git/blobs/${it.sha}`); lichSu[it.name.slice(0, -5)] = JSON.parse(b64dec(r.content)); } catch (e) {}
      }
      // yêu cầu đã có kết quả thì thôi chờ
      Object.keys(cho).forEach(id => { if (lichSu[id]) delete cho[id]; });
      persist(); renderStats(); renderLichSu(); renderMail();
    } catch (e) {}
    lsDang = false;
  }

  // ------------------------------------------------------------ nạp / xoá / tải file
  async function napFiles(fileList) {
    const ky = kyCur, arr = [...(fileList || [])];
    if (!arr.length || !token) return;
    const ok = [], thay = [], loi = [];
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i], ten = tenSach(f.name);
      msg($('ltUpMsg'), `<span class="spin"></span>Đang lưu ${i + 1}/${arr.length}: <b>${esc(ten)}</b> (${kb(f.size)})…`, 'info');
      if (f.size > 40 * 1048576) { loi.push(`${esc(ten)}: file quá lớn (${kb(f.size)}), tối đa 40 MB`); continue; }
      try {
        const cu = (ds[ky] || []).find(x => x.name === ten);
        const b64 = bytesB64(new Uint8Array(await f.arrayBuffer()));
        const r = await putFile(`file/${ky}/${ten}`, b64, `Luong thuong ${ky}: ${ten} (tu web)`, cu && cu.sha);
        ds[ky] = (ds[ky] || []).filter(x => x.name !== ten).concat({ name: ten, sha: r.content.sha, size: f.size });
        const m = metaOf(ky), old = m.files[ten];
        m.files[ten] = { loai: old ? old.loai : doanLoai(ten), ghiChu: old ? old.ghiChu || '' : '', kem: old ? old.kem !== false : true, luc: now(), size: f.size };
        (cu ? thay : ok).push(ten);
        if (!kys.includes(ky)) kys.push(ky);
        persist(); render();
      } catch (e) { loi.push(`${esc(ten)}: ${esc(e.message)}`); }
    }
    luuMeta(ky); render();
    const parts = [];
    if (ok.length) parts.push(`Đã lưu <b>${ok.length}</b> file mới vào hồ sơ tháng ${kyTen(ky)}.`);
    if (thay.length) parts.push(`Đã thay bản cũ: ${thay.map(esc).join(', ')}.`);
    if (loi.length) parts.push('<b>Lỗi:</b><br>' + loi.join('<br>'));
    msg($('ltUpMsg'), parts.join(' '), loi.length ? 'err' : 'ok');
  }
  async function xoaFile(ten) {
    const ky = kyCur, it = (ds[ky] || []).find(x => x.name === ten);
    if (!it || !confirm(`Xóa file "${ten}" khỏi hồ sơ tháng ${kyTen(ky)}?`)) return;
    const url = `/contents/${DIR}/${enc(`file/${ky}/${ten}`)}`;
    try {
      let sha = it.sha;
      for (let lan = 0; ; lan++) {
        try { await gh(url, { method: 'DELETE', body: JSON.stringify({ message: `Luong thuong ${ky}: xoa ${ten} (tu web)`, sha, branch: 'main' }) }); break; }
        catch (e) {
          if (e.status === 404) break;
          if ((e.status === 409 || e.status === 422) && lan < 2) { sha = (await gh(`${url}?ref=main&t=${Date.now()}`)).sha; continue; }
          throw e;
        }
      }
      ds[ky] = (ds[ky] || []).filter(x => x.name !== ten);
      luuMeta(ky); render();
      msg($('ltUpMsg'), `Đã xóa <b>${esc(ten)}</b>.`, 'ok');
    } catch (e) { msg($('ltUpMsg'), `Không xóa được ${esc(ten)}: ${esc(e.message)}`); }
  }
  const taiBytes = async it => b64bytes((await gh(`/git/blobs/${it.sha}`)).content);
  function luuMay(blob, ten) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ten;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function taiFile(ten, btn) {
    const it = (ds[kyCur] || []).find(x => x.name === ten); if (!it) return;
    const t = btn.textContent; btn.disabled = true; btn.textContent = 'Đang tải…';
    try { luuMay(new Blob([await taiBytes(it)]), ten); } catch (e) { msg($('ltUpMsg'), `Không tải được ${esc(ten)}: ${esc(e.message)}`); }
    btn.disabled = false; btn.textContent = t;
  }
  const JSZIP_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  let jszipLoad = null;
  const loadJSZip = () => window.JSZip ? Promise.resolve(window.JSZip) : (jszipLoad = jszipLoad || new Promise((ok, bad) => {
    const s = document.createElement('script'); s.src = JSZIP_URL; s.onload = () => ok(window.JSZip); s.onerror = () => { jszipLoad = null; bad(new Error('Không tải được thư viện nén .zip')); }; document.head.appendChild(s);
  }));
  async function taiZip() {
    const ky = kyCur, fs = ds[ky] || [], btn = $('ltZip');
    if (!fs.length) { msg($('ltMsg'), `Tháng ${kyTen(ky)} chưa có file nào.`); return; }
    btn.disabled = true;
    try {
      const JSZip = await loadJSZip(), zip = new JSZip();
      for (let i = 0; i < fs.length; i++) { msg($('ltMsg'), `<span class="spin"></span>Đang gom file ${i + 1}/${fs.length}…`, 'info'); zip.file(fs[i].name, await taiBytes(fs[i])); }
      const [y, m] = ky.split('-');
      luuMay(await zip.generateAsync({ type: 'blob' }), `Hồ sơ lương thưởng T${+m}.${y}.zip`);
      msg($('ltMsg'), `Đã tải ${fs.length} file của tháng ${kyTen(ky)} (.zip).`, 'ok');
      setTimeout(() => msg($('ltMsg'), ''), 6000);
    } catch (e) { msg($('ltMsg'), 'Không tải được: ' + esc(e.message)); }
    btn.disabled = false;
  }

  // ------------------------------------------------------------ gửi mail
  async function gui(thu) {
    const ky = kyCur, kem = filesKem(ky);
    const tongKem = kem.reduce((s, f) => s + (f.size || 0), 0);
    if (tongKem > TOI_DA) return;
    const to = cd.to || [], cc = cd.cc || [];
    let hoi;
    if (thu) hoi = `Gửi THỬ mail tháng ${kyTen(ky)} về hộp thư ${mailCfg.test_recipient || 'thử của hệ thống'} để xem trước?\n(Không gửi cho sếp & HCNS.)`;
    else {
      const th = thieu(ky);
      hoi = `Gửi mail hồ sơ lương thưởng tháng ${kyTen(ky)}?\n\nĐến: ${to.join(', ')}${cc.length ? '\nCC: ' + cc.join(', ') : ''}\nTiêu đề: ${tieuDe(ky)}\nĐính kèm ${kem.length} file (${kb(tongKem)}):\n` + kem.map(f => ' • ' + f.name).join('\n')
        + (th.length ? `\n\n⚠ Còn thiếu: ${th.join(', ')}` : '')
        + (ketQuaThatGanNhat(ky) ? `\n\nLưu ý: tháng này đã gửi lúc ${gio(ketQuaThatGanNhat(ky).luc)} — đây sẽ là lần gửi lại.` : '');
    }
    if (!confirm(hoi)) return;
    const d = new Date(), stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const id = `${ky}_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
    const req = { id, ky, thu: !!thu, to, cc, replyTo: cd.replyTo || [], tenNguoiGui: cd.tenNguoiGui || '', subject: tieuDe(ky), html: mailHtml(ky), files: kem.map(f => f.name), taoLuc: d.toISOString() };
    $('ltSend').disabled = $('ltTest').disabled = true;
    msg($('ltSendMsg'), '<span class="spin"></span>Đang đặt lệnh gửi…', 'info');
    try {
      // Đặt lệnh = tạo file gui/<id>.json. Nếu đúng lúc đó trang đang tự lưu hồ sơ/cài đặt, GitHub báo trùng
      // ("is at … but expected …") -> đợi chút rồi thử lại; nếu file đã tạo được ở lần trước thì coi như xong.
      const url = `/contents/${DIR}/gui/${encodeURIComponent(id)}.json`;
      const body = JSON.stringify({ message: `Yeu cau gui mail luong thuong ${ky}${thu ? ' (thu)' : ''} (tu web)`, content: b64enc(JSON.stringify(req, null, 1) + '\n'), branch: 'main' });
      let r = null;
      for (let lan = 0; !r; lan++) {
        try { r = await gh(url, { method: 'PUT', body }); }
        catch (e) {
          if (!(e.status === 409 || e.status === 422) || lan >= 4) throw e;
          try { const co = await gh(`${url}?ref=main&t=${Date.now()}`); r = { content: co, commit: null }; break; }
          catch (e2) { if (e2.status !== 404) throw e2; }
          await sleep(1000 * (lan + 1));
        }
      }
      cho[id] = { id, ky, thu: !!thu, luc: req.taoLuc, commit: r.commit && r.commit.sha, to, cc, subject: req.subject, files: req.files };
      if (!thu) { cd.daDung = [...new Set((cd.daDung || []).concat(to, cc).map(x => x.toLowerCase()))]; luuCd(); }
      persist(); render();
      msg($('ltSendMsg'), `<span class="spin"></span>Đã đặt lệnh — hệ thống đang gửi${thu ? ' mail THỬ' : ''} (thường 30 giây – 2 phút). Có thể ở lại trang để xem kết quả.`, 'info');
      theoDoi(id);
    } catch (e) { msg($('ltSendMsg'), 'Không đặt lệnh gửi được: ' + esc(e.message)); renderMail(); }
  }
  const dangTheo = {};
  async function theoDoi(id) {
    if (dangTheo[id] || !cho[id]) return; dangTheo[id] = true;
    const c = cho[id];
    for (let lan = 1; cho[id]; lan++) {
      await sleep(lan <= 3 ? 8000 : 12000);
      try {
        const kq = await docJson(`da-gui/${id}.json`);
        if (kq) {
          lichSu[id] = kq; delete cho[id]; persist(); render();
          const toi = (kq.guiToi || kq.to || []).join(', ');
          if (kyCur === kq.ky) msg($('ltSendMsg'), kq.ok
            ? (kq.khongGui ? 'Hệ thống đã kiểm tra yêu cầu (không gửi).' : `✅ Đã gửi${kq.thu ? ' mail THỬ' : ''} tới <b>${esc(toi)}</b>${!kq.thu && (kq.ccThat || []).length ? ', CC ' + esc(kq.ccThat.join(', ')) : ''} lúc ${esc(gio(kq.luc))}.`)
            : `❌ Chưa gửi được: ${esc(kq.loi)}`, kq.ok ? 'ok' : 'err');
          break;
        }
        if (c.commit && lan % 2 === 0) {
          const rs = ((await gh(`/actions/workflows/${WF}/runs?head_sha=${c.commit}&per_page=5`)) || {}).workflow_runs || [];
          if (rs.length && rs.every(r => r.status === 'completed') && rs.some(r => r.conclusion === 'failure')) {
            c.loiHeThong = 'Lần chạy gửi mail bị lỗi — báo Claude/IT kiểm tra (GitHub Actions "Gui mail luong thuong").';
            persist(); renderLichSu();
            if (kyCur === c.ky) msg($('ltSendMsg'), '❌ ' + esc(c.loiHeThong));
            break;
          }
        }
      } catch (e) { /* mạng chập chờn: lần sau thử lại */ }
      if (Date.now() - new Date(c.luc).getTime() > 10 * 60 * 1000) {
        c.quaLau = true; persist(); renderLichSu();
        if (kyCur === c.ky) msg($('ltSendMsg'), 'Sau 10 phút vẫn chưa thấy kết quả gửi. Xem lại ở tab <b>Lịch sử gửi</b> sau ít phút; nếu vẫn chưa có, báo Claude/IT kiểm tra.');
        break;
      }
    }
    dangTheo[id] = false; renderMail(); renderStats();
  }

  // Bỏ 1 yêu cầu gửi bị kẹt: xoá file yêu cầu trong kho (để lần chạy sau không gửi lại) rồi thôi theo dõi.
  async function boYeuCau(id) {
    if (!cho[id] || !confirm('Bỏ yêu cầu gửi mail này? Hệ thống sẽ không gửi nó nữa (nếu thực ra đã gửi thì mail vẫn đã đi).')) return;
    const url = `/contents/${DIR}/gui/${encodeURIComponent(id)}.json`;
    try {
      const it = await gh(`${url}?ref=main&t=${Date.now()}`);
      await gh(url, { method: 'DELETE', body: JSON.stringify({ message: `Bo yeu cau gui mail luong thuong ${id} (tu web)`, sha: it.sha, branch: 'main' }) });
    } catch (e) { if (e.status !== 404) { alert('Không bỏ được: ' + e.message); return; } }
    delete cho[id]; persist(); render(); taiLichSu();
  }

  // ------------------------------------------------------------ sự kiện
  root.addEventListener('click', e => {
    const k = e.target.closest('[data-ky]');
    if (k) { chonKy(k.dataset.ky); return; }
    const ls = e.target.closest('[data-ls]');
    if (ls) { lsAll = ls.dataset.ls === 'all'; renderLichSu(); if (lsAll) taiLichSu(); return; }
    const bo = e.target.closest('[data-bo]');
    if (bo) { boYeuCau(bo.dataset.bo); return; }
    const b = e.target.closest('#ltBody [data-act]');
    if (!b) return;
    const ten = b.closest('tr').dataset.ten;
    if (b.dataset.act === 'xoa') xoaFile(ten);
    else if (b.dataset.act === 'tai') taiFile(ten, b);
  });
  $('ltBody').addEventListener('change', e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const m = metaOf(kyCur), f = m.files[el.closest('tr').dataset.ten]; if (!f) return;
    if (el.dataset.act === 'kem') f.kem = el.checked;
    else if (el.dataset.act === 'loai') f.loai = el.value;
    else return;
    luuMeta(kyCur); render();
  });
  let gcTimer = null;
  $('ltBody').addEventListener('input', e => {
    const el = e.target.closest('[data-act="ghiChu"]'); if (!el) return;
    const f = metaOf(kyCur).files[el.closest('tr').dataset.ten]; if (!f) return;
    f.ghiChu = el.value;
    clearTimeout(gcTimer); gcTimer = setTimeout(() => { luuMeta(kyCur); renderMail(); }, 700);
  });
  function chonKy(ky) {
    if (!/^\d{4}-\d{2}$/.test(ky || '')) return;
    kyCur = ky; persist(); msg($('ltUpMsg'), ''); msg($('ltSendMsg'), ''); render(); taiKy(ky);
  }
  $('ltKyMoi').addEventListener('change', e => chonKy(e.target.value));
  const zone = $('ltZone'), fileIn = $('ltFile');
  zone.addEventListener('click', () => fileIn.click());
  zone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', e => { e.preventDefault(); zone.classList.remove('drag'); napFiles(e.dataTransfer.files); });
  fileIn.addEventListener('change', () => { napFiles(fileIn.files); fileIn.value = ''; });
  $('ltZip').addEventListener('click', taiZip);

  // ô email dạng thẻ: gõ rồi Enter / dấu phẩy; Backspace xoá thẻ cuối; chọn gợi ý là thêm luôn
  root.querySelectorAll('[data-mails]').forEach(box => {
    const key = box.dataset.mails, inp = box.querySelector('input');
    const draw = () => {
      box.querySelectorAll('.mail-chip').forEach(c => c.remove());
      (cd[key] || []).forEach((m, i) => {
        const c = document.createElement('span');
        c.className = 'mail-chip' + (EMAIL_RE.test(m) ? '' : ' bad');
        c.innerHTML = `${esc(m)}<button type="button" aria-label="Bỏ ${esc(m)}">×</button>`;
        c.querySelector('button').addEventListener('click', () => { cd[key].splice(i, 1); luuCd(); renderMail(); });
        box.insertBefore(c, inp);
      });
    };
    mailsDraw[key] = draw;
    const them = () => {
      const v = inp.value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
      if (!v.length) return;
      cd[key] = cd[key] || [];
      v.forEach(x => { if (!cd[key].some(y => y.toLowerCase() === x.toLowerCase())) cd[key].push(x); });
      inp.value = ''; luuCd(); renderMail();
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); them(); }
      else if (e.key === 'Backspace' && !inp.value && (cd[key] || []).length) { cd[key].pop(); luuCd(); renderMail(); }
    });
    inp.addEventListener('input', e => { if ((!e.inputType || e.inputType === 'insertReplacementText') && EMAIL_RE.test(inp.value.trim())) them(); });
    inp.addEventListener('blur', them);
    box.addEventListener('click', e => { if (e.target === box) inp.focus(); });
  });
  let txtTimer = null;
  const suaTxt = fn => () => { fn(); renderMail(); clearTimeout(txtTimer); $('ltTxtMsg').textContent = ''; txtTimer = setTimeout(() => { $('ltTxtMsg').textContent = '✓ đã lưu'; }, 900); };
  $('ltSubj').addEventListener('input', suaTxt(() => { metaOf(kyCur).tieuDe = $('ltSubj').value; luuMeta(kyCur); }));
  $('ltBodyTxt').addEventListener('input', suaTxt(() => { metaOf(kyCur).noiDung = $('ltBodyTxt').value; luuMeta(kyCur); }));
  $('ltSign').addEventListener('input', suaTxt(() => { cd.chuKy = $('ltSign').value; luuCd(); }));
  $('ltFromName').addEventListener('input', suaTxt(() => { cd.tenNguoiGui = $('ltFromName').value; luuCd(); }));
  $('ltResetTxt').addEventListener('click', () => { const m = metaOf(kyCur); delete m.tieuDe; delete m.noiDung; luuMeta(kyCur); renderMail(); });
  $('ltTest').addEventListener('click', () => gui(true));
  $('ltSend').addEventListener('click', () => gui(false));
  $('ltLsReload').addEventListener('click', () => taiLichSu(true));
  $('cdLoai').addEventListener('input', () => {
    const chon = [...$('cdCan').querySelectorAll('input:checked')].map(x => x.value);
    veCan($('cdLoai').value.split('\n').map(x => x.trim()).filter(Boolean), chon);
  });
  $('cdSave').addEventListener('click', () => {
    const loai = [...new Set($('cdLoai').value.split('\n').map(x => x.trim()).filter(Boolean))];
    if (!loai.length) { $('cdMsg').textContent = 'Cần ít nhất 1 loại hồ sơ.'; return; }
    cd.loai = loai;
    cd.canCo = [...$('cdCan').querySelectorAll('input:checked')].map(x => x.value).filter(l => loai.includes(l));
    cd.mauTieuDe = $('cdSubj').value.trim() || CD_MD.mauTieuDe;
    cd.mauNoiDung = $('cdBody').value.trim() || CD_MD.mauNoiDung;
    luuCd(); render();
    $('cdMsg').textContent = '✓ Đã lưu cài đặt' + (token ? '.' : ' (chỉ trên máy này).');
  });
  window.addEventListener('hashchange', renderTabs);

  render();
  if (token) { if (tabNow() === 'lich-su') renderTabs(); pull(); }
})();
