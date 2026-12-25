// Регрессия v2.36.0: после привязки аварии («Связать СИ») расширение открывает CEP
// (#/alarm/search) и ищет аварию по номеру и подписи (префиксы), дописывая теги из
// настроек (формат боевого CEP «ПРМОН-586372, TG:534585»). Проверка по исходнику.
// Запуск: node test/cep-search.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const ser = fs.readFileSync(path.join(__dirname, '..', 'ser.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'ser-test.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// ТТМ: флаг, настройки, запуск из макроса
check('флаг cepAutoSearch в DEFAULT_FEATURE_FLAGS', /cepAutoSearch:\s*true/.test(src));
check('тумблер cepAutoSearch в настройках', src.includes("{ key: 'cepAutoSearch'"));
check('блок настроек CEP (ttm-sp-cep)', src.includes('id="ttm-sp-cep"') && src.includes('function ttmRenderCepSettings'));
check('настройки: URL и поле-теги префиксов', src.includes('ttm-cep-url') && src.includes('id="ttm-cep-prefixes"'));
check('настройки сохраняются в storage (cepSearchUrl/cepPrefixes)', src.includes('cepSearchUrl:') && src.includes('cepPrefixes:'));
check('теги CEP — одно поле-теги как ИНН/ЛС (чипы-префиксы, свой префикс вводом)', src.includes("ttmMountIdTags(document.getElementById('ttm-cep-prefixes')") && src.includes('emptyValue: true'));
check('префиксы по умолчанию: TG:, ПРМОН-, ГП_СПД-', src.includes("cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-'") && bg.includes("cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-'") && ser.includes("cepPrefixes: 'TG:, ПРМОН-, ГП_СПД-'"));
check('новый тип префикса пересобирает блок настроек', src.includes('ttmRenderCepSettings(container);'));
check('макрос привязки шлёт cepSearchFromTtm с номером аварии', src.includes("action: 'cepSearchFromTtm', acc, tt"));
check('без номера аварии CEP не открывается (предупреждение)', src.includes('Номер аварии не определился'));
check('номер аварии читается из значения селекта, не из плейсхолдера', src.includes('.mat-select-value-text, .mat-mdc-select-value-text') && src.includes("if (acc && !/\\d/.test(acc)) acc = ''"));

// Фон: открывает CEP, кладёт задание для ser.js
const bgStart = bg.indexOf("request.action === 'cepSearchFromTtm'");
const bgBody = bg.slice(bgStart, bg.indexOf("request.action === 'termDone'"));
check('фон обрабатывает cepSearchFromTtm', bgStart !== -1);
check('фон кладёт pendingCepSearch (номер, теги, префиксы)', bgBody.includes('pendingCepSearch:') && bgBody.includes('prefixes: cfg.cepPrefixes'));
check('фон берёт TG-номер звонка (tg) и префиксы из настроек', bgBody.includes('request.callTags') && bgBody.includes('tg, prefixes: cfg.cepPrefixes'));
check('фон кладёт номера ПРМОН звонка (numbers)', bgBody.includes('request.callNumbers') && bgBody.includes('numbers, at: Date.now()'));
check('макрос шлёт TG/ПРМОН звонка (callTags/callNumbers)', src.includes('callTags: cepIds.tags, callNumbers: cepIds.numbers') && src.includes('ttmCepFromIdTags(idText)'));
check('ser.js пробует номера ПРМОН/ГП_СПД отдельными вариантами', ser.includes('cepQueries(p.acc, p.tg, p.prefixes, p.numbers)') && ser.includes('extraNumbers'));
check('фон открывает вкладку CEP', bgBody.includes('chrome.tabs.create({ url })'));
check('URL по умолчанию: боевой CEP #/alarm/search', bgBody.includes('https://10.144.198.132/cep/prod/#/alarm/search'));
check('на стенде (localhost) URL по умолчанию — сер-стенд', bgBody.includes('http://localhost:8765/ser-test.html#/alarm/search'));
check('пользовательский URL из настроек важнее дефолта', bgBody.includes("(cfg.cepSearchUrl || '').trim()"));

// ser.js: автопоиск на странице CEP
check('ser.js определяет страницу поиска CEP (#/alarm/search + плейсхолдер ПРМОН)', ser.includes('/\\/alarm\\/search/.test(location.hash)') && ser.includes('input[placeholder*="ПРМОН"]'));
check('ser.js подхватывает pendingCepSearch и удаляет его', ser.includes('pendingCepSearch: null') && ser.includes("chrome.storage.local.remove('pendingCepSearch')"));
check('задание протухает через 3 минуты', ser.includes('3 * 60 * 1000'));
check('варианты: просто номер, затем префиксы подписи', ser.includes("const prefs = [''].concat"));
check('тег стоит ПЕРЕД номером («TG:534585, ПРМОН-62436486»)', ser.includes("tag + ', ' + v"));
check('TG: не считается префиксом подписи', ser.includes("p.toUpperCase() !== 'TG:'"));
check('поиск запускается Enter + кнопка «Искать»', ser.includes("key: 'Enter'") && ser.includes('button[title="Искать"]'));
check('переход на вторую вкладку («По номеру Trouble Ticket\'а»)', ser.includes('cepSwitchToNumberTab') && /по номеру trouble ticket/i.test(ser));
check('запас: вкладка «по номеру» или просто вторая по порядку', ser.includes("tabs.find(t => /по номеру/i.test") && ser.includes('tabs[1]'));
check('после переключения ждёт поле номера (плейсхолдер ПРМОН/TG:), не поле ID', ser.includes('/ПРМОН|TG:/.test(input.placeholder'));
check('успех — только реальные пункты выдачи', ser.includes('cepFoundItems().length'));
check('«Загружаю информацию по событию» — загрузка, а не успех', !/Загружаю информацию по событию\/i\.test\(text\)\) return true/.test(ser));
check('выдача ищется под «Вот что удалось найти», не любые MuiList страницы', ser.includes('Вот что удалось найти') && ser.includes('childElementCount === 0'));
check('отказ: «Ничего не найдено» (старое сообщение не считается)', ser.includes('sawEmpty'));
check('ручная кнопка «🔎 Найти аварию (ТТМ)» на странице CEP', ser.includes('ttm-cep-fab') && ser.includes('🔎 Найти аварию (ТТМ)'));
check('ser.js внедряется и на localhost (стенд)', (manifest.content_scripts.find(c => (c.js || []).includes('ser.js')).matches || []).includes('http://localhost/*'));

