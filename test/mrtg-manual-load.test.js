// Регрессия v2.60.16: MRTG/Grafana по умолчанию НЕ вызываются сами — синяя часть
// показывает кнопку «нет связи», клик подгружает терминацию (fetchMRTG). Тумблер
// «Автозагрузка MRTG/Grafana» (mrtgAutoLoad) возвращает прежнее автоповедение.
// Запуск: node test/mrtg-manual-load.test.js
'use strict';
const fs = require('fs');
const path = require('path');

const helperSrc = fs.readFileSync(path.join(__dirname, '..', 'mrtg-helper.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) pass++; else fail++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Настройки: тумблер с defOff (по умолчанию выключен)
check('DEFAULT_FEATURE_FLAGS: mrtgAutoLoad выключен по умолчанию', /mrtgAutoLoad:\s*false/.test(content));
check('настройки: тумблер «Автозагрузка MRTG/Grafana» (defOff)', content.includes("{ key: 'mrtgAutoLoad', defOff: true, title: 'Автозагрузка MRTG/Grafana'"));
check('хелпер: без автозагрузки и без force — кнопка вместо вызова', helperSrc.includes('if (!mrtgAutoLoad && !force)'));
check('хелпер: клик по кнопке грузит с force', helperSrc.includes('loadBlue(container, true)'));

// ---- минимальный DOM-стаб ----
function makeEl(tag) {
  const el = {
    tagName: tag, id: '', children: [], style: {}, dataset: {}, parentNode: null,
    textContent: '', title: '', isConnected: true, _listeners: {},
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    insertBefore(c, ref) { c.parentNode = el; const i = el.children.indexOf(ref); if (i < 0) el.children.push(c); else el.children.splice(i, 0, c); return c; },
    remove() { if (el.parentNode) { const i = el.parentNode.children.indexOf(el); if (i >= 0) el.parentNode.children.splice(i, 1); el.parentNode = null; } },
    addEventListener(t, f) { (el._listeners[t] = el._listeners[t] || []).push(f); },
    removeEventListener() {},
    setAttribute() {}, getAttribute() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    querySelectorAll(sel) { return collect(el, sel); },
    querySelector(sel) { return collect(el, sel)[0] || null; },
    contains(o) { return el.children.includes(o); },
    offsetWidth: 100, offsetHeight: 100
  };
  return el;
}
function collect(root, sel) {
  const out = [];
  const match = (e) => {
    if (sel.startsWith('#')) return e.id === sel.slice(1);
    if (sel === '[data-blue]') return e.dataset.blue !== undefined;
    return false;
  };
  (function walk(e) { e.children.forEach(c => { if (match(c)) out.push(c); walk(c); }); })(root);
  return out;
}
function texts(root) {
  const out = [];
  (function walk(e) { e.children.forEach(c => { if (c.textContent) out.push(c.textContent); walk(c); }); })(root);
  return out;
}

let flags = {};
const fetchCalls = [];
const head = makeEl('head'), body = makeEl('body');
globalThis.document = {
  head, body,
  createElement: t => makeEl(t),
  getElementById: () => null,
  querySelector: (sel) => sel.includes('mrtg-link') ? { href: 'http://mrtg.example/?q=42' } : null,
  querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}
};
globalThis.location = { hostname: 'localhost', hash: '#/tickets/editticket;id=1', href: 'http://localhost/#/tickets/editticket;id=1' };
globalThis.chrome = {
  storage: {
    local: { get: (d, cb) => cb({ featureFlags: flags }), set: () => {} },
    onChanged: { addListener() {} }
  },
  runtime: {
    sendMessage: (msg, cb) => {
      if (msg && msg.action === 'fetchMRTG') {
        fetchCalls.push(msg);
        cb({ success: true, rows: [{ router: 'rtr1.example.com', iface: 'xe-0/0/1', descr: 'd' }], source: 'mrtg' });
      } else if (cb) cb({});
    },
    onMessage: { addListener() {} }
  }
};
globalThis.window = globalThis;
globalThis.window.top = globalThis;
globalThis.window.self = globalThis;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const loadHelper = () => eval(helperSrc);
const container = () => {
  const c = makeEl('div');
  const box = makeEl('div'); box.id = 'plugin-parts-container';
  c.appendChild(box);
  return { c, box };
};

(async () => {
  // Режим по умолчанию (автозагрузка выключена): кнопка «нет связи», fetchMRTG НЕ вызывается
  loadHelper();
  let { c, box } = container();
  await globalThis.__ttmMrtgHelperTest.loadBlue(c);
  check('без автозагрузки: кнопка «нет связи» вместо спиннера/вызова', texts(box).includes('нет связи'));
  check('без автозагрузки: fetchMRTG не вызывался', fetchCalls.length === 0);

  // Клик по кнопке — терминация подгружается
  const btn = box.children.find(ch => ch.textContent === 'нет связи');
  check('кнопка кликабельна', !!btn && !!(btn._listeners.click || []).length);
  btn._listeners.click[0]({ stopPropagation() {} });
  await sleep(30);
  check('клик по «нет связи» вызывает fetchMRTG', fetchCalls.length === 1);
  check('после клика синие блоки роутер/порт отрисованы', texts(box).includes('rtr1') && texts(box).includes('xe-0/0/1'));
  check('кнопка «нет связи» убрана после загрузки', !texts(box).includes('нет связи'));

  // Тумблер включён — прежнее автоповедение: fetchMRTG сразу, без клика
  flags = { mrtgAutoLoad: true };
  fetchCalls.length = 0;
  loadHelper();
  ({ c, box } = container());
  await globalThis.__ttmMrtgHelperTest.loadBlue(c);
  await sleep(30);
  check('автозагрузка включена: fetchMRTG сразу без клика', fetchCalls.length === 1);
  check('автозагрузка: блоки отрисованы', texts(box).includes('rtr1'));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
