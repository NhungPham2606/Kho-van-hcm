// Mật khẩu người xem (quản lý): một token CHỈ ĐỌC của kho dữ liệu được mã hóa bằng mật khẩu
// (PBKDF2-SHA256 600.000 vòng + AES-GCM, chạy ngay trong trình duyệt) và để ở assets/nguoi-xem.json
// của trang. Nhập đúng mật khẩu -> giải mã ra token -> kết nối ở chế độ chỉ xem (app.js).
// Không có mật khẩu thì file chỉ là chuỗi đã mã hóa. Token chỉ đọc nên dù lộ cũng không sửa được dữ liệu;
// thu hồi bằng cách xóa token đó trên GitHub.
(function () {
  'use strict';
  const B = window.KVH_BCGH;
  if (!B) return;
  const $ = id => document.getElementById(id);
  const FILE = '../assets/nguoi-xem.json';
  const TRANG = { owner: 'NhungPham2606', repo: 'Kho-van-hcm', path: 'assets/nguoi-xem.json' };
  const VONG = 600000, MIN_PASS = 10;
  const te = new TextEncoder(), td = new TextDecoder();
  const b64 = u => { let s = ''; u.forEach(x => { s += String.fromCharCode(x); }); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function khoa(pass, salt, vong) {
    const goc = await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: vong, hash: 'SHA-256' }, goc,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function maHoa(tok, pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await khoa(pass, salt, VONG), te.encode(tok)));
    return { v: 1, kdf: 'PBKDF2-SHA256', vong: VONG, salt: b64(salt), iv: b64(iv), ct: b64(ct), tao: new Date().toISOString().slice(0, 10) };
  }
  async function giaiMa(f, pass) {
    const k = await khoa(pass, unb64(f.salt), f.vong);
    return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, k, unb64(f.ct)));
  }

  // ------------------------------------------------------------ người xem nhập mật khẩu
  async function xem() {
    const pass = $('upPass').value, msg = $('upPassMsg');
    if (!pass) return;
    $('upPassBtn').disabled = true;
    msg.textContent = 'Đang kiểm tra…';
    try {
      let f;
      try {
        const r = await fetch(`${FILE}?t=${Date.now()}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        f = await r.json();
      } catch (e) { msg.textContent = 'Trang chưa cài mật khẩu người xem — liên hệ Kho vận.'; return; }
      let tok;
      try { tok = await giaiMa(f, pass); } catch (e) { msg.textContent = 'Mật khẩu không đúng.'; return; }
      const ok = await B.connect(tok, e => {
        msg.textContent = e.status === 401 ? 'Mật khẩu đúng nhưng quyền xem đã hết hạn — liên hệ Kho vận để cấp lại.'
          : 'Không kết nối được: ' + e.message;
      });
      if (ok) { $('upPass').value = ''; msg.textContent = ''; }
    } finally { $('upPassBtn').disabled = false; }
  }
  $('upPassBtn').addEventListener('click', xem);
  $('upPass').addEventListener('keydown', e => { if (e.key === 'Enter') xem(); });

  // ------------------------------------------------------------ quản trị tạo mật khẩu
  // Đưa thẳng file lên trang nếu token quản trị có quyền kho trang; không thì trả false (tải file về).
  async function dangLen(json) {
    let t = ''; try { t = localStorage.getItem('kvh-gh-token') || ''; } catch (e) {}
    if (!t) return false;
    const url = `https://api.github.com/repos/${TRANG.owner}/${TRANG.repo}/contents/${TRANG.path}`;
    const h = { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json' };
    try {
      let sha;
      const g = await fetch(url, { headers: h });
      if (g.ok) sha = (await g.json()).sha;
      else if (g.status !== 404) return false;
      const p = await fetch(url, { method: 'PUT', headers: h, body: JSON.stringify({
        message: 'Cap nhat mat khau nguoi xem (tu web)', content: B.toBase64(te.encode(json)), ...(sha ? { sha } : {}) }) });
      return p.ok;
    } catch (e) { return false; }
  }

  async function tao() {
    const tok = $('nxToken').value.trim(), p1 = $('nxPass').value, p2 = $('nxPass2').value, msg = $('nxMsg');
    if (!/^github_pat_/.test(tok)) { msg.textContent = 'Dán token chỉ đọc vừa tạo (bắt đầu bằng github_pat_).'; return; }
    if (p1.length < MIN_PASS) { msg.textContent = `Mật khẩu cần ít nhất ${MIN_PASS} ký tự — nên là một câu dễ nhớ gồm 3–4 từ.`; return; }
    if (p1 !== p2) { msg.textContent = 'Hai lần nhập mật khẩu không giống nhau.'; return; }
    $('nxTao').disabled = true;
    msg.textContent = 'Đang kiểm tra token…';
    try {
      let repo;
      try {
        const r = await fetch(`https://api.github.com/repos/${B.OWNER}/${B.REPO}`,
          { headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json' } });
        if (!r.ok) { const e = new Error(String(r.status)); e.status = r.status; throw e; }
        repo = await r.json();
      } catch (e) {
        msg.textContent = e.status === 401 ? 'Token không đúng hoặc đã hết hạn.'
          : e.status === 404 ? `Token chưa được chọn kho ${B.REPO} (mục Repository access).`
          : 'Không kiểm tra được token: ' + e.message;
        return;
      }
      // repo.permissions = quyen cua TAI KHOAN, khong phai token -> thu ghi that (sha gia, khong tao gi):
      // token chi doc bi 403/404; token ghi duoc bi 422 (sha khong ton tai).
      const thu = await fetch(`https://api.github.com/repos/${B.OWNER}/${B.REPO}/git/refs`, {
        method: 'POST', headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'refs/heads/kvh-thu-quyen-ghi', sha: '0'.repeat(40) }) });
      if (!(thu.status === 403 || thu.status === 404)) {
        msg.textContent = 'Token này có quyền GHI. Hãy tạo token riêng với Contents = Read-only để quản lý chỉ xem được, không sửa được.';
        return;
      }
      msg.textContent = 'Đang mã hóa…';
      const f = await maHoa(tok, p1);
      if (await giaiMa(f, p1) !== tok) throw new Error('mã hóa không khớp');
      const json = JSON.stringify(f, null, 2) + '\n';
      $('nxToken').value = $('nxPass').value = $('nxPass2').value = '';
      if (await dangLen(json)) {
        msg.textContent = 'Đã cài mật khẩu người xem. Khoảng 2 phút nữa quản lý dùng được: mở trang này, mục Cập nhật dữ liệu, ô "Quản lý xem báo cáo".';
      } else {
        B.saveBlob(new Blob([json], { type: 'application/json' }), 'nguoi-xem.json');
        msg.textContent = 'Đã tạo file nguoi-xem.json (đã mã hóa) trong thư mục Tải xuống. Cần đưa file này vào thư mục assets của trang Kho-van-hcm thì mật khẩu mới có hiệu lực.';
      }
    } catch (e) {
      msg.textContent = 'Không tạo được: ' + e.message;
    } finally { $('nxTao').disabled = false; }
  }
  $('nxTao').addEventListener('click', tao);
})();
