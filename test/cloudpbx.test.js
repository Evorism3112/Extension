// CloudPBX (v2.60.0): «ВАТС или нет» по проблемному номеру — чистые функции разбора +
// проверка связки: кнопка ☁️ на теге → фон (запрос p1→p2, при неудаче вкладка) → cloudpbx.js
// (fill/read) → вердикт под полем в панели и окне. Запуск: node test/cloudpbx.test.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const cpbx = fs.readFileSync(path.join(__dirname, '..', 'cloudpbx.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const callsJs = fs.readFileSync(path.join(__dirname, '..', 'calls.js'), 'utf8');
const callsHtml = fs.readFileSync(path.join(__dirname, '..', 'calls.html'), 'utf8');
const manifest = fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'cloudpbx-test.html'), 'utf8');

function extract(src, name) {
  const m = src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}'));
  if (!m) throw new Error('Не найдена функция ' + name);
  return m[0];
}
vm.runInThisContext([
  extract(shared, 'ttmEsc'),
  extract(shared, 'cloudPbxNormalizeNumber'),
  extract(shared, 'cloudPbxCacheFresh'),
  extract(shared, 'cloudPbxPickDomain'),
  extract(shared, 'cloudPbxVerdictHtml'),
  'const CLOUDPBX_CACHE_TTL = 7 * 24 * 3600 * 1000;'
].join('\n\n'));

let pass = 0, fail = 0;
const eq = (name, got, want) => { const ok = got === want; if (ok) pass++; else fail++; console.log((ok ? 'PASS' : 'FAIL') + ' — ' + name + (ok ? '' : ` → got "${got}", want "${want}"`)); };
const check = (name, cond) => { if (cond) pass++; else fail++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Нормализация номера: 10 цифр, +7/8 отбрасываем
eq('10 цифр как есть', cloudPbxNormalizeNumber('4951234567'), '4951234567');
eq('+7 с маской', cloudPbxNormalizeNumber('+7 (495) 123-45-67'), '4951234567');
eq('8-ка', cloudPbxNormalizeNumber('84951234567'), '4951234567');
eq('7-ка', cloudPbxNormalizeNumber('74951234567'), '4951234567');
eq('короткий не годится', cloudPbxNormalizeNumber('12345'), '');
eq('пусто', cloudPbxNormalizeNumber(''), '');
eq('11 цифр не с 7/8 не режем', cloudPbxNormalizeNumber('99512345678'), '');

// Кэш
const now = Date.now();
check('кэш свежий (1 день)', cloudPbxCacheFresh({ at: now - 24 * 3600 * 1000 }, now));
check('кэш протух (8 дней)', !cloudPbxCacheFresh({ at: now - 8 * 24 * 3600 * 1000 }, now));
check('кэш пустой', !cloudPbxCacheFresh(null, now));

// Домен из выдачи
eq('домен первой строки', cloudPbxPickDomain([['vats.demo.rt.ru', 'Активен', 'Да']]), 'vats.demo.rt.ru');
eq('пустая первая строка пропускается', cloudPbxPickDomain([['', ''], ['a.b', 'x']]), 'a.b');
eq('пейджер без точки не домен', cloudPbxPickDomain([['123', 'pager']]), null);
eq('пустая выдача', cloudPbxPickDomain([]), null);

// Вердикт
check('вердикт ВАТС с доменом', cloudPbxVerdictHtml({ found: true, domain: 'vats.demo.rt.ru', manager: 'managerp1.cloudpbx.rt.ru', source: 'bg' }).includes('ВАТС'));
check('вердикт не найден', cloudPbxVerdictHtml({ number: '4951234567', found: false }).includes('не найден'));
check('вердикт проверяю', cloudPbxVerdictHtml({ number: '4951234567', pending: true }).includes('проверяю'));
check('вердикт ошибки', cloudPbxVerdictHtml({ number: '4951234567', error: 'редирект на логин' }).includes('⚠️'));

// Манифест: хосты и скрипты
check('манифест: host_permissions менеджеров', manifest.includes('https://managerp1.cloudpbx.rt.ru/*') && manifest.includes('https://managerp2.cloudpbx.rt.ru/*'));
check('манифест: shared+cloudpbx на менеджерах', /"https:\/\/managerp1\.cloudpbx\.rt\.ru\/\*"[\s\S]{0,220}"shared\.js",\s*"cloudpbx\.js"/.test(manifest));
check('манифест: на localhost только cloudpbx.js (shared уже есть)', /"http:\/\/localhost\/\*",\s*"http:\/\/127\.0\.0\.1\/\*"\s*\],\s*"js":\s*\[\s*"cloudpbx\.js"\s*\]/.test(manifest));

