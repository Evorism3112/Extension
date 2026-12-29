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
  extract(shared, 'cloudPbxRelayStateOp'),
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
check('кэш свежий (1 день)', cloudPbxCacheFresh({ v: 2, at: now - 24 * 3600 * 1000 }, now));
check('кэш протух (8 дней)', !cloudPbxCacheFresh({ v: 2, at: now - 8 * 24 * 3600 * 1000 }, now));
check('кэш пустой', !cloudPbxCacheFresh(null, now));
// v2.60.16: вердикты до починки фильтрации (без v: 2) перепроверяются, а не висят 7 дней
check('старый кэш без версии не считается свежим', !cloudPbxCacheFresh({ at: now - 1000 }, now));
check('фон: кэш пишется с версией 2', bg.includes('at: entry.at, v: 2'));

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
check('фон: при неудаче запроса — вкладки сразу на обоих сайтах', bg.includes('cloudPbxOpenTabs(number, failedOrigins, false)'));
check('фон: ждём ответы всех ожидаемых вкладок (cloudPbxTabState)', bg.includes('st.expected.every(m => st.results[m])'));
// v2.60.2: скрытые вкладки + автозакрытие + релей второго браузера
check('вкладки открываются неактивными (фокус не уходит)', /chrome\.tabs\.update\(tabs\[0\]\.id, \{ url: origin \+ '\/admin\/', active: false \}\)/.test(bg) && bg.includes("chrome.tabs.create({ url: origin + '/admin/', active: false })"));
check('созданные вкладки запоминаются (openedTabs) и закрываются после ответа', bg.includes('st.openedTabs[new URL(origin).hostname] = createdId') && bg.includes('chrome.tabs.remove(tabId)'));
check('своя открытая вкладка не закрывается (только createdId)', /if \(tabId != null && Object\.values\(st\.openedTabs \|\| \{\}\)\.includes\(tabId\) && !CLOUDPBX_KEEP_TAB\)/.test(bg));
check('тумблер «оставлять вкладку» отключает автозакрытие', bg.includes('CLOUDPBX_KEEP_TAB = ff.cloudPbxKeepTab === true'));
check('релей: проверка отдаётся второму браузеру (POST /check)', bg.includes("cpxRelayOp('check', { number, target: CLOUDPBX_BROWSER_TARGET })"));
check('релей: ожидание результата до 20 с (GET /result)', bg.includes("cpxRelayOp('result-get', { number })") && bg.includes('Date.now() + 20000'));
check('релей: нет результата — запасные скрытые вкладки', bg.includes('релей не вернул результат за 20 с'));
check('релей: исполнитель забирает проверки каждые 5 с (shared)', shared.includes('}, 5000);') && bg.includes("cloudPbxRelayGet('/pending?worker='"));
check('релей: исполнитель шлёт результат обратно (POST /result)', bg.includes("if (relay) cpxRelayOp('result-post'"));
check('релей: вкладки исполнителя помечены relay и результат уходит в релей', bg.includes('cloudPbxOpenTabs(number, failedOrigins, true)') && bg.includes("source: 'tab' }, st.relay)"));
check('настройки: группа CloudPBX, исполнитель по умолчанию ВЫКЛ', content.includes("key: 'cloudPbxRelayWorker', defOff: true") && content.includes("key: 'cloudPbxKeepTab', defOff: true"));
check('настройки: поле адреса релея', content.includes('id="cf-cloudpbx-relay-url"') && content.includes('cloudPbxRelayUrl'));
const relay = fs.readFileSync(path.join(__dirname, '..', 'cloudpbx-relay.py'), 'utf8');
check('релей-скрипт: эндпоинты /check /pending /result', relay.includes("u.path == '/check'") && relay.includes("u.path == '/pending'") && relay.includes("u.path == '/result'"));
check('релей-скрипт: CORS для расширения', relay.includes('Access-Control-Allow-Origin'));
check('релей-скрипт: только localhost', relay.includes("('127.0.0.1', PORT)"));
// v2.60.4: отслеживание браузеров-исполнителей, выбор браузера и релей-файл без скрипта
check('shared: имя браузера по userAgent (Яндекс/Edge/Opera/Chrome)', shared.includes('function cloudPbxBrowserName') && shared.includes('YaBrowser') && shared.includes('Edg'));
check('исполнитель представляется именем (heartbeat в shared)', shared.includes("cpxOp('pending', { worker: cloudPbxBrowserName() })"));
check('фон: проверка уходит выбранному браузеру (target)', bg.includes("cpxRelayOp('check', { number, target: CLOUDPBX_BROWSER_TARGET })"));
check('фон: результат релея содержит имя браузера', bg.includes("worker: cloudPbxBrowserName()"));
check('фон: обработчик списка браузеров для настроек', bg.includes("request.action === 'cloudPbxWorkers'") && bg.includes("cloudPbxRelayGet('/workers')"));
check('настройки: выбор браузера + статус подключённых', content.includes('id="cf-cloudpbx-browser"') && content.includes('cf-cloudpbx-workers-state') && content.includes('cloudPbxBrowserTarget'));
check('вердикт показывает, через какой браузер проверено', shared.includes("r.source === 'relay' && r.worker"));
check('релей-скрипт: /workers и адресная выдача /pending?worker=', relay.includes("u.path == '/workers'") && relay.includes("v['target'] == w"));
// v2.60.4: релей без скрипта — общий файл (File System Access), логика состояния чистая
check('shared: чистая логика состояния релея (файл)', shared.includes('function cloudPbxRelayStateOp'));
// v2.60.6–2.60.7: File System Access — оконный API, service worker им не умеет. Движок файла
// в shared.js (общий для ТТМ и менеджера): второму браузеру вкладка ТТМ не нужна
check('shared: файловый движок (IndexedDB страницы + чтение/запись)', shared.includes('function cpxPageDb') && shared.includes('async function cpxWrite') && shared.includes('createWritable'));
check('shared: обработчик cpxFileOp для фона', shared.includes("msg.action !== 'cpxFileOp'") && shared.includes('async function cpxOp'));
check('shared: цикл исполнителя опрашивает файл и шлёт cloudPbxWorkerRun', shared.includes('d.featureFlags.cloudPbxRelayWorker') && shared.includes("action: 'cloudPbxWorkerRun'"));
check('shared: движок только в окне (не в service worker)', shared.includes("typeof window !== 'undefined' && typeof document !== 'undefined'"));
check('фон: пересылает файловые операции в ТТМ и менеджер', bg.includes('async function cpxRelayOp') && bg.includes("action: 'cpxFileOp'") && bg.includes('managerp1.cloudpbx.rt.ru/*'));
check('фон: обработчик cloudPbxWorkerRun (проверка от исполнителя)', bg.includes("request.action === 'cloudPbxWorkerRun'"));
check('настройки ТТМ: создать/открыть существующий + разрешение', content.includes('cf-cloudpbx-file-new') && content.includes('cf-cloudpbx-file-open') && content.includes('showOpenFilePicker') && content.includes('cf-cloudpbx-file-perm'));
check('создание файла не затирает данные (нет начальной записи)', content.includes('пустой новый файл заполнится сам при первой операции'));
check('shared: пустой файл создаётся, битый JSON не затирается', shared.includes('новый пустой файл — создаём структуру сами') && shared.includes('файл в момент чужой записи — пропускаем такт'));
// v2.60.7: панель релея на странице менеджера + защита «Вход» от моргания
check('менеджер: панель настройки релея (файл + исполнитель) без ТТМ', cpbx.includes('ttm-cpx-relay-panel') && cpbx.includes('ttm-cpx-worker') && cpbx.includes('showOpenFilePicker'));
check('менеджер: «Вход» не чаще раза в 5 с (защита от моргания)', cpbx.includes("sessionStorage.getItem('ttmCpxEntryAt')") && cpbx.includes('Date.now() - last > 5000'));
check('менеджер: «Вход» через requestSubmit без двойной отправки', cpbx.includes('form.requestSubmit(entry)') && !/entry\.click\(\);\s*const form = entry\.closest/.test(cpbx));
// v2.60.8: страница ЛОГИНА (login_form + password) — не жать пустую форму, просить вход вручную
check('shared: распознавание страницы логина', shared.includes('function cloudPbxIsLoginPage') && shared.includes('input[type="password"]'));
check('менеджер: на странице логина не жмёт «Вход», просит войти вручную', cpbx.includes('cloudPbxIsLoginPage(document)') && cpbx.includes('войди вручную, проверка продолжится сама'));
check('фон: страницу логина не отправляет (нужен логин менеджера)', bg.includes('cloudPbxIsLoginPage(doc)') && bg.includes('нужен логин менеджера'));
{
  const loginHtml = fs.readFileSync(path.join(__dirname, 'reference', 'CloudPBX', 'admin_login.htm'), 'utf8');
  check('реальный снимок: форма login_form с паролем и кнопкой Вход', loginHtml.includes('id="login_form"') && loginHtml.includes('type="password"') && loginHtml.includes('id="btn" value="Вход"'));
}
check('shared: перед записью перечитывается свежее состояние файла', shared.includes('const fresh = await cpxRead();') && shared.includes('cloudPbxRelayStateOp(fresh, op'));
{
  const now = 1000000;
  let s = { checks: {}, workers: {} };
  let r = cloudPbxRelayStateOp(s, 'check', { number: '4950000001', target: 'Edge' }, now);
  check('файл-релей: check создаёт.pending и требует записи', r.out.ok === true && r.dirty === true && s.checks['4950000001'].status === 'pending');
  r = cloudPbxRelayStateOp(s, 'pending', { worker: 'Edge' }, now);
  check('файл-релей: адресная проверка видна Edge', r.out.checks.some(c => c.number === '4950000001'));
  r = cloudPbxRelayStateOp(s, 'pending', { worker: 'Chrome' }, now);
  check('файл-релей: Chrome адресную проверку не видит', !r.out.checks.some(c => c.number === '4950000001'));
  check('файл-релей: heartbeat исполнителя пишется', s.workers['Edge'] && s.workers['Chrome']);
  r = cloudPbxRelayStateOp(s, 'workers', {}, now);
  check('файл-релей: workers онлайн', r.out.workers.some(w => w.name === 'Edge' && w.online));
  r = cloudPbxRelayStateOp(s, 'result-post', { number: '4950000001', found: true, domain: 'vats.demo.rt.ru', manager: 'm1', worker: 'Edge' }, now);
  check('файл-релей: result-post закрывает проверку', r.dirty === true && s.checks['4950000001'].status === 'done');
  r = cloudPbxRelayStateOp(s, 'result-get', { number: '4950000001' }, now);
  check('файл-релей: result-get отдаёт вердикт', r.out.status === 'done' && r.out.result.found === true && r.out.result.worker === 'Edge');
  r = cloudPbxRelayStateOp(s, 'pending', { worker: 'Edge' }, now);
  check('файл-релей: выполненная проверка не в pending', !r.out.checks.some(c => c.number === '4950000001'));
  s.checks['old'] = { number: 'old', at: now - 700000, status: 'pending' };
  cloudPbxRelayStateOp(s, 'workers', {}, now);
  check('файл-релей: TTL чистит старые проверки', !s.checks['old']);
}
check('фон: кэш 7 дней и вердикт в cloudPbxLast', bg.includes('cloudPbxCacheFresh(hit, Date.now())') && bg.includes('cloudPbxLast'));
check('shared: точное поле боевого менеджера domain_extnum', shared.includes("getElementById('domain_extnum')") && shared.includes('input[name="domain_extnum"]'));
// v2.60.16: менеджер показывает полную таблицу доменов ДО фильтра — раньше любая её
// строка считалась «ВАТС» для любого номера. Снимок выдачи до «Найти» + следы фильтра
check('shared: снимок выдачи cloudPbxResultsSignature', shared.includes('function cloudPbxResultsSignature'));
check('cloudpbx: снимок до «Найти» сохраняется в pending (baseline+nav)', cpbx.includes('const baseline = cloudPbxResultsSignature(document)') && cpbx.includes('baseline, nav: performance.timeOrigin'));
check('cloudpbx: выдача принимается только с доказательством фильтрации', cpbx.includes('filteredGate(p, baseline)') && cpbx.includes('filteredGate(p, p.baseline'));
check('cloudpbx: эхо фильтра/номер в URL — только на перезагруженной странице', cpbx.includes('performance.timeOrigin !== (p.nav || 0)'));
check('фон: полная таблица без следов фильтра — не ВАТС', bg.includes('фильтр не применился — полная таблица'));
{
  vm.runInThisContext(extract(shared, 'cloudPbxResultsSignature'));
  const mkDoc = (rows, marker) => ({
    body: { textContent: marker ? 'Нет данных' : '' },
    querySelectorAll: (sel) => sel === 'table' ? [{
      querySelector: () => ({ textContent: 'Домен Адм. статус' }),
      querySelectorAll: () => rows.map(r => ({ textContent: r }))
    }] : []
  });
  const full = mkDoc(['Домен Статус', 'a.rt.ru Активен', 'b.rt.ru Активен'], false);
  const filtered = mkDoc(['Домен Статус', 'a.rt.ru Активен'], false);
  const empty = mkDoc(['Домен Статус'], true);
  check('снимок: полная и фильтрованная таблица различаются', cloudPbxResultsSignature(full) !== cloudPbxResultsSignature(filtered));
  check('снимок: пустая выдача с маркером отличается от полной', cloudPbxResultsSignature(empty) !== cloudPbxResultsSignature(full));
  check('снимок: одинаковая выдача — одинаковый снимок', cloudPbxResultsSignature(full) === cloudPbxResultsSignature(mkDoc(['Домен Статус', 'a.rt.ru Активен', 'b.rt.ru Активен'], false)));
}

