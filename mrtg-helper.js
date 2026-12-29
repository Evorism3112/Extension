// mrtg-helper.js — блоки интерфейса услуги и терминации MRTG в тулбаре карточки ТТ.
// Вшит из отдельного расширения «TTM MRTG Helper» вместо прежнего чипа «🔚 BPE · порт».
// Зелёные блоки — описание интерфейса из «Сервисов» (span.pre-line): первое слово, второе
// и остаток копируются по клику отдельно. Синие блоки — все роутеры и порты выдачи MRTG:
// имя роутера и порт тоже копируются отдельно, с подтверждением ✓.
// Запрос MRTG делает фон (action fetchMRTG: CORS, cookies, при стене авторизации — НЕактивные
// вкладки MRTG/Grafana, которые term.js разбирает в сессии пользователя); блоки на ТТМ
// обновляются сами через chrome.storage (termByQuery). Вызывается из content.js
// (refreshToolbarButtons/init/hashchange) — Angular может стереть блоки при перерисовке.
(function () {
  if (window.top !== window.self) return; // в iframe не работаем — в т.ч. в своей скрытой копии карточки

  const HOSTS = ['rt.ru', 'www.ttm.rt.ru', 'rt.company.ru', 'localhost', '127.0.0.1'];
  if (!HOSTS.includes(location.hostname)) return;

  let toolbarButtonsEnabled = true;
  // по умолчанию MRTG/Grafana сами НЕ вызываются: синяя часть — кнопка «нет связи»,
  // клик подгружает терминацию; тумблер «Автозагрузка MRTG/Grafana» возвращает автозагрузку
  let mrtgAutoLoad = false;

  const InterfaceStore = {
    data: null,
    parts: { first: '', second: '', rest: '' },
    set(value) {
      this.data = value;
      if (value) {
        const words = value.split(/\s+/);
        this.parts = {
          first: words[0] || '',
          second: words[1] || '',
          rest: words.slice(2).join(' ') || ''
        };
      }
    },
    get() { return this.data; },
    getParts() { return this.parts; }
  };

  function isTargetPage() {
    return location.hash.includes('/tickets/editticket');
  }

  function ticketKey() {
    const m = location.href.match(/;id=(\d+)/);
    return m ? m[1] : location.href;
  }

  function getMrtgLink() {
    const a = document.querySelector('a[data-qa-id$="-sidebar-panel-external-systems-block-mrtg-link"]')
      || document.querySelector('ttm-ticket-sidebar-external-systems-block ttm-mrtg-teoco-linked a');
    return a && a.href ? a.href : null;
  }

  // Второй источник для фоновых вкладок: ссылка «Мониторинг Grafana» из «Внешних систем»
  function getGrafanaLink() {
    const gLinks = Array.from(document.querySelectorAll('a[href*="grafana.oss-rep.rt.ru"]'));
    const gLink = gLinks.find(a => /мониторинг\s+grafana/i.test((a.closest('mat-list-item') || {}).textContent || ''))
      || gLinks.find(a => !/equipment-state-link/.test(a.getAttribute('data-qa-id') || ''))
      || gLinks[0];
    return gLink ? gLink.href : '';
  }

  function findInterfaceInDOM() {
    const spans = document.querySelectorAll('span.pre-line');
    for (const span of spans) {
      const text = span.textContent?.trim();
      if (text?.length > 30 && (text.includes('xe-') || text.includes('VPN:') || text.includes('##'))) {
        return text;
      }
    }
    return null;
  }

  // Описания интерфейса нет в DOM (вкладка «Сервисы» не открыта) — открываем её в скрытой
  // копии карточки: iframe с тем же URL, клик по business_center → вкладка «Сервисы».
  // isCancelled — контейнер блоков удалили (сменился тикет) — сворачиваем попытку
  function getInterfaceViaIframe(isCancelled) {
    return new Promise((resolve) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('data-ttm-helper-iframe', '1');
      iframe.style.cssText = 'position:absolute;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      iframe.src = window.location.href;
      document.body.appendChild(iframe);

      const finish = (value) => {
        clearInterval(checkInterval);
        clearTimeout(timeout);
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        resolve(value);
      };
      const timeout = setTimeout(() => finish(null), 15000);

      let attempts = 0;
      const checkInterval = setInterval(() => {
        attempts++;
        if (isCancelled && isCancelled()) { finish(null); return; }

        try {
          const doc = iframe.contentDocument || iframe.contentWindow.document;
          if (!doc?.body || doc.body.children.length === 0) {
            if (attempts >= 30) finish(null);
            return;
          }

          const bizIcons = doc.querySelectorAll('mat-icon');
          for (const icon of bizIcons) {
            if (icon.textContent?.trim() === 'business_center') {
              const btn = icon.closest('button');
              if (btn && !btn._clicked) {
                btn.click();
                btn._clicked = true;
              }
              break;
            }
          }

          const tabs = doc.querySelectorAll('.mat-tab-label');
          for (const tab of tabs) {
            if (tab.textContent?.trim() === 'Сервисы' && !tab._clicked) {
              tab.click();
              tab._clicked = true;
              break;
            }
          }

          const spans = doc.querySelectorAll('span.pre-line');
          for (const span of spans) {
            const text = span.textContent?.trim();
            if (text?.length > 30 && (text.includes('xe-') || text.includes('VPN:') || text.includes('##'))) {
              finish(text);
              return;
            }
          }
        } catch (e) { /* копия карточки ещё грузится */ }

        if (attempts >= 30) finish(null);
      }, 500);
    });
  }

  async function getInterface(isCancelled) {
    const inDOM = findInterfaceInDOM();
    if (inDOM) return inDOM;
    return await getInterfaceViaIframe(isCancelled);
  }

  function copyText(text, block) {
    const feedback = () => {
      if (!block || !block.isConnected) return;
      const old = block.textContent;
      block.textContent = '✓';
      setTimeout(() => { if (block.isConnected) block.textContent = old; }, 900);
    };
    navigator.clipboard.writeText(text).then(feedback).catch(() => {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.cssText = 'position:fixed;top:-9999px;';
      document.body.appendChild(textarea);
      textarea.select();
      try { document.execCommand('copy'); feedback(); } catch (e) { /* буфер недоступен */ }
      textarea.remove();
    });
  }

  function createPartBlock(text, bgColor, borderColor, textColor, onClick, title = '') {
    const block = document.createElement('div');
    block.style.cssText = `
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 2px 4px;
      min-width: 20px;
      height: 20px;
      background: ${bgColor};
      border: 1px solid ${borderColor};
      border-radius: 3px;
      font-size: 10px;
      color: ${textColor};
      cursor: pointer;
      transition: all 0.2s ease;
      margin: 0 1px;
      flex-shrink: 0;
      font-family: monospace;
    `;
    block.textContent = text;
    if (title) block.title = title;

    block.addEventListener('mouseenter', () => { block.style.transform = 'scale(1.1)'; });
    block.addEventListener('mouseleave', () => { block.style.transform = 'scale(1)'; });
    block.addEventListener('click', (e) => {
      e.stopPropagation();
      if (onClick) onClick(block);
    });

    return block;
  }

  function createLoadingAnimation(color) {
    const block = document.createElement('div');
    block.style.cssText = `
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      margin: 0 1px;
      flex-shrink: 0;
    `;
    const spinner = document.createElement('div');
    spinner.style.cssText = `width:14px;height:14px;border:2px solid ${color}30;border-top:2px solid ${color};border-radius:50%;animation:ttm-helper-spin 0.8s linear infinite;`;
    block.appendChild(spinner);
    return block;
  }

  // Статус синей части вместо спиннера: причина видна сразу, клик — действие
  function createStatusBlock(text, title, onClick) {
    const block = createPartBlock(text, '#fff8e1', '#d4b062', '#8a6d1f', onClick, title);
    block.dataset.blue = '1';
    return block;
  }

  // Сколько пар роутер/порт показываем inline; остальные — в раскрывающемся списке «+N»,
  // чтобы множество терминаций не переполняло и не ломало вёрстку тулбара
  const BLUE_INLINE_MAX = 2;
  let bluePopover = null;

  function closeBluePopover() {
    if (bluePopover && bluePopover.parentNode) bluePopover.parentNode.removeChild(bluePopover);
    bluePopover = null;
  }

  function blueSep() {
    const sep = document.createElement('div');
    sep.dataset.blue = '1';
    sep.style.cssText = 'width:1px;height:20px;background:#ccc;margin:0 2px;flex-shrink:0;';
    return sep;
  }

  function bluePairBlocks(p, source) {
    const hostBlock = createPartBlock(p.host, '#e3f2fd', '#2196F3', '#1565c0',
      (b) => copyText(p.host, b),
      `${p.full}${p.descr ? '\n' + p.descr : ''}\nКлик — скопировать имя роутера (${source || 'MRTG'})`);
    hostBlock.dataset.blue = '1';
    const ifaceBlock = createPartBlock(p.iface, '#e3f2fd', '#2196F3', '#1565c0',
      (b) => copyText(p.iface, b), `Клик — скопировать порт: ${p.iface}`);
    ifaceBlock.dataset.blue = '1';
    return [hostBlock, ifaceBlock];
  }

  function openBluePopover(anchor, pairs, source) {
    closeBluePopover();
    const pop = document.createElement('div');
    pop.id = 'ttm-blue-popover';
    pairs.forEach(p => {
      const row = document.createElement('div');
      row.className = 'ttm-blue-row';
      bluePairBlocks(p, source).forEach(b => row.appendChild(b));
      const lab = document.createElement('span');
      lab.className = 'ttm-blue-lab';
      lab.textContent = p.full || (p.host + ' ' + p.iface);
      row.appendChild(lab);
      pop.appendChild(row);
    });
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 6);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    bluePopover = pop;
    setTimeout(() => {
      const off = (e) => {
        if (!pop.contains(e.target) && e.target !== anchor) {
          closeBluePopover();
          document.removeEventListener('mousedown', off, true);
          document.removeEventListener('keydown', esc, true);
        }
      };
      const esc = (e) => {
        if (e.key === 'Escape') {
          closeBluePopover();
          document.removeEventListener('mousedown', off, true);
          document.removeEventListener('keydown', esc, true);
        }
      };
      document.addEventListener('mousedown', off, true);
      document.addEventListener('keydown', esc, true);
    }, 0);
  }

  function renderBlue(container, rows, source) {
    const box = container.querySelector('#plugin-parts-container');
    if (!box) return;
    box.querySelectorAll('[data-blue]').forEach(el => el.remove());
    closeBluePopover();

    const seen = new Set();
    const pairs = [];
    (rows || []).forEach(r => {
      const host = String(r.router || '').split('.')[0];
      const iface = String(r.iface || '');
      if (!host || !iface) return;
      const key = host + '|' + iface;
      if (seen.has(key)) return;
      seen.add(key);
      pairs.push({ host, iface, full: r.router || '', descr: r.descr || '' });
    });
    if (!pairs.length) return;

    const wrap = document.createElement('div');
    wrap.dataset.blue = '1';
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;flex-wrap:nowrap;';
    const inline = pairs.slice(0, BLUE_INLINE_MAX);
    inline.forEach((p, i) => {
      bluePairBlocks(p, source).forEach(b => wrap.appendChild(b));
      if (i < inline.length - 1) wrap.appendChild(blueSep());
    });
    if (pairs.length > inline.length) {
      if (inline.length) wrap.appendChild(blueSep());
      const more = createPartBlock('+' + (pairs.length - inline.length), '#e3f2fd', '#2196F3', '#1565c0',
        (b) => openBluePopover(b, pairs, source),
        `Ещё ${pairs.length - inline.length} роутеров/портов — клик откроет список (${source || 'MRTG'})`);
      more.dataset.blue = '1';
      wrap.appendChild(more);
    }
    box.appendChild(wrap);
    container._blueRendered = true;
  }

  function loadMrtgRows(url, grafanaUrl) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'fetchMRTG', url, grafanaUrl }, (res) => {
        if (chrome.runtime.lastError) { resolve({ error: chrome.runtime.lastError.message }); return; }
        if (res && res.success) resolve({ rows: res.rows || [], source: res.source });
        else if (res && res.pending) resolve({ pending: true });
        else if (res && res.noauth) resolve({ noauth: true, message: res.message || 'MRTG требует авторизации' });
        else resolve({ error: (res && res.error) || 'нет ответа от фона' });
      });
    });
  }

  function openMrtg(url) {
    chrome.runtime.sendMessage({ action: 'openTicketTab', url }).catch(() => window.open(url, '_blank'));
  }

  // Синяя часть: все роутеры и порты выдачи MRTG. Не зависит от зелёной.
  // force — клик по кнопке «нет связи»: грузим даже при выключенной автозагрузке
  async function loadBlue(container, force) {
    const box = container.querySelector('#plugin-parts-container');
    const url = getMrtgLink();
    container.dataset.mrtgUrl = url || '';
    if (!url || !box) return;
    let q = '';
    try { q = new URL(url).searchParams.get('q') || ''; } catch (e) { q = ''; }
    container.dataset.q = q;

    if (!mrtgAutoLoad && !force) {
      // MRTG/Grafana не вызываем сами — кнопка «нет связи», клик подгружает терминацию
      box.appendChild(createStatusBlock('нет связи', 'МРТГ/Граф — нет связи. Клик — подгрузить терминацию (MRTG/Grafana)', (b) => {
        b.remove();
        loadBlue(container, true);
      }));
      return;
    }

    const spinner = createLoadingAnimation('#2196F3');
    spinner.dataset.blue = '1';
    box.appendChild(spinner);

    const r = await loadMrtgRows(url, getGrafanaLink());
    if (!container.isConnected) return;
    if (r.rows && r.rows.length) { renderBlue(container, r.rows, r.source); return; }
    if (r.pending) {
      // фоновые вкладки разбирают терминацию в сессии пользователя — блоки придут через storage
      spinner.title = 'Загружаю терминацию: фоновые вкладки MRTG/Grafana разбирают её в твоей сессии — блоки появятся сами';
      return;
    }
    spinner.remove();
    if (r.noauth) {
      box.appendChild(createStatusBlock('войди в MRTG', `${r.message}. Клик — открыть MRTG`, () => openMrtg(url)));
    } else if (r.error) {
      box.appendChild(createStatusBlock('нет связи', `MRTG: ${r.error}. Клик — повторить`, (b) => {
        b.remove();
        loadBlue(container, true);
      }));
    } else {
      box.appendChild(createStatusBlock('MRTG: пусто', 'MRTG ответил, но строк с роутерами нет. Клик — открыть MRTG', () => openMrtg(url)));
    }
  }

  function createInterfaceBlocks(ticket) {
    const container = document.createElement('div');
    container.id = 'plugin-interface-container';
    container.dataset.ticket = ticket;
    container.style.cssText = 'display:inline-flex;align-items:center;gap:0;margin-left:auto;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;';

    const box = document.createElement('div');
    box.id = 'plugin-parts-container';
    box.style.cssText = 'display:inline-flex;align-items:center;gap:2px;flex-wrap:wrap;justify-content:flex-end;';
    container.appendChild(box);

    const greenLoading = createLoadingAnimation('#4CAF50');
    box.appendChild(greenLoading);

    const separator = document.createElement('div');
    separator.style.cssText = 'width:1px;height:20px;background:#ddd;margin:0 4px;';
    box.appendChild(separator);

    setTimeout(async () => {
      if (!container.isConnected) return;

      // Зелёная часть: описание интерфейса услуги из «Сервисов»
      try {
        const text = await getInterface(() => !container.isConnected);
        if (!container.isConnected) return;
        greenLoading.remove();
        if (text) {
          InterfaceStore.set(text);
          const parts = InterfaceStore.getParts();
          if (parts.first) {
            box.insertBefore(createPartBlock(parts.first, '#e8f5e9', '#4CAF50', '#2e7d32',
              (b) => copyText(parts.first, b), `Клик — скопировать: ${parts.first}`), separator);
          }
          if (parts.second) {
            box.insertBefore(createPartBlock(parts.second, '#e8f5e9', '#4CAF50', '#2e7d32',
              (b) => copyText(parts.second, b), `Клик — скопировать: ${parts.second}`), separator);
          }
          if (parts.rest) {
            box.insertBefore(createPartBlock('...', '#e8f5e9', '#4CAF50', '#2e7d32',
              (b) => copyText(text, b), parts.rest.substring(0, 100)), separator);
          }
        }
      } catch (e) {
        greenLoading.remove();
      }

      // Синяя часть грузится независимо от зелёной
      try {
        await loadBlue(container);
      } catch (e) {
        container.querySelectorAll('[data-blue]').forEach(el => el.remove());
      }
    }, 2000);

    return container;
  }

  function findToolbar() {
    const selectors = [
      'div.quick-access__button-list',
      '[class*="quick-access"]',
      'mat-toolbar div[class*="button"]',
      'ttm-ticket-edit-quick-access-toolbar mat-toolbar'
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element) return element;
    }
    return null;
  }

  function addStyles() {
    if (document.getElementById('ttm-mrtg-helper-style')) return;
    const style = document.createElement('style');
    style.id = 'ttm-mrtg-helper-style';
    style.textContent = `
      #plugin-interface-container {
        display: inline-flex !important;
        align-items: center !important;
        gap: 0 !important;
        margin-left: auto !important;
      }
      #plugin-parts-container {
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        flex-wrap: nowrap !important;
        min-width: 0 !important;
      }
      #ttm-blue-popover {
        position: fixed;
        z-index: 2147483000;
        background: #fff;
        border: 1px solid #2196F3;
        border-radius: 6px;
        box-shadow: 0 6px 24px rgba(0,0,0,.25);
        padding: 8px;
        max-height: 60vh;
        max-width: 320px;
        overflow: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      #ttm-blue-popover .ttm-blue-row {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      #ttm-blue-popover .ttm-blue-lab {
        font: 10px/1.3 monospace;
        color: #5a6478;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      @keyframes ttm-helper-spin {
        to { transform: rotate(360deg); }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Вызывается из content.js (refreshToolbarButtons, init, hashchange): создаёт блоки
  // на карточке ТТ, пересоздаёт при смене тикета, убирает вне карточки и при выключенном флаге
  function ensure() {
    const existing = document.getElementById('plugin-interface-container');
    if (!isTargetPage() || !toolbarButtonsEnabled) {
      if (existing) existing.remove();
      closeBluePopover();
      return;
    }
    const toolbar = findToolbar();
    if (!toolbar) return;
    const key = ticketKey();
    if (existing && existing.isConnected && existing.dataset.ticket === key && existing.parentNode === toolbar) return;
    if (existing) existing.remove();
    closeBluePopover();
    toolbar.appendChild(createInterfaceBlocks(key));
  }

  // Вкладка MRTG/Grafana разобрала строки (term.js) — синие блоки обновляются сами;
  // тумблер «Кнопки в тулбаре» действует и на блоки хелпера
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.featureFlags) {
      const ff = changes.featureFlags.newValue || {};
      toolbarButtonsEnabled = ff.toolbarButtons !== false;
      const auto = ff.mrtgAutoLoad === true;
      if (auto !== mrtgAutoLoad) {
        mrtgAutoLoad = auto;
        const ex = document.getElementById('plugin-interface-container');
        if (ex) ex.remove(); // пересоздать блоки: кнопка «нет связи» ↔ автозагрузка
      }
      ensure();
    }
    if (changes.termByQuery) {
      const container = document.getElementById('plugin-interface-container');
      if (!container || !container.dataset.q) return;
      const rec = (changes.termByQuery.newValue || {})[container.dataset.q];
      if (!rec || !rec.terms || !rec.terms.length) return;
      if (container._blueRendered && rec.source !== 'mrtg') return; // Grafana не перетирает MRTG
      renderBlue(container, rec.terms, rec.source);
    }
  });

  addStyles();
  chrome.storage.local.get({ featureFlags: {} }, (d) => {
    toolbarButtonsEnabled = (d.featureFlags || {}).toolbarButtons !== false;
    mrtgAutoLoad = (d.featureFlags || {}).mrtgAutoLoad === true;
    ensure();
  });
  window.ensureMrtgHelperBlocks = ensure;
  // тестовые хуки: node test/mrtg-blue-overflow.test.js, test/mrtg-manual-load.test.js
  window.__ttmMrtgHelperTest = { renderBlue, max: BLUE_INLINE_MAX, loadBlue };
})();