// Фон: запрос сначала, вкладка при неудаче, p1→p2
check('фон: обработчик cloudPbxCheck', bg.includes("request.action === 'cloudPbxCheck'"));
check('фон: обработчик cloudPbxTabResult', bg.includes("request.action === 'cloudPbxTabResult'"));
check('фон: запрос с cookies оператора', bg.includes("fetch(origin + '/admin/', { credentials: 'include' })"));
check('фон: разбор формы и выдачи общими хелперами', bg.includes('cloudPbxFindFilterForm(doc)') && bg.includes('cloudPbxReadResults(doc2)'));
check('фон: запрос сразу на обоих менеджерах параллельно', bg.includes('Promise.all(CLOUDPBX_MANAGERS.map(o => cloudPbxFetchSearch(o, number)))'));
check('фон: вердикт ВАТС, если домен найден на любом из двух', bg.includes('const foundIdx = results.findIndex(r => r.ok && r.found)'));
check('фон: при неудаче запроса — вкладки сразу на обоих сайтах', bg.includes('cloudPbxOpenTabs(number, failedOrigins)'));
check('фон: ждём ответы всех ожидаемых вкладок (cloudPbxTabState)', bg.includes('st.expected.every(m => st.results[m])'));
check('фон: кэш 7 дней и вердикт в cloudPbxLast', bg.includes('cloudPbxCacheFresh(hit, Date.now())') && bg.includes('cloudPbxLast'));
check('shared: точное поле боевого менеджера domain_extnum', shared.includes("getElementById('domain_extnum')") && shared.includes('input[name="domain_extnum"]'));

// cloudpbx.js: стадии fill/read, автопоиск, ответ фону
check('cloudpbx: стадия fill вписывает номер и жмёт «Найти»', cpbx.includes("p.stage === 'fill'") && cpbx.includes('f.submit.click()'));
check('cloudpbx: стадия read переживает postback', cpbx.includes("p.stage === 'read'"));
check('cloudpbx: номер через native setter + input/change', cpbx.includes('HTMLInputElement.prototype') && cpbx.includes("new Event('input', { bubbles: true })"));
check('cloudpbx: ответ фону cloudPbxTabResult', cpbx.includes("action: 'cloudPbxTabResult'"));
check('cloudpbx: своя запись в карте pending по origin', cpbx.includes('(d[PENDING] || {})[location.origin]'));
check('cloudpbx: обновляет только свою запись карты (параллельные вкладки)', cpbx.includes('[location.origin]: { ...p, stage:'));
check('cloudpbx: без формы фильтра инертен', /stage === 'fill'\) \{\s*const f = cloudPbxFindFilterForm\(document\);\s*if \(!f\) return;/.test(cpbx));

// Панель и окно: кнопка ☁️ на теге + вердикт под полем
check('shared: ☁️-действие в.opts телефонных тегов', /TTM_PHONE_TAG_OPTS = \{[\s\S]{0,320}tagAction: \{ icon: '☁️'/.test(shared));
check('shared: кнопка действия рендерится на теге', shared.includes('ttm-tag-act') && shared.includes('opts.tagAction.run(t, chip)'));
check('панель: вердикт под полем + привязка', content.includes('id="cf-cloudpbx-verdict"') && content.includes("cloudPbxBindVerdict(document.getElementById('cf-phoneproblem')"));
check('окно: вердикт под полем + привязка', callsHtml.includes('id="f-cloudpbx-verdict"') && callsJs.includes("cloudPbxBindVerdict(document.getElementById('f-phoneproblem')"));

// Стенд
check('стенд: подпись «Номер входящей линии» и точное поле domain_extnum', stand.includes('Номер входящей линии:') && stand.includes('name="domain_extnum"'));
check('стенд: таблица с колонкой «Домен»', stand.includes('<th>Домен</th>'));
check('стенд: демо-номер ВАТС', stand.includes('4935143366') && stand.includes('vats.demo.rt.ru'));
check('стенд: кнопки кладут pending картой по origin', stand.includes('pendingCloudPbxSearch') && stand.includes('[location.origin]: { number'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);