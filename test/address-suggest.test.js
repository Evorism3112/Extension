// Регрессия v2.44.0: исправление адреса в «Звонках» через Яндекс suggest-geo (без ключа).
// Опечатка «Щилковское» → подсказка «Щёлковское шоссе, Москва», клик подставляет исправление.
// Проверка по исходнику + функциональный прогон парсера JSONP на реальном ответе.
// Запуск: node test/address-suggest.test.js
const fs = require('fs');
const path = require('path');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const calls = fs.readFileSync(path.join(__dirname, '..', 'calls.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Фон: обработчик и парсер
check('обработчик suggestAddress', bg.includes("request.action === 'suggestAddress'"));
check('URL Яндекс suggest-geo (без ключа)', bg.includes('https://suggest-maps.yandex.ru/suggest-geo?part='));
check('короткий запрос не дёргает сеть (< 5)', bg.includes('if (q.length < 5) { sendResponse({ suggestions: [] })'));
check('host permission для suggest-maps.yandex.ru', (manifest.host_permissions || []).includes('https://suggest-maps.yandex.ru/*'));

// Функциональный прогон парсера на реальном ответе Яндекса (опечатка «Щилковское»)
const fnSrc = bg.slice(bg.indexOf('function parseYandexSuggest'), bg.indexOf('// Разбор HTML-выдачи kody.su/check-tel'));
let parse = null;
try { parse = new Function(fnSrc + '\nreturn parseYandexSuggest;')(); } catch (e) { console.log('ошибка извлечения:', e.message); }
check('парсер извлекается', !!parse);
if (parse) {
  const real = 'suggest.apply(["Щилковское шоссе Москва",[["maps",[["hl","Щёлковское"]," ",["hl","шоссе"],", ",["hl","Москва"]]],["maps",[["hl","Щёлковское"]," ",["hl","шоссе"]," (дублёр), ",["hl","Москва"]]],["maps",["А-103 ",["hl","Щёлковское"]," ",["hl","шоссе"]]]],[]])';
  const res = parse(real);
  check('опечатка исправлена: первый вариант «Щёлковское шоссе, Москва»', res[0] === 'Щёлковское шоссе, Москва');
  check('вариантов несколько', res.length >= 2);
  check('hl-куски склеены в строку', res.every(s => typeof s === 'string' && !s.includes('hl')));
  check('мусорный ответ → пусто', parse('not jsonp').length === 0 && parse('').length === 0);
}

// Порядок частей: исправления Яндекса применяются, но порядок ввода оператора сохраняется
const reorderSrc = shared.slice(shared.indexOf('function callsReorderAddressLike'), shared.indexOf('// ============ Новогоднее оформление'));
let reorder = null;
try { reorder = new Function(reorderSrc + '\nreturn callsReorderAddressLike;')(); } catch (e) { console.log('ошибка извлечения:', e.message); }
check('reorder извлекается', !!reorder);
if (reorder) {
  check('дом улица город — порядок ввода сохранён (с опечаткой)', reorder('Москва, Щёлковское шоссе, 87к1', '87к1 Щилковское шоссе Москва') === '87к1, Щёлковское шоссе, Москва');
  check('регион/страна не подставляются', reorder('Россия, Московская область, Москва, Тверская, 5', '5 Тверская Москва') === '5, Тверская, Москва');
  check('одна часть — без изменений', reorder('Москва', 'Москва') === 'Москва');
  check('несовпавшая часть — в конце', reorder('Москва, Ленина, 5', 'Ленина 5') === 'Ленина, 5, Москва');
  check('дробь дома матчится с пробелами', reorder('Москва, Серова, 4/1', '4 / 1 Серова Москва') === '4/1, Серова, Москва');
}
check('панель: подсказки в порядке ввода', content.includes('callsReorderAddressLike(s, input.value)'));
check('окно: подсказки в порядке ввода', calls.includes('callsReorderAddressLike(s, input.value)'));

// Панель: подсказки на всех полях, клик подставляет адрес
check('подсказки навешаны на 3 поля адреса', content.includes("callsWireAddressSuggest('cf-address', 'cf-addr-suggest1')") && content.includes("callsWireAddressSuggest('cf-address2', 'cf-addr-suggest2')") && content.includes("callsWireAddressSuggest('cf-address3', 'cf-addr-suggest3')"));
check('клик по подсказке подставляет исправленный адрес', content.includes('input.value = s') && content.includes("input.dispatchEvent(new Event('input', { bubbles: true }))"));
check('варианты, совпадающие с вводом, не показываются', content.includes('norm(s) !== norm(q)'));
check('контейнеры подсказок в разметке', content.includes('id="cf-addr-suggest1"') && content.includes('id="cf-addr-suggest2"') && content.includes('id="cf-addr-suggest3"'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);