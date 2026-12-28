// Менеджер CloudPBX (managerp1/p2.cloudpbx.rt.ru/admin/): проверка номера из «Звонков».
// Фон кладёт pendingCloudPbxSearch {number, origin, stage} и открывает/ведёт вкладку сюда.
// stage=fill: вписать номер в «Номер входящей линии» и нажать «Найти»; stage=read: прочитать
// выдачу (таблица с колонкой «Домен»). Полный postback перезагружает страницу — стадия read
// переживает перезагрузку в storage. На страницах без формы фильтра (стенды ТТМ/СЕР) инертен.
(function () {
  const PENDING = 'pendingCloudPbxSearch';
  let busy = false;
  let entryClicked = false; // «Вход» жмём один раз за загрузку страницы (postback перезапустит скрипт)

  const banner = (html) => {
    let b = document.getElementById('ttm-cloudpbx-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'ttm-cloudpbx-banner';
      b.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99999;background:#1f2733;color:#e8eef5;padding:8px 12px;border-radius:8px;font:12px/1.5 sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.35);max-width:340px;';
      document.body.appendChild(b);
    }
    b.innerHTML = html;
  };

  const report = (payload) => {
    chrome.runtime.sendMessage({ action: 'cloudPbxTabResult', ...payload }).catch(() => {});
  };

  const readNow = () => {
    const res = cloudPbxReadResults(document);
    if (res.tableFound) return res;
    if (/не\s+найдено|нет\s+данных|ничего\s+не\s+найдено/i.test((document.body && document.body.textContent) || '')) {
      return { tableFound: true, found: false, domain: '' };
    }
    return null;
  };

  const waitResults = (ms) => new Promise(resolve => {
    const started = Date.now();
    const t = setInterval(() => {
      const res = readNow();
      if (res || Date.now() - started > ms) { clearInterval(t); resolve(res); }
    }, 300);
  });

  // pending — карта origin → запись: на обоих менеджерах поиск идёт параллельно,
  // каждая вкладка читает и обновляет только свою запись
  const dropPending = async () => {
    const d = await chrome.storage.local.get({ [PENDING]: {} });
    const map = d[PENDING] || {};
    delete map[location.origin];
    if (Object.keys(map).length) chrome.storage.local.set({ [PENDING]: map });
    else chrome.storage.local.remove(PENDING);
  };

  const finish = (p, res) => {
    banner(res.found
      ? '☁️ ТТМ: ВАТС — домен <b>' + res.domain + '</b>'
      : '☁️ ТТМ: номер ' + p.number + ' в CloudPBX не найден');
    report({ number: p.number, manager: location.hostname, found: res.found, domain: res.domain });
    dropPending();
    setTimeout(() => { const b = document.getElementById('ttm-cloudpbx-banner'); if (b) b.remove(); }, 8000);
  };

  async function tick() {
    if (busy) return;
    const d = await chrome.storage.local.get({ [PENDING]: {} });
    const p = (d[PENDING] || {})[location.origin];
    if (!p) return;
    if (Date.now() - p.at > 5 * 60 * 1000) { dropPending(); return; }
    if (p.stage === 'fill') {
      const f = cloudPbxFindFilterForm(document);
      if (!f) {
        // промежуточная страница «Вход» — жмём кнопку, после postback фильтр появится
        const entry = cloudPbxEntryButton(document);
        if (entry && !entryClicked) {
          entryClicked = true;
          banner('🔎 ТТМ: менеджер просит «Вход» — жму…');
          entry.click();
        }
        return; // форма ещё не прогрузилась — следующий тик
      }
      busy = true;
      banner('🔎 ТТМ: проверяю номер ' + p.number + ' — вписываю в фильтр…');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(f.input, p.number);
      f.input.dispatchEvent(new Event('input', { bubbles: true }));
      f.input.dispatchEvent(new Event('change', { bubbles: true }));
      await chrome.storage.local.set({ [PENDING]: { ...(d[PENDING] || {}), [location.origin]: { ...p, stage: 'read', at: Date.now() } } });
      if (f.submit) f.submit.click();
      // AJAX-вариант (страница не перезагрузилась) — ждём выдачу сами; при полном postback
      // страница умрёт и новый запуск подхватит стадию read
      const res = await waitResults(15000);
      if (res) finish(p, res);
      busy = false;
    } else if (p.stage === 'read') {
      busy = true;
      banner('🔎 ТТМ: читаю выдачу по номеру ' + p.number + '…');
      const res = await waitResults(15000);
      if (res) finish(p, res);
      else {
        report({ number: p.number, manager: location.hostname, error: 'выдача не появилась за 15 с — проверь вручную' });
        dropPending();
      }
      busy = false;
    }
  }

  setInterval(tick, 2000);
  tick();
})();