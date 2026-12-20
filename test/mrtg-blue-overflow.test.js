// Тест переполнения синих блоков MRTG-хелпера: при множестве терминаций inline
// остаётся не более BLUE_INLINE_MAX пар, остальные уходят в чип «+N» (вёрстка не ломается).
// Запуск: node test/mrtg-blue-overflow.test.js
'use strict';
const fs = require('fs');
const path = require('path');

// ---- минимальный DOM-стаб ----
function makeEl(tag) {
  const el = {
    tagName: tag, id: '', children: [], style: {}, dataset: {}, parentNode: null,
    textContent: '', title: '', isConnected: true,
    appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
    insertBefore(c, ref) { c.parentNode = el; const i = el.children.indexOf(ref); if (i < 0) el.children.push(c); else el.children.splice(i, 0, c); return c; },
    remove() { if (el.parentNode) { const i = el.parentNode.children.indexOf(el); if (i >= 0) el.parentNode.children.splice(i, 1); el.parentNode = null; } },
    addEventListener() {}, removeEventListener() {},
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
    const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    if (m) return m[1] === 'data-blue' ? e.dataset.blue !== undefined : false;
    return false;
  };
  (function walk(e) { e.children.forEach(c => { if (match(c)) out.push(c); walk(c); }); })(root);
  return out;
}
const head = makeEl('head'), body = makeEl('body');
globalThis.document = {
  head, body,
  createElement: t => makeEl(t),
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}
};
globalThis.location = { hostname: 'localhost', hash: '', href: 'http://localhost/' };
// navigator не стабим: clipboard трогается только по клику, в тесте не вызывается
globalThis.chrome = {
  storage: { local: { get: (d, cb) => cb({}), set: () => {} }, onChanged: { addListener() {} } },
  runtime: { sendMessage: () => {}, onMessage: { addListener() {} } }
};
globalThis.window = globalThis;
globalThis.window.top = globalThis;
globalThis.window.self = globalThis;

eval(fs.readFileSync(path.join(__dirname, '..', 'mrtg-helper.js'), 'utf8'));
const { renderBlue, max } = globalThis.__ttmMrtgHelperTest;

function assert(cond, msg) { if (!cond) { console.error('FAIL:', msg); process.exit(1); } }
function texts(root) {
  const out = [];
  (function walk(e) { e.children.forEach(c => { if (c.textContent) out.push(c.textContent); walk(c); }); })(root);
  return out;
}
function container() {
  const c = makeEl('div');
  const box = makeEl('div'); box.id = 'plugin-parts-container';
  c.appendChild(box);
  return { c, box };
}
function rows(n) { return Array.from({ length: n }, (_, i) => ({ router: 'rtr' + i + '.example.com', iface: 'xe-0/0/' + i, descr: 'd' + i })); }
function blueWrap(box) { return box.children.find(ch => ch.dataset.blue !== undefined); }

// много терминаций: inline <= max пар + чип «+N»
let { c, box } = container();
renderBlue(c, rows(10), 'mrtg');
let wrap = blueWrap(box);
assert(wrap, 'есть синий контейнер');
let t = texts(wrap);
assert(t.includes('+' + (10 - max)), 'чип «+' + (10 - max) + '» для 10 пар');
assert(t.filter(x => /^rtr\d+$/.test(x)).length === max, 'inline роутеров ровно ' + max);
assert(c._blueRendered === true, 'пометка _blueRendered');

// мало терминаций: без чипа «+N»
({ c, box } = container());
renderBlue(c, rows(2), 'mrtg');
t = texts(blueWrap(box));
assert(!t.some(x => x.startsWith('+')), 'нет чипа «+N» для 2 пар');
assert(t.filter(x => /^rtr\d+$/.test(x)).length === 2, 'оба роутера inline');

// дубликаты схлопываются и не дают ложный «+N»
({ c, box } = container());
renderBlue(c, rows(2).concat(rows(2)), 'mrtg');
t = texts(blueWrap(box));
assert(!t.some(x => x.startsWith('+')), 'дубликаты не создают «+N»');
assert(t.filter(x => /^rtr\d+$/.test(x)).length === 2, 'дубликаты схлопнуты');

// пусто: ничего не рендерится
({ c, box } = container());
renderBlue(c, [], 'mrtg');
assert(!blueWrap(box), 'пустые строки — нет синего контейнера');

console.log('mrtg-blue-overflow: OK (inline max =', max + ')');