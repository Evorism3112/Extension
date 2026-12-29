// ser.js — автоматизация СЕР (NOC, MUI/React): связка СИ/ГП → клиентский инцидент.
// Пишет комментарий в формате «ТТ <номер> // РВБ //ЭП есть// VIP//Требуется решение СИ//SLA <время>»,
// отмечает «Клиентский инцидент» и вписывает номер ТТ в поле, которое появляется ниже.
// В ТТМ этот комментарий НЕ пишется — там связка идёт через «связать СИ» (выбор существующей аварии).
// Активируется только на карточке СЕР (ищем MUI-подпись «Клиентский инцидент»), на прочих страницах инертен.
(function () {
  if (window.top !== window.self) return;
  if (window.__ttmSerLoaded) return;
  window.__ttmSerLoaded = true;

  const CLI_LABEL = 'Клиентский инцидент';

  function findCli() {
    const labels = document.querySelectorAll('label');
    for (const lab of labels) {
      const txt = (lab.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt === CLI_LABEL || txt.endsWith(CLI_LABEL)) {
        const input = lab.querySelector('input[type="checkbox"]') || (lab.htmlFor && document.getElementById(lab.htmlFor));
        if (input) return { lab, input };
      }
    }
    return null;
  }

  function findCommentTextarea() {
    // видимый multiline textarea под «Оставить комментарий» (не скрытый autosize-двойник)
    const tas = document.querySelectorAll('textarea.MuiInputBase-inputMultiline, textarea.MuiInput-input');
    for (const ta of tas) {
      if (ta.getAttribute('aria-hidden') === 'true' || ta.readOnly) continue;
      const box = ta.closest('.MuiTextField-root, .MuiFormControl-root');
      const wrap = box ? box.parentElement : null;
      const ctx = (wrap ? wrap.textContent : '') || '';
      if (/Оставить комментарий/i.test(ctx) || !tas.length) return ta;
    }
    return tas[0] || null;
  }

  // React-controlled input: прямое присваивание value не обновляет state — нужен native setter + input event
  function setReactValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function toast(msg) {
    let n = document.getElementById('ttm-ser-toast');
    if (!n) {
      n = document.createElement('div');
      n.id = 'ttm-ser-toast';
      n.style.cssText = 'position:fixed;right:16px;bottom:64px;z-index:2147483000;background:#24344d;color:#fff;padding:10px 14px;border-radius:6px;font:13px Roboto,Arial,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:340px;';
      document.body.appendChild(n);
    }
    n.textContent = msg;
    clearTimeout(n._t);
    n._t = setTimeout(() => { if (n.parentNode) n.parentNode.removeChild(n); }, 4000);
  }

  // Формат: «ТТ <номер> // <Организация> // ЭП есть // VIP // Требуется решение СИ // SLA <время>».
  // Пробелы до и после каждого // (просьба пользователя). VIP по плашке ТТМ: есть → «VIP»,
  // нет → «не VIP», не определился (null) → флаг не ставим
  function buildComment(p) {
    const parts = ['ТТ ' + p.tt, (p.type || 'РВБ')];
    if (p.ep) parts.push('ЭП есть');
    if (p.vip === true) parts.push('VIP');
    else if (p.vip === false) parts.push('не VIP');
    if (p.needSi) parts.push('Требуется решение СИ');
    parts.push('SLA ' + (p.sla || ''));
    return parts.join(' // ');
  }

  // Поле номера ТТ появляется ПОСЛЕ отметки чекбокса — ищем новый видимый input рядом с ним
  function findTtField(cli, before) {
    const scope = cli.lab.closest('.MuiBox-root, .MuiFormControl-root, div') || document;
    const inputs = scope.querySelectorAll('input[type="text"], input:not([type]), textarea');
    for (const el of inputs) {
      if (before.has(el)) continue;
      if (el.tagName === 'TEXTAREA') continue; // поле ТТ — input, не textarea комментария
      if (el.type === 'checkbox' || el.getAttribute('aria-hidden') === 'true' || el.readOnly) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      return el;
    }
    return null;
  }

  let serCommentBusy = false;
  async function linkSi(p) {
    if (serCommentBusy) return false;
    serCommentBusy = true;
    try {
      // ждём форму комментария (CLI + textarea): на карточке аварии она дорисовывается не сразу
      let cli = null, ta = null;
      for (let i = 0; i < 40 && (!cli || !ta); i++) {
        cli = findCli();
        ta = findCommentTextarea();
        if (!cli || !ta) await new Promise(r => setTimeout(r, 250));
      }
      if (!cli) { toast('СЕР: не нашёл чекбокс «Клиентский инцидент»'); return false; }
      if (!ta) { toast('СЕР: не нашёл поле комментария'); return false; }

      const before = new Set(document.querySelectorAll('input, textarea'));
      // сначала отмечаем «Клиентский инцидент» — React перерисовывает форму, и комментарий,
      // написанный ДО отметки, сбрасывался. Пишем комментарий ПОСЛЕ отметки и перепроверяем
      if (!cli.input.checked) cli.input.click();
      await new Promise(r => setTimeout(r, 400));
      ta = findCommentTextarea() || ta;
      const comment = buildComment(p);
      setReactValue(ta, comment);

      // поле ТТ появляется после отметки CLI (React дорисовывает)
      let ttField = null;
      for (let i = 0; i < 20 && !ttField; i++) {
        await new Promise(r => setTimeout(r, 250));
        ttField = findTtField(cli, before);
      }
      if (ttField) setReactValue(ttField, String(p.tt));

      // React мог сбросить комментарий при перерисовке — проверяем и дописываем
      ta = findCommentTextarea() || ta;
      if (ta && ta.value !== comment) setReactValue(ta, comment);

      toast(ttField
        ? 'СЕР: комментарий + «Клиентский инцидент» + номер ТТ ' + p.tt
        : 'СЕР: комментарий и чекбокс готовы, но поле номера ТТ не появилось — впиши ' + p.tt + ' вручную');
      chrome.storage.local.remove('pendingSerComment');
      return true;
    } finally {
      serCommentBusy = false;
    }
  }

  // Отложенное заполнение: данные комментария из ТТМ кладутся в pendingSerComment и пишутся,
  // когда открывается карточка аварии СЕР с формой комментария (после CEP-поиска). Раньше
  // комментарий писался на исходной карточке СЕР, где формы ещё нет — и не вставлялся
  function checkPendingSerComment() {
    if (serCommentBusy) return;
    // на overview аварии ждём ЛИСТОВУЮ (без дочерних ссылок) — комментарий пишем там,
    // куда ведёт цепочка подразделений (Сеть доступа → Транспорт → Ядро → …)
    if (isAlarmOverviewPage() && findChildAlarmLink()) return;
    chrome.storage.local.get({ pendingSerComment: null }, async (d) => {
      const p = d.pendingSerComment;
      if (!p || !p.tt || Date.now() - (p.at || 0) > 5 * 60 * 1000) return;
      if (!findCli() || !findCommentTextarea()) return;
      if (isAlarmOverviewPage()) selectRoditelPoint(); // точка «Родитель», если есть
      await linkSi(p);
    });
  }
  setInterval(checkPendingSerComment, 1500);

  // Карточка аварии CEP (#/alarm/<uuid>/overview): переходим по дочерним авариям — ссылкам
  // <a href="#/alarm/<uuid>/overview">Сеть доступа</a> (подпись бывает Сеть доступа/Транспорт/
  // Ядро), пока не дойдём до листовой. Там форма комментария и точка «Родитель»
  function isAlarmOverviewPage() {
    return /#\/alarm\/[^/]+\/overview/.test(location.hash);
  }
  function findChildAlarmLink() {
    const curM = location.hash.match(/#\/alarm\/([^/]+)\/overview/);
    const links = Array.from(document.querySelectorAll('a[href*="#/alarm/"][href*="/overview"]'));
    return links.find(a => {
      const m = (a.getAttribute('href') || '').match(/#\/alarm\/([^/]+)\/overview/);
      return m && (!curM || m[1] !== curM[1]); // не ссылка на саму себя
    }) || null;
  }
  let alarmDrillBusy = false;
  let alarmDrillSteps = 0;
  async function processAlarmDrillDown() {
    if (alarmDrillBusy || !isAlarmOverviewPage() || alarmDrillSteps >= 15) return;
    const link = findChildAlarmLink();
    if (!link) return; // листовая — комментарий заполнит checkPendingSerComment
    alarmDrillBusy = true;
    alarmDrillSteps++;
    try {
      link.click();
      await new Promise(r => setTimeout(r, 1500)); // React дорисовывает overview дочерней
    } finally {
      alarmDrillBusy = false;
    }
  }
  setInterval(processAlarmDrillDown, 2000);

  // Точка «Родитель» (просьба «если можешь — поставь именно точку Родитель»): кликабельный
  // элемент с подписью «Родитель» рядом с формой. Best-effort: нет такого элемента — пропускаем
  function selectRoditelPoint() {
    const leaves = Array.from(document.querySelectorAll('label, button, [role="radio"], [role="option"], li, span, div, p'));
    const el = leaves.find(e => e.childElementCount === 0 && /^Родитель$/i.test((e.textContent || '').trim()));
    if (!el) return false;
    const target = el.closest('label, button, [role="radio"], [role="option"], li') || el;
    target.click();
    return true;
  }

  // ---- Панель запуска на карточке СЕР ----
  function buildPanel() {
    if (document.getElementById('ttm-ser-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'ttm-ser-fab';
    fab.textContent = '🔗 Связать СИ';
    fab.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;background:#e8833a;color:#fff;border:none;border-radius:20px;padding:9px 16px;font:600 13px Roboto,Arial,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3);';
    const panel = document.createElement('div');
    panel.id = 'ttm-ser-panel';
    panel.style.cssText = 'position:fixed;right:16px;bottom:56px;z-index:2147483000;background:#fff;color:#2b3648;border:1px solid #cfd5dd;border-radius:8px;padding:12px;width:250px;display:none;flex-direction:column;gap:8px;font:13px Roboto,Arial,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.25);';
    panel.innerHTML =
      '<b style="font-size:13px">Связать СИ → СЕР</b>' +
      '<label>Номер ТТ<input id="ser-p-tt" type="text" style="width:100%;margin-top:3px;padding:5px 7px;border:1px solid #cfd5dd;border-radius:5px"></label>' +
      '<label>Тип<input id="ser-p-type" type="text" value="РВБ" style="width:100%;margin-top:3px;padding:5px 7px;border:1px solid #cfd5dd;border-radius:5px"></label>' +
      '<label>SLA<input id="ser-p-sla" type="text" value="3ч. 58 мин." style="width:100%;margin-top:3px;padding:5px 7px;border:1px solid #cfd5dd;border-radius:5px"></label>' +
      '<label style="display:flex;gap:6px;align-items:center"><input id="ser-p-ep" type="checkbox" checked> ЭП есть</label>' +
      '<label style="display:flex;gap:6px;align-items:center"><input id="ser-p-vip" type="checkbox" checked> VIP</label>' +
      '<label style="display:flex;gap:6px;align-items:center"><input id="ser-p-si" type="checkbox" checked> Требуется решение СИ</label>' +
      '<button id="ser-p-go" style="background:#24344d;color:#fff;border:none;border-radius:5px;padding:7px;font:600 13px Roboto,Arial,sans-serif;cursor:pointer">Заполнить</button>';
    document.body.appendChild(fab);
    document.body.appendChild(panel);
    fab.addEventListener('click', () => { panel.style.display = panel.style.display === 'none' ? 'flex' : 'none'; });
    panel.querySelector('#ser-p-go').addEventListener('click', () => {
      const tt = panel.querySelector('#ser-p-tt').value.trim();
      if (!tt) { toast('СЕР: укажи номер ТТ'); return; }
      linkSi({
        tt,
        type: panel.querySelector('#ser-p-type').value.trim() || 'РВБ',
        sla: panel.querySelector('#ser-p-sla').value.trim(),
        ep: panel.querySelector('#ser-p-ep').checked,
        vip: panel.querySelector('#ser-p-vip').checked,
        needSi: panel.querySelector('#ser-p-si').checked
      });
    });
  }

  // ---- CEP: поиск аварии после привязки из ТТМ ----
  // Страница поиска (NOC Management, #/alarm/search): поле номера/подписи с плейсхолдером
  // «например ПРМОН-586372, TG:534585» + «Внешняя система». Формат запроса: «номер, теги» —
  // теги и префиксы подписи настраиваются в ТТМ (⚙ → «CEP — поиск аварии»).
  // Подпись бывает и просто номером, поэтому перебираем: номер → префикс+номер (+ теги).

  function isCepSearchPage() {
    return /\/alarm\/search/.test(location.hash)
      || !!document.querySelector('input[placeholder*="ПРМОН"], input[placeholder*="TG:"]');
  }

  function findCepSearchInput() {
    const byPh = document.querySelector('input[placeholder*="ПРМОН"], input[placeholder*="TG:"]');
    if (byPh) return byPh;
    // запасной вариант: первое видимое MUI-поле ввода на странице поиска
    const inputs = document.querySelectorAll('input.MuiInput-input[type="text"], input.MuiInputBase-input[type="text"]');
    for (const el of inputs) {
      if (el.getAttribute('aria-hidden') === 'true' || el.readOnly) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  // Боевой CEP открывает поиск на первой вкладке («По ID в CEP»), а номер/подпись
  // ищутся на второй («По номеру Trouble Ticket'а») — переходим туда перед вводом.
  // Запасные варианты: вкладка со словами «по номеру» / просто вторая по порядку
  function cepSwitchToNumberTab() {
    const tabs = Array.from(document.querySelectorAll('[role="tab"], .MuiTab-root, .stab'));
    if (!tabs.length) return false;
    const tab = tabs.find(t => /по номеру trouble ticket/i.test(t.textContent || ''))
      || tabs.find(t => /trouble ticket/i.test(t.textContent || ''))
      || tabs.find(t => /по номеру/i.test(t.textContent || ''))
      || tabs[1];
    if (!tab) return false;
    const active = tab.getAttribute('aria-selected') === 'true'
      || tab.classList.contains('Mui-selected') || tab.classList.contains('on');
    if (!active) tab.click();
    return true;
  }

  function cepEnter(el) {
    for (const type of ['keydown', 'keyup']) {
      el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
  }

  function cepFoundItems() {
    // стенд: .found .res
    const stand = Array.from(document.querySelectorAll('.found .res')).filter(el => el.getBoundingClientRect().height > 0);
    if (stand.length) return stand;
    // боевой CEP: пункты списка под заголовком «Вот что удалось найти». Не любые
    // MuiList на странице — меню/вкладки тоже MuiList и давали ложное «нашёл аварию»
    const leaves = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,span,div'))
      .filter(el => el.childElementCount === 0 && /Вот что удалось найти/i.test(el.textContent || ''));
    for (const h of leaves) {
      let box = h.parentElement;
      for (let i = 0; i < 5 && box; i++) {
        const items = Array.from(box.querySelectorAll('.MuiList-root .MuiListItem-root, .MuiList-root .MuiListItemButton-root, .MuiList-root li'))
          .filter(el => el.getBoundingClientRect().height > 0);
        if (items.length) return items;
        box = box.parentElement;
      }
    }
    return [];
  }

  // Кнопка-лупа поиска CEP. Боевой CEP — MUI IconButton с иконкой SearchOutlinedIcon
  // БЕЗ title/aria-label (сверено по «СЕР список.html»), старый селектор её не находил
  // и поиск не запускался. Стенд — button[title="Искать"]
  function findCepSearchButton() {
    const icon = document.querySelector('svg[data-testid="SearchOutlinedIcon"], svg[data-testid="SearchIcon"]');
    if (icon) { const b = icon.closest('button'); if (b) return b; }
    return document.querySelector('button[title="Искать"], button[aria-label="Искать"], button[title="Найти"], button[aria-label="Найти"], button[aria-label*="search" i]');
  }

  async function cepTryQuery(input, query) {
    const q = String(query).trim(); // пробелы по сторонам номера не должны попадать в поиск
    // «Ничего не найдено» / «ТТ с номером … не привязано ни одному инциденту» могло
    // остаться от прошлого варианта — не считаем его отказом, пока оно не исчезло или
    // не сменилось надписью с другим номером (новый поиск ещё не отрисовался)
    const emptyRe = /Ничего не найдено|Нет результатов|не привязано ни одному инциденту/i;
    const notLinkedRe = /ТТ с номером\s+\S+\s+не привязано ни одному инциденту/i;
    const startText = document.body.innerText || '';
    let sawEmpty = emptyRe.test(startText);
    const prevNotLinked = (startText.match(notLinkedRe) || [''])[0];
    setReactValue(input, q);
    input.focus();
    cepEnter(input);
    const goBtn = findCepSearchButton();
    if (goBtn) goBtn.click();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 300));
      const text = document.body.innerText || '';
      // CEP написал «ТТ с номером X не привязано ни одному инциденту :(» — задержку
      // не дожидаем: вариант отказал, сразу следующий
      const notLinked = (text.match(notLinkedRe) || [''])[0];
      if (notLinked && notLinked !== prevNotLinked) return false;
      const empty = emptyRe.test(text);
      if (empty && !sawEmpty) return false;
      if (!empty) sawEmpty = false;
      // успех — только реальные пункты выдачи. «Загружаю информацию по событию» —
      // индикатор загрузки, а не результат: ждём, пока не выпадет список
      if (cepFoundItems().length) return true;
    }
    return false;
  }

  // Перебор ПО ОЧЕРЕДИ (просьба пользователя): номер аварии с каждым префиксом отдельным
  // поиском — ПРМОН-номер → TG:номер → ГП_СПД-номер → голый номер. Префиксы не смешиваются
  // в один запрос. extraNumbers (номера ПРМОН/ГП_СПД из звонка) — теми же префиксами следом;
  // TG-тег из звонка своим номером — запасной вариант в конце
  function cepQueries(acc, tg, prefixes, extraNumbers) {
    const bases = [String(acc || '').trim()]
      .concat((extraNumbers || []).map(n => String(n).trim()))
      .filter(Boolean);
    const tag = /^TG:\d+$/i.test(String(tg || '').trim()) ? String(tg).trim() : '';
    if (!bases.length && !tag) return [];
    const order = ['ПРМОН-', 'TG:', 'ГП_СПД-'];
    const custom = String(prefixes || '').split(',').map(s => s.trim()).filter(p => p && !order.includes(p));
    const prefs = order.concat(custom);
    const out = [];
    const push = q => { if (q && !out.includes(q)) out.push(q); };
    for (const b of bases) {
      for (const p of prefs) push(p + b);
      push(b);
    }
    push(tag);
    return out;
  }

  async function runCepAutoSearch(p) {
    const hasTabs = cepSwitchToNumberTab();
    let input = findCepSearchInput();
    if (hasTabs) {
      // после переключения вкладки React дорисовывает поле номера/подписи — ждём до 8 с
      // именно его (плейсхолдер ПРМОН/TG:), а не поле ID первой вкладки
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && !(input && /ПРМОН|TG:/.test(input.placeholder || ''))) {
        await new Promise(r => setTimeout(r, 250));
        input = findCepSearchInput();
      }
    }
    if (!input) { toast('CEP: не нашёл поле поиска'); return; }
    const queries = cepQueries(p.acc, p.tg, p.prefixes, p.numbers);
    for (let i = 0; i < queries.length; i++) {
      toast('CEP: ищу ' + queries[i] + (queries.length > 1 ? ' (вариант ' + (i + 1) + '/' + queries.length + ')' : ''));
      const ok = await cepTryQuery(input, queries[i]);
      if (ok) {
        toast('CEP: нашёл по «' + queries[i] + '» — открываю событие');
        cepOpenFoundItem();
        return;
      }
    }
    toast('CEP: не нашёл аварию ' + p.acc + ' — попробуй вручную');
  }

  // Авария нашлась — открываем её карточку кнопкой «открыть» (иконка OpenInNewIcon
  // внутри первого пункта выдачи, сверено по снимку «СЕР список.html»)
  function cepOpenFoundItem() {
    const items = cepFoundItems();
    if (!items.length) return false;
    const item = items[0];
    const icon = item.querySelector('svg[data-testid="OpenInNewIcon"]');
    const btn = icon ? icon.closest('button') : item.querySelector('button');
    if (btn) { btn.click(); return true; }
    item.click(); // запас: клик по самому пункту
    return true;
  }

  let cepPendingBusy = false;
  function checkPendingCepSearch() {
    if (cepPendingBusy || !isCepSearchPage()) return;
    cepPendingBusy = true;
    chrome.storage.local.get({ pendingCepSearch: null }, async (d) => {
      const p = d.pendingCepSearch;
      if (!p || !p.acc || Date.now() - (p.at || 0) > 3 * 60 * 1000) { cepPendingBusy = false; return; }
      chrome.storage.local.remove('pendingCepSearch');
      // React дорисовывает поле не мгновенно — ждём до 10 с
      let input = null;
      for (let i = 0; i < 40 && !input; i++) {
        input = findCepSearchInput();
        if (!input) await new Promise(r => setTimeout(r, 250));
      }
      if (!input) { toast('CEP: поле поиска не появилось'); cepPendingBusy = false; return; }
      await runCepAutoSearch(p);
      cepPendingBusy = false;
    });
  }

  function buildCepSearchFab() {
    if (document.getElementById('ttm-cep-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'ttm-cep-fab';
    fab.textContent = '🔎 Найти аварию (ТТМ)';
    fab.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483000;background:#24344d;color:#fff;border:none;border-radius:20px;padding:9px 16px;font:600 13px Roboto,Arial,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3);';
    fab.addEventListener('click', () => {
      const acc = prompt('CEP: номер аварии или подпись (теги и префиксы — из ⚙ → CEP в ТТМ)');
      if (!acc || !acc.trim()) return;
      chrome.storage.local.get({ cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-' }, (cfg) => {
        runCepAutoSearch({ acc: acc.trim(), tg: '', prefixes: cfg.cepPrefixes });
      });
    });
    document.body.appendChild(fab);
  }

  // Триггер из ТТМ/фона: { action:'serLinkSi', tt, type, sla, ep, vip, needSi }
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.action === 'serLinkSi') {
      linkSi(msg).then(ok => sendResponse({ ok }));
      return true;
    }
    if (msg && msg.action === 'serPing') {
      sendResponse({ ok: !!findCli() });
      return true;
    }
  });

  // Ждём отрисовку React-страницы: карточка СЕР → панель связки, поиск CEP → автопоиск
  let tries = 0;
  const tick = () => {
    if (isCepSearchPage()) {
      const fab = document.getElementById('ttm-ser-fab'); if (fab) fab.remove();
      const panel = document.getElementById('ttm-ser-panel'); if (panel) panel.remove();
      buildCepSearchFab();
      checkPendingCepSearch();
      return;
    }
    const cepFab = document.getElementById('ttm-cep-fab'); if (cepFab) cepFab.remove();
    if (findCli()) { buildPanel(); return; }
    if (++tries < 40) setTimeout(tick, 500);
  };
  tick();
  window.addEventListener('hashchange', () => { tries = 0; tick(); });
})();