// Стенд: мок страницы поиска аварии
check('стенд: роут #/alarm/search', stand.includes("#\\/alarm\\/search") && stand.includes("view:'alarm'"));
check('стенд: плейсхолдер как в боевом CEP (ПРМОН-586372, TG:534585)', stand.includes('например ПРМОН-586372, TG:534585'));
check('стенд: «Вот что удалось найти» + «Ничего не найдено»', stand.includes('Вот что удалось найти') && stand.includes('Ничего не найдено'));
check('стенд: «Загружаю информацию по событию» при поиске', stand.includes('Загружаю информацию по событию'));
check('стенд: две вкладки поиска, открывается на первой (По ID в CEP)', stand.includes('data-atab="id"') && stand.includes('data-atab="tt"') && stand.includes("let alarmTab='id'"));
check('стенд: поле ПРМОН и «Внешняя система» только на второй вкладке', stand.includes("if(alarmTab==='id')") && stand.includes('placeholder="например ПРМОН-586372, TG:534585"'));
check('стенд: поиск матчит номер и подпись (ПРМОН- снимается)', stand.includes('alarmNorm') && stand.includes("replace(/^прмон-/,'')"));

// Функциональный прогон: TG/ПРМОН звонка → варианты запроса CEP
const vm = require('vm');
const idBlock = shared.slice(shared.indexOf('const TTM_ID_TYPES'), shared.indexOf('function ttmFormatIdTags'));
const innValid = shared.match(/function ttmInnValid\([\s\S]*?\n}/)[0];
const cepFn = shared.match(/function ttmCepFromIdTags\([\s\S]*?\n}/)[0];
vm.runInThisContext([innValid, idBlock, cepFn].join('\n\n'));
const queriesFn = new Function(ser.slice(ser.indexOf('function cepQueries'), ser.indexOf('async function runCepAutoSearch')) + '\nreturn cepQueries;')();

const ids = ttmCepFromIdTags('ИНН 7707083893; TG:534585; ПРМОН-67924920');
check('ttmCepFromIdTags: TG тегом', JSON.stringify(ids.tags) === JSON.stringify(['TG:534585']));
check('ttmCepFromIdTags: ПРМОН номером', JSON.stringify(ids.numbers) === JSON.stringify(['67924920']));
check('ttmCepFromIdTags: пусто без тегов', ttmCepFromIdTags('ИНН 7707083893').tags.length === 0 && ttmCepFromIdTags('ИНН 7707083893').numbers.length === 0);

const q = queriesFn('62436486', 'TG:534585', 'ПРМОН-', ['67924920']);
check('тег перед номером: сначала голый TG, потом TG + номер', q[0] === 'TG:534585' && q[1] === 'TG:534585, 62436486' && q[2] === 'TG:534585, ПРМОН-62436486');
check('варианты: номер ПРМОН звонка тоже пробуется', q.includes('TG:534585, 67924920') && q.includes('TG:534585, ПРМОН-67924920'));
check('без TG — только номер аварии с префиксами', queriesFn('62436486', '', 'ПРМОН-', []).join('|') === '62436486|ПРМОН-62436486');
check('дубли не плодятся (ПРМОН = номер аварии)', queriesFn('67924920', '', 'ПРМОН-', ['67924920']).length === 2);
check('ГП_СПД из звонка — тоже вариант поиска', JSON.stringify(ttmCepFromIdTags('ГП_СПД-9812246').numbers) === JSON.stringify(['9812246']));
const q2 = queriesFn('62436486', 'TG:534585, РСПД', 'ПРМОН-, ГП_СПД-', []);
check('TG только формата TG:номер — мусор отброшен', q2.length === 3 && q2.every(x => !x.includes('TG:')));
check('префикс ГП_СПД- пробуется наравне с ПРМОН-', q2.includes('ГП_СПД-62436486') && q2.includes('ПРМОН-62436486'));
const q3 = queriesFn('62436486', 'TG:534585', 'TG:, ПРМОН-, ГП_СПД-', []);
check('TG: в настройках не дублируется как префикс подписи', q3.length === 4 && !q3.includes('TG:62436486'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