// cloudpbx.js: стадии fill/read, автопоиск, ответ фону
check('cloudpbx: стадия fill вписывает номер и жмёт «Найти»', cpbx.includes("p.stage === 'fill'") && cpbx.includes('f.submit.click()'));
check('cloudpbx: стадия read переживает postback', cpbx.includes("p.stage === 'read'"));
check('cloudpbx: номер через native setter + input/change', cpbx.includes('HTMLInputElement.prototype') && cpbx.includes("new Event('input', { bubbles: true })"));
check('cloudpbx: ответ фону cloudPbxTabResult', cpbx.includes("action: 'cloudPbxTabResult'"));
check('cloudpbx: своя запись в карте pending по origin', cpbx.includes('(d[PENDING] || {})[location.origin]'));
check('cloudpbx: обновляет только свою запись карты (параллельные вкладки)', cpbx.includes('[location.origin]: { ...p, stage:'));
check('cloudpbx: без формы фильтра и без «Вход» инертен', /stage === 'fill'\) \{[\s\S]{0,1400}return; \/\/ форма ещё не прогрузилась/.test(cpbx));
// v2.60.3: промежуточная страница «Вход» (input#btn) проходится автоматически
check('shared: хелпер кнопки «Вход»', shared.includes('function cloudPbxEntryButton'));
check('фон: страница «Вход» отправляется и читается следующая', bg.includes('const entry = cloudPbxEntryButton(doc)') && bg.includes("if (entry.name) ed.append(entry.name, entry.value || 'Вход')"));
check('cloudpbx: «Вход» жмётся один раз за загрузку страницы', cpbx.includes('cloudPbxEntryButton(document)') && cpbx.includes('entry.click()') && cpbx.includes('entryClicked'));
check('стенд: страница «Вход» с input#btn и сценарий через неё', stand.includes('id="btn" value="Вход"') && stand.includes('check-entry'));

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

