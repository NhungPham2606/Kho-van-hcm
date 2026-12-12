// Mục "Chi tiết giao hàng ngày" (trang Báo cáo giao hàng, yêu cầu 12/12/2026): MỌI lần trả check trong tháng
// (cả trong giờ lẫn ngoài giờ) của từng nhân viên, kèm cảnh báo nhả đơn như bảng Ngoài giờ — để xem tỷ lệ nhả sai /
// lệch km mỗi ngày và nhắc nhở nhân viên. Chỉ đọc, không ghi gì, không ảnh hưởng điểm hay lương.
// Cảnh báo đọc từ data/canh-bao-nha-don/ca-ngay/<YYYY-MM>.json (script báo cáo ghi mỗi lần tính lại, cùng khoá dòng
// "<Mã kiện>|<YYYY-MM-DD HH:MM:SS>" và cùng định dạng với file của bảng Ngoài giờ).
// Dùng chung các hàm đọc file của ngoai-gio.js (window.KVH_NG).
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!$('ctCard')) return;
  const B = () => window.KVH_BCGH;
  const N = () => window.KVH_NG;

  // loại cảnh báo (nhãn engine -> nhóm); SAI = nhóm tính vào tỷ lệ nhả sai
  const LOAI = [
    ['kho', '⚠ Tại kho', 'Trả check bấm ngay tại kho trong khi khách ở nơi khác'],
    ['xa', '⚠ Xa khách', 'Điểm trả check cách vị trí khách hơn 0,5 km (km ước tính)'],
    ['khac', '⚠ Khác địa chỉ', 'Địa điểm trả check khác đường / khác phường với địa chỉ khách'],
    ['lech', '⚠ Lệch số nhà', 'Cùng đường nhưng số nhà lệch nhiều'],
    ['guixe', 'Gửi xe', 'Trả check ở điểm gửi xe đi tỉnh / chành xe — không tính là sai'],
    ['ro', '? Chưa đối chiếu', 'Địa điểm trả check chỉ có phường / thành phố, không so được — không tính vào tỷ lệ'],
    ['khop', '✓ Khớp', 'Địa điểm trả check khớp địa chỉ khách'],
    ['cho', 'Đang chờ tính', 'Hệ thống chưa tính cảnh báo cho dòng này — không tính vào tỷ lệ'],
  ];
  const TEN = Object.fromEntries(LOAI.map(l => [l[0], l[1]]));
  const SAI = new Set(['kho', 'xa', 'khac', 'lech']);
  const MUC = { '⚠ Trả check tại kho': 'kho', '⚠ Trả check xa khách': 'xa', '⚠ Khác địa chỉ': 'khac', '⚠ Lệch số nhà': 'lech', 'Gửi xe đi tỉnh': 'guixe', 'Gửi xe/chành': 'guixe', '? Không đối chiếu được': 'ro' };

  let rows = [], ky = null, fileName = null, loadedFor = null, loading = false;
  let canhBao = null, gcKhach = {}, cfg = null;
  let curDay;                 // null = cả tháng; undefined = chưa chọn (lần đầu mở: ngày mới nhất)
  let wbCache = { name: null, data: null };

  const cbOf = r => (canhBao && canhBao.dong ? canhBao.dong[r.key.replace(/#\d+$/, '')] : undefined);
  function loaiOf(v) {
    if (v === undefined) return 'cho';
    if (v === '' || !Array.isArray(v) || !v[0]) return 'khop';
    return MUC[v[0]] || (String(v[0]).startsWith('⚠') ? 'khac' : String(v[0]).startsWith('?') ? 'ro' : 'guixe');
  }
  const ghiChuOf = r => (gcKhach[N().fold(r.khach)] || {}).ghiChu || '';
  // km thực: chị ghi trong Ghi chú (theo khách) > hệ thống ước tính cho dòng trả check xa khách (+ sai số = phần chắc chắn)
  function kmThucOf(r) {
    const g = N().kmTrongGhiChu(ghiChuOf(r));
    if (g !== null) return { kmThuc: g, kmTinh: g, ghiChu: true };
    const v = cbOf(r);
    const x = Array.isArray(v) ? v[4] : null;
    if (x && x.kmThuc !== undefined && x.kmThuc !== null) return { kmThuc: x.kmThuc, saiSo: x.saiSo || 0, kmTinh: Math.round((x.kmThuc + (x.saiSo || 0)) * 100) / 100, nguon: x.nguon };
    return null;
  }

  // ------------------------------------------------------------ đọc file tháng -> mọi lần trả check có mã đơn
  function buildAll(raw, kyMonth) {
    const { colsOf, toSec, dayOf, fullOf, fold, mocSec } = N();
    const c = colsOf(raw[0]);
    if (c.tra < 0 || c.don < 0 || c.giao < 0) throw new Error('không thấy đủ cột Thời gian trả Check / Mã các đơn hàng / Người giao hàng');
    const t1 = mocSec((cfg || {}).mocThuong || N().DEF_CFG.mocThuong), t7 = mocSec((cfg || {}).mocThu7 || N().DEF_CFG.mocThu7);
    const cell = (r, i) => (i >= 0 && r[i] !== null && r[i] !== undefined ? String(r[i]).trim() : '');
    const seen = new Map(), out = [];
    for (let i = 1; i < raw.length; i++) {
      const r = raw[i];
      if (!r) continue;
      const tra = toSec(r[c.tra]);
      if (tra === null) continue;
      const day = dayOf(tra);
      if (day.slice(0, 7) !== kyMonth) continue;
      const maDon = cell(r, c.don);
      if (!maDon) continue;
      let key = `${cell(r, c.kien)}|${fullOf(tra)}`;
      const n = (seen.get(key) || 0) + 1; seen.set(key, n);
      if (n > 1) key += '#' + n;
      const wd = new Date(tra * 1000).getUTCDay();
      out.push({
        key, tra, nhan: toSec(r[c.nhan]), day, maDon, giao: cell(r, c.giao), xe: cell(r, c.xe), tt: cell(r, c.tt),
        khach: cell(r, c.nhanHang) || cell(r, c.kh), diaChi: cell(r, c.diaChi), diaTra: cell(r, c.traCk), diaNhan: cell(r, c.nhanCk),
        km: Number(r[c.km]) || 0, sauMoc: ((tra % 86400) + 86400) % 86400 > (wd === 6 ? t7 : t1),
      });
    }
    out.sort((a, b) => a.tra - b.tra);
    // trả check dồn: cùng người giao, ≥ 3 khách khác nhau trong ±3 phút (giống bảng Ngoài giờ)
    const byGiao = new Map();
    out.forEach(x => { const k = fold(x.giao); if (!byGiao.has(k)) byGiao.set(k, []); byGiao.get(k).push(x); });
    byGiao.forEach(list => {
      let lo = 0, hi = 0;
      list.forEach(x => {
        while (list[lo].tra < x.tra - 180) lo++;
        while (hi < list.length && list[hi].tra <= x.tra + 180) hi++;
        const ks = new Set(); for (let j = lo; j < hi; j++) ks.add(fold(list[j].khach));
        x.don3 = ks.size >= 3 ? ks.size : 0;
      });
    });
    return out;
  }
  function danhGia() {
    rows.forEach(r => {
      r.loai = loaiOf(cbOf(r));
      const t = kmThucOf(r);
      r.kmT = t;
      r.lech = t && t.kmTinh < r.km ? Math.round((r.km - t.kmTinh) * 100) / 100 : 0;
    });
  }

  function fillFiles() {
    const sel = $('ctFile'), cur = sel.value, files = B().files || [];
    sel.innerHTML = files.map(f => `<option value="${N().esc(f.name)}">${N().esc(f.name)}${f.name === B().latestName ? ' (đang dùng)' : ''}</option>`).join('');
    sel.value = files.some(f => f.name === cur) ? cur : (B().latestName || '');
  }
  async function load(name, force) {
    if (!B() || !B().connected || !N() || loading) return;
    name = name || $('ctFile').value || B().latestName;
    if (!name) { $('ctInfo').textContent = 'Chưa có file nào trên hệ thống.'; return; }
    if (!force && loadedFor === name) return;
    loading = true;
    $('ctInfo').textContent = 'Đang đọc file…';
    try {
      const { getJson, guessKy, colsOf, CFG_PATH, GC_PATH } = N();
      const [wbr, c, g] = await Promise.all([
        !force && wbCache.name === name ? wbCache.data : N().readWorkbook(name),
        getJson(CFG_PATH).catch(() => ({ data: null })), getJson(GC_PATH).catch(() => ({ data: null })),
      ]);
      wbCache = { name, data: wbr };
      cfg = c.data; gcKhach = g.data || {};
      ky = wbr.ky || guessKy(wbr.rows, colsOf(wbr.rows[0]));
      if (!ky) throw new Error('không xác định được tháng của file');
      try { canhBao = await (await B().getRaw(`data/canh-bao-nha-don/ca-ngay/${ky}.json`)).json(); }
      catch (e) { if (e.status === 404) canhBao = null; else throw e; }
      rows = buildAll(wbr.rows, ky);
      danhGia();
      loadedFor = name; fileName = name;
      if (curDay && curDay.slice(0, 7) !== ky) curDay = undefined;
      if (curDay === undefined || (curDay && !rows.some(r => r.day === curDay))) curDay = rows.length ? rows[rows.length - 1].day : null;
      fillNv();
      render();
    } catch (e) {
      loadedFor = null;
      $('ctInfo').textContent = 'Không đọc được: ' + e.message;
    }
    loading = false;
  }

  // ------------------------------------------------------------ tổng hợp
  function tongHop(list) {
    const by = new Map();
    list.forEach(r => {
      if (!by.has(r.giao)) by.set(r.giao, { giao: r.giao, n: 0, kmLech: 0, nLech: 0, don3: 0, ...Object.fromEntries(LOAI.map(l => [l[0], 0])) });
      const o = by.get(r.giao);
      o.n++; o[r.loai]++;
      if (r.lech) { o.kmLech += r.lech; o.nLech++; }
      if (r.don3) o.don3++;
    });
    return [...by.values()].map(tinhTyLe);
  }
  function tinhTyLe(o) {
    o.sai = [...SAI].reduce((s, k) => s + (o[k] || 0), 0);
    o.mau = (o.n || 0) - (o.ro || 0) - (o.cho || 0);
    o.tyLe = o.mau ? o.sai / o.mau : null;
    // tỷ lệ lệch km = chỉ các lần đã đo được km (xa khách > 0,5 km ngoài sai số, trả check tại kho) — chắc chắn hơn
    o.saiKm = (o.xa || 0) + (o.kho || 0);
    o.tyLeKm = o.mau ? o.saiKm / o.mau : null;
    return o;
  }
  // cộng dồn các nhân viên -> 1 dòng "cả nhóm"
  const cong = list => tinhTyLe(list.reduce((a, o) => { Object.keys(o).forEach(k => { if (typeof o[k] === 'number') a[k] = (a[k] || 0) + o[k]; }); return a; }, {}));
  const pct = x => (x === null || x === undefined ? '—' : (Math.round(x * 1000) / 10).toString().replace('.', ',') + '%');
  const kmTxt = n => (Math.round(n * 10) / 10).toString().replace('.', ',');
  const scopeRows = () => (curDay ? rows.filter(r => r.day === curDay) : rows);

  // ------------------------------------------------------------ hiển thị
  function render() {
    const { vnDay, vnDM, thuOf } = N();
    const [y, m] = ky.split('-');
    const maxDay = rows.length ? rows[rows.length - 1].day : null;
    const cho = rows.filter(r => r.loai === 'cho').length;
    $('ctInfo').innerHTML = `Tháng ${+m}/${y} · dữ liệu đến ${maxDay ? vnDay(maxDay) : '—'}${canhBao ? ` · cảnh báo tính lúc ${N().esc(canhBao.luc || '')}` : ' · <b style="color:#9b1c1c">hệ thống chưa tính cảnh báo cả ngày cho tháng này — chờ lần tính lại sau</b>'}${cho && canhBao ? ` · ${cho} dòng đang chờ tính` : ''}`;
    const days = [...new Set(rows.map(r => r.day))].sort();
    const thang = tongHop(rows);
    const sThang = cong(thang);
    $('ctDays').innerHTML = `<button type="button" class="ng-day${curDay ? '' : ' cur'}" data-day="" title="Cả tháng: ${sThang.sai} lần ⚠ / ${sThang.mau} lần đối chiếu được">Cả tháng<small>⚠ ${pct(sThang.tyLe)}</small></button>` + days.map(d => {
      const s = cong(tongHop(rows.filter(r => r.day === d)));
      return `<button type="button" class="ng-day${d === curDay ? ' cur' : ''}" data-day="${d}" title="${s.sai} lần ⚠ / ${s.mau} lần đối chiếu được (${s.n} lần trả check)">${vnDM(d)}<small>${thuOf(d)} · ⚠ ${s.sai}/${s.n}</small></button>`;
    }).join('');
    const list = scopeRows();
    const tong = tongHop(list);
    const sTong = cong(tong);
    const pham = curDay ? `ngày ${vnDay(curDay)} (${thuOf(curDay)})` : `cả tháng ${+m}/${y}`;
    $('ctTiles').innerHTML = [
      ['Lần trả check · ' + (curDay ? vnDM(curDay) : 'cả tháng'), sTong.n || 0],
      ['Có cảnh báo ⚠', `${sTong.sai || 0} · ${pct(sTong.tyLe)}`],
      ['Lệch km (xa khách + tại kho)', `${sTong.saiKm || 0} · ${pct(sTong.tyLeKm)}`],
      ['Km lệch (phần chắc chắn)', `${kmTxt(sTong.kmLech || 0)} km`],
    ].map(([a, b]) => `<div class="tile"><div class="tile-label">${a}</div><div class="tile-value">${b}</div></div>`).join('');
    renderSum(tong, sTong, thang, pham);
    renderDet(list, pham);
  }
  function renderSum(tong, sTong, thang, pham) {
    const esc = N().esc;
    const byThang = new Map(thang.map(o => [o.giao, o]));
    const nv = $('ctNv').value;
    $('ctSumTitle').innerHTML = `<span class="step-no">%</span> Tỷ lệ nhả sai theo nhân viên — ${pham}`;
    const cotThang = !!curDay;
    $('ctSumHead').innerHTML = `<th>Người giao</th><th>Lần trả check</th><th title="${LOAI[6][2]}">✓ Khớp</th><th title="${LOAI[4][2]}">Gửi xe</th><th title="${LOAI[2][2]}">⚠ Khác địa chỉ</th><th title="${LOAI[3][2]}">⚠ Lệch số nhà</th><th title="${LOAI[1][2]}">⚠ Xa khách</th><th title="${LOAI[0][2]}">⚠ Tại kho</th><th title="${LOAI[5][2]}">? Chưa đối chiếu</th><th title="Số lần ⚠ (mọi loại) / số lần đối chiếu được">Tỷ lệ ⚠</th><th title="Chỉ các lần đã đo được km: ⚠ Xa khách + ⚠ Tại kho / số lần đối chiếu được — chắc chắn hơn Tỷ lệ ⚠ (dòng Khác địa chỉ chỉ so tên đường)">Tỷ lệ lệch km</th><th title="Tổng km phần mềm ghi dư so với km thực (chỉ phần chắc chắn: km ước tính + sai số, hoặc km chị ghi trong Ghi chú)">Km lệch</th><th title="Cùng người, ≥ 3 khách khác nhau trong ±3 phút">Trả check dồn</th>${cotThang ? '<th>Cả tháng: ⚠ · lệch km</th>' : ''}`;
    const sorted = tong.slice().sort((a, b) => (b.sai - a.sai) || ((b.tyLe || 0) - (a.tyLe || 0)) || a.giao.localeCompare(b.giao));
    const bar = (x, cls) => x === null ? '—' : `<span class="ct-bar${cls ? ' ' + cls : ''}" title="${pct(x)}"><i style="width:${Math.min(100, Math.round(x * 100))}%"></i></span>${pct(x)}`;
    const so = (o, k) => o[k] ? `<a href="#" class="ct-so" data-nv="${esc(o.giao)}" data-loai="${k}">${o[k]}</a>` : '<span class="ct-0">0</span>';
    $('ctSum').innerHTML = sorted.map(o => {
      const t = byThang.get(o.giao);
      return `<tr class="${o.giao === nv ? 'ct-chon' : ''}"><td><a href="#" class="ct-ten" data-nv="${esc(o.giao)}">${esc(o.giao)}</a></td><td>${o.n}</td><td>${o.khop}</td><td>${o.guixe}</td><td>${so(o, 'khac')}</td><td>${so(o, 'lech')}</td><td>${so(o, 'xa')}</td><td>${so(o, 'kho')}</td><td>${o.ro + o.cho}</td><td class="ct-tl">${bar(o.tyLe)}</td><td class="ct-tl">${bar(o.tyLeKm, 'km')}</td><td>${o.kmLech ? kmTxt(o.kmLech) + ` <span class="ng-tra">${o.nLech} lần</span>` : ''}</td><td>${o.don3 || ''}</td>${cotThang ? `<td class="ct-tl">${t ? `${pct(t.tyLe)} · ${pct(t.tyLeKm)}` : '—'}</td>` : ''}</tr>`;
    }).join('') || `<tr><td colspan="14" class="note" style="text-align:center;padding:18px">Không có lần trả check nào</td></tr>`;
    $('ctSumFoot').innerHTML = `<td style="text-align:left">Cả nhóm</td><td>${sTong.n || 0}</td><td>${sTong.khop || 0}</td><td>${sTong.guixe || 0}</td><td>${sTong.khac || 0}</td><td>${sTong.lech || 0}</td><td>${sTong.xa || 0}</td><td>${sTong.kho || 0}</td><td>${(sTong.ro || 0) + (sTong.cho || 0)}</td><td class="ct-tl">${pct(sTong.tyLe)}</td><td class="ct-tl">${pct(sTong.tyLeKm)}</td><td>${sTong.kmLech ? kmTxt(sTong.kmLech) : ''}</td><td>${sTong.don3 || ''}</td>${cotThang ? '<td></td>' : ''}`;
  }
  function locRows(list) {
    const nv = $('ctNv').value, loai = $('ctLoai').value, tim = N().fold($('ctTim').value);
    return list.filter(r => (!nv || r.giao === nv)
      && (!loai || (loai === 'sai' ? SAI.has(r.loai) : loai === 'lech-km' ? r.lech > 0 : r.loai === loai))
      && (!tim || N().fold(`${r.maDon} ${r.khach} ${r.diaChi} ${r.diaTra}`).includes(tim)));
  }
  function cbCell(r) {
    const { esc, km1 } = N();
    const tra = r.diaTra ? `<span class="ng-tra">Trả check: ${esc(r.diaTra)}</span>` : '';
    const v = cbOf(r);
    if (v === undefined) return `<span class="ng-cb cho" title="${canhBao ? 'Dòng này có sau lần hệ thống tính gần nhất' : 'Hệ thống chưa tính cảnh báo cả ngày cho tháng này'} — chờ lần tính lại sau">Đang chờ tính</span>${tra}`;
    if (v === '') return `<span class="ng-cb ok" title="Địa điểm trả check khớp địa chỉ khách">✓ Khớp</span>${tra}`;
    const [muc, chiTiet, soKm, saiSo] = v;
    const k = soKm === null || soKm === undefined ? '' : ` · ${saiSo ? '≈' : ''}${km1(soKm)} km`;
    if (!muc) return `<span class="ng-cb ok" title="${esc(chiTiet || 'Khớp')}">✓ Khớp${k}</span>${tra}`;
    const cls = muc.startsWith('⚠') ? 'do' : muc.startsWith('?') ? 'vang' : 'xanh';
    return `<span class="ng-cb ${cls}" title="${esc(chiTiet || muc)}">${esc(muc)}${k}</span>${tra}`;
  }
  function kmThucCell(r) {
    const { esc, km1 } = N();
    const t = r.kmT;
    if (!t) {
      const v = cbOf(r);
      return Array.isArray(v) && v[4] && v[4].khong ? `<span class="ng-tra" title="${esc(v[4].khong)}">chưa ước tính được</span>` : '';
    }
    if (t.ghiChu) return `<span title="Km thực chị ghi trong Ghi chú của khách này">${km1(t.kmThuc)}</span><span class="ng-tra">ghi chú</span>`;
    return `<span title="Đường chim bay từ điểm nhận check (${esc(r.diaNhan || '—')}; lấy theo ${esc(t.nguon || '')}) đến vị trí khách">≈ ${km1(t.kmThuc)}</span><span class="ng-tra">± ${km1(t.saiSo)}</span>`;
  }
  const LIMIT = 1500;
  function renderDet(list, pham) {
    const { esc, km1, hm, vnDM, dayOf } = N();
    const nv = $('ctNv').value, loc = locRows(list);
    $('ctDetTitle').innerHTML = `<span class="step-no">≡</span> Chi tiết từng lần trả check — ${nv ? esc(nv) + ', ' : ''}${pham}`;
    const order = loc.slice().sort((a, b) => a.giao.localeCompare(b.giao) || a.tra - b.tra);
    const hien = order.slice(0, LIMIT);
    $('ctBody').innerHTML = hien.map(r => {
      const tags = [];
      if (r.sauMoc) tags.push('<span class="ng-tag">Ngoài giờ</span>');
      if (r.don3) tags.push(`<span class="ng-tag warn">Trả check dồn ${r.don3} khách / 3 phút</span>`);
      if (r.nhan !== null && r.nhan !== undefined && dayOf(r.nhan) !== r.day) tags.push(`<span class="ng-tag">Nhận check ${vnDM(dayOf(r.nhan))}</span>`);
      const gc = ghiChuOf(r);
      return `<tr class="${SAI.has(r.loai) ? 'ct-sai' : ''}">
        <td>${curDay ? '' : `<span class="ng-tra">${vnDM(r.day)}</span>`}${hm(r.tra)}</td><td>${esc(r.giao)}</td>
        <td>${r.maDon.split(/\s*,\s*/).map(esc).join('<br>')}</td><td>${esc(r.khach)}</td><td>${esc(r.diaChi)}</td><td>${cbCell(r)}</td>
        <td>${km1(r.km)}</td><td>${kmThucCell(r)}</td><td>${r.lech ? `<span class="ng-tru" title="Km phần mềm ${km1(r.km)} − km thực (phần chắc chắn) ${km1(r.kmT.kmTinh)}">−${km1(r.lech)}</span>` : ''}</td>
        <td>${esc(r.xe)}</td><td>${esc(r.tt)}</td><td>${tags.join(' ')}</td><td class="ct-gc">${esc(gc)}</td></tr>`;
    }).join('') || '<tr><td colspan="13" class="note" style="text-align:center;padding:18px">Không có dòng nào</td></tr>';
    const sai = loc.filter(r => SAI.has(r.loai)).length;
    $('ctFoot').innerHTML = `<td colspan="13" style="text-align:left">${loc.length} lần trả check · ⚠ ${sai}${loc.length > LIMIT ? ` · đang hiện ${LIMIT} dòng đầu — chọn nhân viên hoặc loại cảnh báo để thu hẹp (file Excel tải về có đủ)` : ''}</td>`;
  }
  function fillNv() {
    const sel = $('ctNv'), cur = sel.value;
    const ten = [...new Set(rows.map(r => r.giao).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    sel.innerHTML = '<option value="">Tất cả nhân viên</option>' + ten.map(t => `<option value="${N().esc(t)}">${N().esc(t)}</option>`).join('');
    sel.value = ten.includes(cur) ? cur : '';
  }

  // ------------------------------------------------------------ xuất Excel (tổng hợp + chi tiết đang lọc)
  function xuat() {
    const XL = window.XLSX;
    if (!XL || !rows.length) return;
    const { km1, hm, vnDay, vnDM, nowText } = N();
    const [y, m] = ky.split('-');
    const bd = { top: { style: 'thin', color: { rgb: 'BFBFBF' } }, bottom: { style: 'thin', color: { rgb: 'BFBFBF' } }, left: { style: 'thin', color: { rgb: 'BFBFBF' } }, right: { style: 'thin', color: { rgb: 'BFBFBF' } } };
    const H = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1F3864' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bd };
    const D = { border: bd, alignment: { vertical: 'top', wrapText: true } };
    const RED = { border: bd, alignment: { vertical: 'top', wrapText: true }, fill: { fgColor: { rgb: 'FDE9E9' } } };
    const sheet = (title, sub, head, data, widths, styleOf) => {
      const aoa = [[title], [sub], [], head, ...data];
      const ws = XL.utils.aoa_to_sheet(aoa);
      ws.A1.s = { font: { bold: true, sz: 14 } };
      ws.A2.s = { font: { italic: true, color: { rgb: '666666' } } };
      head.forEach((_, c) => { ws[XL.utils.encode_cell({ r: 3, c })].s = H; });
      data.forEach((row, i) => row.forEach((_, c) => { const a = XL.utils.encode_cell({ r: 4 + i, c }); if (ws[a]) ws[a].s = styleOf ? styleOf(i) : D; }));
      ws['!cols'] = widths.map(w => ({ wch: w }));
      ws['!autofilter'] = { ref: XL.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: 3 + data.length, c: head.length - 1 } }) };
      return ws;
    };
    const pham = curDay ? `ngày ${vnDay(curDay)}` : `tháng ${+m}/${y}`;
    const sub = `Từ file ${fileName} · ${pham} · xuất lúc ${nowText()} · Tỷ lệ ⚠ = số lần ⚠ / số lần đối chiếu được (không tính "? Chưa đối chiếu", "Đang chờ tính")`;
    const tong = tongHop(scopeRows()).sort((a, b) => (b.sai - a.sai) || a.giao.localeCompare(b.giao));
    const r1 = v => (v === null ? '' : Math.round(v * 1000) / 1000);
    const sum = sheet(`TỶ LỆ NHẢ SAI THEO NHÂN VIÊN — ${pham.toUpperCase()}`, sub,
      ['Người giao', 'Lần trả check', '✓ Khớp', 'Gửi xe', '⚠ Khác địa chỉ', '⚠ Lệch số nhà', '⚠ Xa khách', '⚠ Tại kho', '? Chưa đối chiếu / chờ tính', 'Số lần ⚠', 'Tỷ lệ ⚠', 'Tỷ lệ lệch km (xa khách + tại kho)', 'Km lệch', 'Trả check dồn'],
      tong.map(o => [o.giao, o.n, o.khop, o.guixe, o.khac, o.lech, o.xa, o.kho, o.ro + o.cho, o.sai, r1(o.tyLe), r1(o.tyLeKm), Math.round(o.kmLech * 100) / 100, o.don3]),
      [26, 10, 9, 9, 11, 11, 11, 10, 14, 9, 9, 14, 9, 10]);
    tong.forEach((_, i) => [10, 11].forEach(c => { const a = XL.utils.encode_cell({ r: 4 + i, c }); if (sum[a]) { sum[a].z = '0.0%'; sum[a].s = Object.assign({}, D, { numFmt: '0.0%' }); } }));
    const loc = locRows(scopeRows()).sort((a, b) => a.giao.localeCompare(b.giao) || a.tra - b.tra);
    const det = sheet(`CHI TIẾT TỪNG LẦN TRẢ CHECK — ${pham.toUpperCase()}`, sub + ($('ctNv').value ? ` · nhân viên: ${$('ctNv').value}` : '') + ($('ctLoai').value ? ` · lọc: ${$('ctLoai').selectedOptions[0].text}` : ''),
      ['Ngày', 'Giờ trả check', 'Người giao', 'Mã đơn', 'Khách hàng', 'Địa điểm giao (địa chỉ khách)', 'Địa điểm trả check', 'Cảnh báo nhả đơn', 'Chi tiết cảnh báo', 'Km (phần mềm)', 'Km thực', 'Km lệch', 'Phương tiện', 'Trạng thái', 'Lưu ý', 'Ghi chú (theo khách)'],
      loc.map(r => {
        const v = cbOf(r);
        const t = r.kmT;
        return [vnDM(r.day), hm(r.tra), r.giao, r.maDon, r.khach, r.diaChi, r.diaTra, TEN[r.loai], Array.isArray(v) ? (v[1] || '') : '',
          r.km, t ? (t.ghiChu ? `${km1(t.kmThuc)} (ghi chú)` : `≈ ${km1(t.kmThuc)} ± ${km1(t.saiSo)}`) : '', r.lech || '', r.xe, r.tt,
          [r.sauMoc ? 'Ngoài giờ' : '', r.don3 ? `Trả check dồn ${r.don3} khách / 3 phút` : ''].filter(Boolean).join('; '), ghiChuOf(r)];
      }),
      [7, 8, 22, 18, 30, 40, 40, 16, 50, 9, 14, 8, 10, 12, 22, 30], i => (SAI.has(loc[i].loai) ? RED : D));
    const wb = XL.utils.book_new();
    XL.utils.book_append_sheet(wb, sum, 'Tỷ lệ theo NV');
    XL.utils.book_append_sheet(wb, det, 'Chi tiết');
    const out = XL.write(wb, { bookType: 'xlsx', type: 'array' });
    B().saveBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `Chi tiết giao hàng ${curDay ? vnDay(curDay).replace(/\//g, '.') : `T${+m}.${y}`}${$('ctNv').value ? ' - ' + $('ctNv').value : ''}.xlsx`);
  }

  // ------------------------------------------------------------ sự kiện
  $('ctFile').addEventListener('change', () => load($('ctFile').value));
  $('ctReload').addEventListener('click', () => load($('ctFile').value, true));
  $('ctDays').addEventListener('click', e => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    curDay = b.dataset.day || null;
    render();
  });
  const chonNv = (nv, loai) => {
    $('ctNv').value = nv;
    if (loai !== undefined) $('ctLoai').value = loai;
    render();
    $('ctDetCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('ctSum').addEventListener('click', e => {
    const a = e.target.closest('[data-nv]');
    if (!a) return;
    e.preventDefault();
    chonNv(a.dataset.nv, a.dataset.loai);
  });
  ['ctNv', 'ctLoai'].forEach(id => $(id).addEventListener('change', render));
  let timTimer = null;
  $('ctTim').addEventListener('input', () => { clearTimeout(timTimer); timTimer = setTimeout(render, 250); });
  $('ctXuat').addEventListener('click', xuat);
  document.addEventListener('kvh:chi-tiet-ngay', () => { fillFiles(); load($('ctFile').value); });
  document.addEventListener('kvh:data-changed', () => { loadedFor = null; wbCache = { name: null, data: null }; });
})();
