// Навигация по сохранённым снимкам тестового стенда.
// Подключается сервером (serve.py) во все страницы reference/ и в screens.html.
// Снимки статичны (Angular не исполняется), поэтому навигация ведёт на снимок
// нужного экрана/состояния формы, а не запускает приложение.
(function () {
  if (window.__refnavLoaded) return;
  window.__refnavLoaded = true;

  var CAT = window.REFNAV;
  if (!CAT) return;

  var Z = 2147483600;
  function url(f) { return '/' + encodeURI(f); }
  function cur() { return decodeURIComponent(location.pathname).replace(/^\//, ''); }
  function byFile(f) { for (var i = 0; i < CAT.screens.length; i++) if (CAT.screens[i].f === f) return CAT.screens[i]; return null; }
  function go(f) { location.href = url(f); }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var style = el('style');
  style.textContent =
    '.refnav-fab{position:fixed;left:14px;bottom:14px;z-index:' + Z + ';background:#673ab7;color:#fff;border:none;border-radius:24px;' +
    'padding:10px 16px;font:600 14px/1 Roboto,Arial,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);display:flex;align-items:center;gap:8px}' +
    '.refnav-fab:hover{background:#7e57c2}' +
    '.refnav-panel{position:fixed;left:14px;bottom:64px;z-index:' + Z + ';width:340px;max-width:calc(100vw - 28px);max-height:70vh;' +
    'background:#fff;color:#212121;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.4);display:none;flex-direction:column;overflow:hidden;font:13px/1.4 Roboto,Arial,sans-serif}' +
    '.refnav-panel.open{display:flex}' +
    '.refnav-head{padding:10px 12px;background:#673ab7;color:#fff;display:flex;align-items:center;gap:8px}' +
    '.refnav-head b{flex:1;font-size:14px}' +
    '.refnav-head button{background:transparent;border:none;color:#fff;font-size:16px;cursor:pointer}' +
    '.refnav-search{margin:8px 12px 4px;padding:7px 10px;border:1px solid #ccc;border-radius:8px;font:13px Roboto,Arial,sans-serif;outline:none}' +
    '.refnav-search:focus{border-color:#673ab7}' +
    '.refnav-list{overflow:auto;padding:4px 8px 10px}' +
    '.refnav-gtitle{margin:10px 6px 4px;font-size:11px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:#673ab7}' +
    '.refnav-item{display:block;padding:6px 8px;border-radius:7px;color:#212121;text-decoration:none;cursor:pointer}' +
    '.refnav-item:hover{background:#ede7f6}' +
    '.refnav-item.cur{background:#673ab7;color:#fff}' +
    '.refnav-flow{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:' + Z + ';display:flex;gap:6px;flex-wrap:wrap;justify-content:center;' +
    'max-width:calc(100vw - 200px);background:rgba(255,255,255,.95);padding:8px 10px;border-radius:24px;box-shadow:0 4px 16px rgba(0,0,0,.3)}' +
    '.refnav-chip{border:1px solid #b39ddb;background:#fff;color:#4527a0;border-radius:16px;padding:5px 11px;font:600 12px Roboto,Arial,sans-serif;cursor:pointer;white-space:nowrap}' +
    '.refnav-chip:hover{background:#ede7f6}' +
    '.refnav-chip.cur{background:#673ab7;border-color:#673ab7;color:#fff}' +
    '.refnav-hint{font-size:11px;color:#777;padding:0 12px 8px}' +
    '.refnav-adv{outline:2px dashed #673ab7 !important;outline-offset:2px}';
  document.head.appendChild(style);

  // ---------- Хаб (screens.html или /) ----------
  function renderIndex(host) {
    var here = cur();
    var wrap = el('div', 'refnav-index-wrap');
    var search = el('input', 'refnav-search');
    search.type = 'text'; search.placeholder = 'Поиск экрана…';
    wrap.appendChild(search);
    var list = el('div', 'refnav-list');
    wrap.appendChild(list);
    function draw(q) {
      list.innerHTML = '';
      q = (q || '').toLowerCase();
      CAT.groups.forEach(function (g) {
        var items = CAT.screens.filter(function (s) { return s.g === g.id && (!q || s.t.toLowerCase().indexOf(q) >= 0 || s.f.toLowerCase().indexOf(q) >= 0); });
        if (!items.length) return;
        list.appendChild(el('div', 'refnav-gtitle', esc(g.title)));
        items.forEach(function (s) {
          var a = el('a', 'refnav-item' + (s.f === here ? ' cur' : ''), esc(s.t));
          a.href = url(s.f);
          list.appendChild(a);
        });
      });
    }
    search.addEventListener('input', function () { draw(search.value); });
    draw('');
    host.appendChild(wrap);
  }

  // ---------- Плавающая панель на снимках ----------
  function buildPanel() {
    var here = cur();
    var fab = el('button', 'refnav-fab', '🗂 <span>Экраны</span>');
    var panel = el('div', 'refnav-panel');
    var head = el('div', 'refnav-head', '<b>Экраны стенда</b>');
    var close = el('button', '', '✕');
    head.appendChild(close);
    panel.appendChild(head);
    var search = el('input', 'refnav-search');
    search.type = 'text'; search.placeholder = 'Поиск экрана…';
    panel.appendChild(search);
    panel.appendChild(el('div', 'refnav-hint', 'Снимки статичны: переход открывает сохранённое состояние экрана/формы.'));
    var list = el('div', 'refnav-list');
    panel.appendChild(list);
    function draw(q) {
      list.innerHTML = '';
      q = (q || '').toLowerCase();
      CAT.groups.forEach(function (g) {
        var items = CAT.screens.filter(function (s) { return s.g === g.id && (!q || s.t.toLowerCase().indexOf(q) >= 0 || s.f.toLowerCase().indexOf(q) >= 0); });
        if (!items.length) return;
        list.appendChild(el('div', 'refnav-gtitle', esc(g.title)));
        items.forEach(function (s) {
          var a = el('a', 'refnav-item' + (s.f === here ? ' cur' : ''), esc(s.t));
          a.href = url(s.f);
          list.appendChild(a);
        });
      });
    }
    search.addEventListener('input', function () { draw(search.value); });
    draw('');
    function toggle(open) { panel.classList.toggle('open', open); if (open) search.focus(); }
    fab.addEventListener('click', function () { toggle(!panel.classList.contains('open')); });
    close.addEventListener('click', function () { toggle(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
    document.body.appendChild(fab);
    document.body.appendChild(panel);
    return { open: function () { toggle(true); } };
  }

  // ---------- Полоса шагов формы ----------
  function buildFlowStrip(screen) {
    if (!screen.flow) return;
    var steps = CAT.screens.filter(function (s) { return s.flow === screen.flow; });
    if (steps.length < 2) return;
    var strip = el('div', 'refnav-flow');
    steps.forEach(function (s) {
      var b = el('button', 'refnav-chip' + (s.f === screen.f ? ' cur' : ''), esc(s.t.replace(/^[^·]*·\s*/, '')));
      b.title = s.t;
      b.addEventListener('click', function () { go(s.f); });
      strip.appendChild(b);
    });
    document.body.appendChild(strip);
  }

  // ---------- Переписывание ссылок ТТМ и главного меню ----------
  function rewriteLinks(panel) {
    var links = document.querySelectorAll('a[href*="ttm.rt.ru"]');
    links.forEach(function (a) {
      var href = a.getAttribute('href') || '';
      var hash = href.indexOf('#');
      var route = hash >= 0 ? href.slice(hash) : '';
      var base = route.split('?')[0];
      var target = CAT.routes[base] || CAT.routes[route];
      if (!target) {
        for (var k in CAT.routes) { if (base.indexOf(k) === 0) { target = CAT.routes[k]; break; } }
      }
      if (target) {
        a.setAttribute('href', url(target));
        a.removeAttribute('target');
      } else {
        a.addEventListener('click', function (e) {
          if (!e.isTrusted) return;
          e.preventDefault();
          panel.open();
        });
      }
    });
    // Кнопки меню без href
    var bell = document.querySelector('[data-qa-id="main-menu-item-notifications"]');
    if (bell) bell.addEventListener('click', function (e) { if (e.isTrusted) { e.preventDefault(); go('reference/Груповые/Колокольчики.html'); } });
    var fav = document.querySelector('[data-qa-id="main-menu-favorite-tickets"]');
    if (fav) fav.addEventListener('click', function (e) { if (e.isTrusted) { e.preventDefault(); panel.open(); } });
  }

  // ---------- Прогрессия кнопок формы (только реальные клики) ----------
  function wireAdvance() {
    var map = CAT.advance[cur()];
    if (!map) return;
    // подсветка кнопок, которые ведут дальше
    document.querySelectorAll('button').forEach(function (b) {
      var txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
      if (map[txt]) { b.classList.add('refnav-adv'); b.title = (b.title ? b.title + ' · ' : '') + 'стенд: перейти к следующему шагу'; }
    });
    document.addEventListener('click', function (e) {
      if (!e.isTrusted) return; // программные клики расширения не трогаем
      var b = e.target.closest && e.target.closest('button');
      if (!b) return;
      var txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
      if (map[txt]) { e.preventDefault(); e.stopPropagation(); go(map[txt]); }
    }, true);
  }

  // ---------- Запуск ----------
  function boot() {
    var here = cur();
    var isIndex = here === 'screens.html' || here === '';
    if (isIndex) {
      var host = document.getElementById('refnav-index');
      if (host) renderIndex(host);
      return;
    }
    var screen = byFile(here);
    var panel = buildPanel();
    rewriteLinks(panel);
    if (screen) buildFlowStrip(screen);
    wireAdvance();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();