// Функциональный прогон релея: поднимаем скрипт на свободном порту и гоняем полный цикл
(async () => {
  const { spawn } = require('child_process');
  const port = 8799;
  const base = 'http://127.0.0.1:' + port;
  const proc = spawn('python3', [path.join(__dirname, '..', 'cloudpbx-relay.py'), String(port)], { stdio: 'ignore' });
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  try {
    let up = false;
    for (let i = 0; i < 40 && !up; i++) { await sleep(150); try { const r = await fetch(base + '/pending'); up = r.ok; } catch (e) {} }
    check('релей поднимается и отвечает', up);
    if (up) {
      const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
      const c = await post('/check', { number: '4935143366' });
      check('релей: POST /check принимает номер', c.ok === true);
      const p = await fetch(base + '/pending').then(r => r.json());
      check('релей: GET /pending отдаёт проверку исполнителю', Array.isArray(p.checks) && p.checks.some(x => x.number === '4935143366'));
      const r1 = await fetch(base + '/result?number=4935143366').then(r => r.json());
      check('релей: до ответа статус pending', r1.status === 'pending');
      await post('/result', { number: '4935143366', found: true, domain: 'vats.demo.rt.ru', manager: 'managerp1.cloudpbx.rt.ru' });
      const r2 = await fetch(base + '/result?number=4935143366').then(r => r.json());
      check('релей: результат возвращается основному браузеру', r2.status === 'done' && r2.result && r2.result.found === true && r2.result.domain === 'vats.demo.rt.ru');
      const p2 = await fetch(base + '/pending').then(r => r.json());
      check('релей: выполненная проверка больше не в pending', !p2.checks.some(x => x.number === '4935143366'));
      const cors = await fetch(base + '/pending', { method: 'OPTIONS' });
      check('релей: CORS-заголовки для расширения', cors.headers.get('access-control-allow-origin') === '*');
      // адресность и отслеживание браузеров
      await post('/check', { number: '4950000001', target: 'Edge' });
      await post('/check', { number: '4950000002' });
      const pEdge = await fetch(base + '/pending?worker=Edge').then(r => r.json());
      const pChrome = await fetch(base + '/pending?worker=Chrome').then(r => r.json());
      check('релей: адресная проверка видна только своему браузеру', pEdge.checks.some(x => x.number === '4950000001') && !pChrome.checks.some(x => x.number === '4950000001'));
      check('релей: проверка «авто» доступна любому браузеру', pChrome.checks.some(x => x.number === '4950000002'));
      const ws = await fetch(base + '/workers').then(r => r.json());
      check('релей: отслеживает подключённые браузеры (heartbeat)', ws.workers.some(w => w.name === 'Edge' && w.online) && ws.workers.some(w => w.name === 'Chrome' && w.online));
    }
  } catch (e) {
    check('релей: функциональный прогон без ошибок (' + e.message + ')', false);
  } finally {
    proc.kill();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();