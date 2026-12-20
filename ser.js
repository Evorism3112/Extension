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

  function buildComment(p) {
    const flags = [];
    if (p.ep) flags.push('//ЭП есть');
    if (p.vip) flags.push('// VIP');
    if (p.needSi) flags.push('//Требуется решение СИ');
    return 'ТТ ' + p.tt + ' // ' + (p.type || 'РВБ') + ' ' + flags.join('') + '//SLA ' + (p.sla || '');
  }

  // Поле номера ТТ появляется ПОСЛЕ отметки чекбокса — ищем новый видимый input рядом с ним
  function findTtField(cli, before) {
    const scope = cli.lab.closest('.MuiBox-root, .MuiFormControl-root, div') || document;
    const inputs = scope.querySelectorAll('input[type="text"], input:not([type]), textarea');
    for (const el of inputs) {
      if (before.has(el)) continue;
      if (el.type === 'checkbox' || el.getAttribute('aria-hidden') === 'true' || el.readOnly) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      return el;
    }
    return null;
  }

  async function linkSi(p) {
    const cli = findCli();
    if (!cli) { toast('СЕР: не нашёл чекбокс «Клиентский инцидент»'); return false; }
    const ta = findCommentTextarea();
    if (!ta) { toast('СЕР: не нашёл поле комментария'); return false; }
    setReactValue(ta, buildComment(p));

    const before = new Set(document.querySelectorAll('input, textarea'));
    if (!cli.input.checked) cli.input.click();

    // ждём появления поля ТТ (React дорисовывает его после отметки)
    let ttField = null;
    for (let i = 0; i < 20 && !ttField; i++) {
      await new Promise(r => setTimeout(r, 250));
      ttField = findTtField(cli, before);
    }
    if (ttField) {
      setReactValue(ttField, String(p.tt));
      toast('СЕР: комментарий + «Клиентский инцидент» + номер ТТ ' + p.tt);
    } else {
      toast('СЕР: комментарий и чекбокс готовы, но поле номера ТТ не появилось — впиши ' + p.tt + ' вручную');
    }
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

  // Ждём отрисовку React-карточки, затем показываем панель
  let tries = 0;
  const tick = () => {
    if (findCli()) { buildPanel(); return; }
    if (++tries < 40) setTimeout(tick, 500);
  };
  tick();
})();