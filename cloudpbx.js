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

  // gate — доказательство, что выдача отфильтрована, а не полная таблица до «Найти»
  const waitResults = (ms, gate) => new Promise(resolve => {
    const started = Date.now();
    const t = setInterval(() => {
      const res = readNow();
      if (res && (!gate || gate())) { clearInterval(t); resolve(res); }
      else if (Date.now() - started > ms) { clearInterval(t); resolve(null); }
    }, 300);
  });

  // Фильтр применился: выдача изменилась относительно снимка до «Найти», либо страница
  // перезагрузилась postback'ом и несёт следы фильтра (номер в URL или эхо в поле фильтра)
  const filteredGate = (p, baseline) => () => {
    if (cloudPbxResultsSignature(document) !== baseline) return true;
    const fresh = performance.timeOrigin !== (p.nav || 0);
    if (!fresh) return false;
    if ((location.search || '').includes(p.number)) return true;
    const f = cloudPbxFindFilterForm(document);
    return !!f && (f.input.value || '').trim() === p.number;
  };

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
        // страница ЛОГИНА (логин/пароль) — авто-вход невозможен, жать пустую форму вредно
        // (моргание). Просим оператора войти вручную; после входа фильтр появится сам
        if (cloudPbxIsLoginPage(document)) {
          banner('🔐 Менеджер просит логин/пароль — войди вручную, проверка продолжится сама');
          return;
        }
        // промежуточная страница «Вход» (без полей логина) — жмём кнопку, после postback фильтр.
        // Защита от моргания: не чаще раза в 5 с на вкладку (postback перезагружает страницу)
        const entry = cloudPbxEntryButton(document);
        if (entry) {
          const last = Number(sessionStorage.getItem('ttmCpxEntryAt') || 0);
          if (Date.now() - last > 5000) {
            sessionStorage.setItem('ttmCpxEntryAt', String(Date.now()));
            entryClicked = true;
            banner('🔎 ТТМ: менеджер просит «Вход» — жму…');
            const form = entry.closest('form');
            if (form && form.requestSubmit) { try { form.requestSubmit(entry); } catch (e) { entry.click(); } }
            else entry.click();
          }
        }
        return; // форма ещё не прогрузилась — следующий тик
      }
      busy = true;
      banner('🔎 ТТМ: проверяю номер ' + p.number + ' — вписываю в фильтр…');
      // снимок выдачи ДО «Найти»: на странице менеджера уже висит полная таблица
      // доменов — её нельзя принимать за результат поиска (любой номер стал бы «ВАТС»)
      const baseline = cloudPbxResultsSignature(document);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(f.input, p.number);
      f.input.dispatchEvent(new Event('input', { bubbles: true }));
      f.input.dispatchEvent(new Event('change', { bubbles: true }));
      await chrome.storage.local.set({ [PENDING]: { ...(d[PENDING] || {}), [location.origin]: { ...p, stage: 'read', at: Date.now(), baseline, nav: performance.timeOrigin } } });
      if (f.submit) f.submit.click();
      // AJAX-вариант (страница не перезагрузилась) — ждём ИЗМЕНЕННУЮ выдачу; при полном
      // postback страница умрёт и новый запуск подхватит стадию read
      const res = await waitResults(15000, filteredGate(p, baseline));
      if (res) finish(p, res);
      busy = false;
    } else if (p.stage === 'read') {
      busy = true;
      banner('🔎 ТТМ: читаю выдачу по номеру ' + p.number + '…');
      const res = await waitResults(15000, filteredGate(p, p.baseline || ''));
      if (res) finish(p, res);
      else {
        report({ number: p.number, manager: location.hostname, error: 'выдача не появилась за 15 с — проверь вручную' });
        dropPending();
      }
      busy = false;
    }
  }

  // Панель настройки релея прямо на странице менеджера: второму браузеру не нужна вкладка
  // ТТМ — файл выбирается и тумблер исполнителя включается здесь (движок файла — в shared.js)
  function relayPanel() {
    if (document.getElementById('ttm-cpx-relay-panel')) return;
    const box = document.createElement('div');
    box.id = 'ttm-cpx-relay-panel';
    box.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:99998;background:#1f2733;color:#e8eef5;padding:10px 12px;border-radius:10px;font:12px/1.5 sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.4);width:290px;';
    box.innerHTML = `
      <div style="font-weight:bold;margin-bottom:6px;">☁️ Релей ТТМ — проверка ВАТС</div>
      <label style="display:flex;gap:6px;align-items:center;margin-bottom:6px;cursor:pointer;">
        <input type="checkbox" id="ttm-cpx-worker"> Исполнитель релея (этот браузер)
      </label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
        <button type="button" id="ttm-cpx-open">📂 Открыть файл</button>
        <button type="button" id="ttm-cpx-new">🆕 Создать</button>
        <button type="button" id="ttm-cpx-perm" style="display:none;">Разрешить</button>
        <button type="button" id="ttm-cpx-clear" style="display:none;" title="Вернуться к скрипту">✕</button>
      </div>
      <div id="ttm-cpx-state" style="opacity:.85;">файл: не выбран</div>`;
    document.body.appendChild(box);
    const bs = 'background:#2a3542;color:#e8eef5;border:none;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:11px;';
    box.querySelectorAll('button').forEach(b => { b.style.cssText = bs; });
    const workerCb = box.querySelector('#ttm-cpx-worker');
    const stateEl = box.querySelector('#ttm-cpx-state');
    const permBtn = box.querySelector('#ttm-cpx-perm');
    const clearBtn = box.querySelector('#ttm-cpx-clear');
    chrome.storage.local.get({ featureFlags: {} }, d => { workerCb.checked = !!(d.featureFlags && d.featureFlags.cloudPbxRelayWorker); });
    workerCb.addEventListener('change', () => {
      chrome.storage.local.get({ featureFlags: {} }, d => {
        chrome.storage.local.set({ featureFlags: { ...(d.featureFlags || {}), cloudPbxRelayWorker: workerCb.checked } });
      });
    });
    const refresh = async () => {
      if (!cpxFileHandle) await cpxLoadHandle();
      if (!cpxFileHandle) { stateEl.textContent = 'файл: не выбран (режим скрипта)'; permBtn.style.display = 'none'; clearBtn.style.display = 'none'; return; }
      clearBtn.style.display = '';
      const perm = cpxFileHandle.queryPermission ? await cpxFileHandle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (perm === 'granted') { stateEl.textContent = 'файл: ' + cpxFileHandle.name + ' · доступ есть'; permBtn.style.display = 'none'; }
      else { stateEl.textContent = 'файл: ' + cpxFileHandle.name + ' · нужно разрешение'; permBtn.style.display = ''; }
    };
    box.querySelector('#ttm-cpx-open').addEventListener('click', async () => {
      if (!window.showOpenFilePicker) { stateEl.textContent = 'браузер не поддерживает выбор файла'; return; }
      try { const hs = await window.showOpenFilePicker({ multiple: false, types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] }); if (hs && hs[0]) { await cpxStoreHandle(hs[0]); refresh(); } } catch (e) {}
    });
    box.querySelector('#ttm-cpx-new').addEventListener('click', async () => {
      if (!window.showSaveFilePicker) { stateEl.textContent = 'браузер не поддерживает выбор файла'; return; }
      try { const h = await window.showSaveFilePicker({ suggestedName: 'cloudpbx-relay.json', types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }] }); await cpxStoreHandle(h); refresh(); } catch (e) {}
    });
    permBtn.addEventListener('click', async () => { if (cpxFileHandle && cpxFileHandle.requestPermission) { await cpxFileHandle.requestPermission({ mode: 'readwrite' }); refresh(); } });
    clearBtn.addEventListener('click', async () => { await cpxClearHandle(); refresh(); });
    refresh();
  }
  relayPanel();

  setInterval(tick, 2000);
  tick();
})();