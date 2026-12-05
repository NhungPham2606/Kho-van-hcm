// Dung menu trai tu KVH_MENU (assets/flows.js) cho moi trang.
(function () {
  const base = document.documentElement.dataset.base || '';
  const ICONS = window.KVH_ICONS || {};
  const MENU = window.KVH_MENU || [];
  const aside = document.getElementById('sidebar');
  if (!aside) return;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const svg = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  const chev = '<svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  const norm = p => p.replace(/index\.html$/, '');
  const url = href => new URL(base + href, location.href);
  let openGroups = {};
  try { openGroups = JSON.parse(localStorage.getItem('kvh-open') || '{}'); } catch (e) {}

  function render() {
    const here = norm(location.pathname);
    const hash = location.hash;
    let html = `
      <a class="sb-logo" href="${base || './'}">
        <span class="sb-brand"><img src="${base}assets/logo.svg?v=2" alt="CPC1HN"></span>
        <span class="sb-logo-text">Kho Vận CN.HCM</span>
      </a><div class="sb-section">Menu chính</div><ul class="sb-menu">`;
    MENU.forEach((g, gi) => {
      if (!g.muc) {
        const active = norm(url(g.href).pathname) === here;
        html += `<li><a class="sb-item${active ? ' active' : ''}" href="${(base + (g.href || '')) || './'}">${svg(g.icon)}${esc(g.ten)}</a></li>`;
        return;
      }
      let groupActive = false;
      const items = g.muc.map((m, mi) => {
        const u = url(m.href);
        const samePage = norm(u.pathname) === here;
        const active = samePage && (u.hash === hash || (!hash && mi === 0));
        if (samePage) groupActive = true;
        return `<li><a class="sb-child${active ? ' active' : ''}" href="${base}${m.href}">${esc(m.ten)}</a></li>`;
      }).join('');
      const open = groupActive || openGroups[g.ten];
      html += `<li class="sb-group${open ? ' open' : ''}" data-g="${esc(g.ten)}">
        <button class="sb-item sb-toggle${groupActive ? ' active' : ''}" type="button" aria-expanded="${open ? 'true' : 'false'}">${svg(g.icon)}${esc(g.ten)}${chev}</button>
        <ul class="sb-children">${items}</ul></li>`;
    });
    html += `</ul><div class="sb-foot">CPC1HN · Chi nhánh HCM</div>`;
    aside.innerHTML = html;
    aside.querySelectorAll('.sb-toggle').forEach(btn => btn.addEventListener('click', () => {
      const li = btn.parentElement;
      const open = !li.classList.contains('open');
      li.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open);
      openGroups[li.dataset.g] = open;
      try { localStorage.setItem('kvh-open', JSON.stringify(openGroups)); } catch (e) {}
    }));
    aside.querySelectorAll('a').forEach(a => a.addEventListener('click', () => document.body.classList.remove('sb-open')));
  }
  render();
  window.addEventListener('hashchange', render);

  const btn = document.querySelector('.menu-btn');
  if (btn) btn.addEventListener('click', () => document.body.classList.toggle('sb-open'));
  const ov = document.querySelector('.sb-overlay');
  if (ov) ov.addEventListener('click', () => document.body.classList.remove('sb-open'));
})();

// Báo "có bản mới": tab mở lâu (hoặc trình duyệt giữ bản cũ ~10 phút) vẫn chạy code cũ sau khi web được cập nhật.
// So chuỗi ?v= của các file script/css trong trang đang chạy với bản index.html mới nhất trên web.
(function () {
  if (location.protocol === 'file:' || !window.fetch || !window.DOMParser) return;
  const ver = doc => [...doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')]
    .map(n => n.getAttribute('src') || n.getAttribute('href')).filter(s => /[?&]v=/.test(s)).sort().join('|');
  // layout.js chạy giữa lúc trang đang dựng -> chỉ chụp danh sách file khi trang dựng xong (các script phía sau đã có)
  let mine = '', shown = false, last = 0;
  const chup = () => { mine = ver(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', chup); else chup();
  function show() {
    shown = true;
    const b = document.createElement('div');
    b.setAttribute('role', 'status');
    b.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9999;background:#1e3a8a;color:#fff;padding:10px 14px 10px 18px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.25);font-size:14px;line-height:1.4;display:flex;gap:12px;align-items:center;max-width:92vw';
    b.innerHTML = '<span>Trang này vừa có <b>bản cập nhật mới</b> — tải lại để dùng tính năng mới.</span>'
      + '<button type="button" style="background:#fff;color:#1e3a8a;border:0;border-radius:7px;padding:6px 12px;font-weight:600;cursor:pointer;white-space:nowrap">Tải lại trang</button>'
      + '<button type="button" aria-label="Đóng" style="background:transparent;color:#fff;border:0;font-size:18px;cursor:pointer;padding:0 4px">×</button>';
    const [tai, dong] = b.querySelectorAll('button');
    tai.addEventListener('click', () => location.reload());
    dong.addEventListener('click', () => b.remove());
    document.body.appendChild(b);
  }
  async function check() {
    if (!mine || shown || document.hidden || Date.now() - last < 60000) return;
    last = Date.now();
    try {
      const r = await fetch(location.pathname + '?kiem=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const moi = ver(new DOMParser().parseFromString(await r.text(), 'text/html'));
      if (moi && moi !== mine) show();
    } catch (e) { /* mất mạng: bỏ qua */ }
  }
  setTimeout(check, 4000);
  setInterval(check, 5 * 60000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
})();
