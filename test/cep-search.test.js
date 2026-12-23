// Регрессия v2.36.0: после привязки аварии («Связать СИ») расширение открывает CEP
// (#/alarm/search) и ищет аварию по номеру и подписи (префиксы), дописывая теги из
// настроек (формат боевого CEP «ПРМОН-586372, TG:534585»). Проверка по исходнику.
// Запуск: node test/cep-search.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const bg = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
const ser = fs.readFileSync(path.join(__dirname, '..', 'ser.js'), 'utf8');
const stand = fs.readFileSync(path.join(__dirname, 'ser-test.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// ТТМ: флаг, настройки, запуск из макроса
check('флаг cepAutoSearch в DEFAULT_FEATURE_FLAGS', /cepAutoSearch:\s*true/.test(src));
check('тумблер cepAutoSearch в настройках', src.includes("{ key: 'cepAutoSearch'"));
check('блок настроек CEP (ttm-sp-cep)', src.includes('id="ttm-sp-cep"') && src.includes('function ttmRenderCepSettings'));
check('настройки: URL, теги, префиксы подписи', src.includes('ttm-cep-url') && src.includes('ttm-cep-tags') && src.includes('ttm-cep-prefixes'));
check('настройки сохраняются в storage (cepSearchUrl/cepTags/cepPrefixes)', src.includes('cepSearchUrl:') && src.includes('cepTags:') && src.includes('cepPrefixes:'));
check('макрос привязки шлёт cepSearchFromTtm с номером аварии', src.includes("action: 'cepSearchFromTtm', acc, tt"));
check('без номера аварии CEP не открывается (предупреждение)', src.includes('Номер аварии не определился'));
check('номер аварии читается из значения селекта, не из плейсхолдера', src.includes('.mat-select-value-text, .mat-mdc-select-value-text') && src.includes("if (acc && !/\\d/.test(acc)) acc = ''"));

// Фон: открывает CEP, кладёт задание для ser.js
const bgStart = bg.indexOf("request.action === 'cepSearchFromTtm'");
const bgBody = bg.slice(bgStart, bg.indexOf("request.action === 'termDone'"));
check('фон обрабатывает cepSearchFromTtm', bgStart !== -1);
check('фон кладёт pendingCepSearch (номер, теги, префиксы)', bgBody.includes('pendingCepSearch:') && bgBody.includes('tags: cfg.cepTags') && bgBody.includes('prefixes: cfg.cepPrefixes'));
check('фон открывает вкладку CEP', bgBody.includes('chrome.tabs.create({ url })'));
check('URL по умолчанию: боевой CEP #/alarm/search', bgBody.includes('https://10.144.198.132/cep/prod/#/alarm/search'));
check('на стенде (localhost) URL по умолчанию — сер-стенд', bgBody.includes('http://localhost:8765/ser-test.html#/alarm/search'));
check('пользовательский URL из настроек важнее дефолта', bgBody.includes("(cfg.cepSearchUrl || '').trim()"));

// ser.js: автопоиск на странице CEP
check('ser.js определяет страницу поиска CEP (#/alarm/search + плейсхолдер ПРМОН)', ser.includes('/\\/alarm\\/search/.test(location.hash)') && ser.includes('input[placeholder*="ПРМОН"]'));
check('ser.js подхватывает pendingCepSearch и удаляет его', ser.includes('pendingCepSearch: null') && ser.includes("chrome.storage.local.remove('pendingCepSearch')"));
check('задание протухает через 3 минуты', ser.includes('3 * 60 * 1000'));
check('варианты: просто номер, затем префиксы подписи', ser.includes("const prefs = [''].concat"));
check('теги дописываются через запятую («номер, теги»)', ser.includes("v + ', ' + tagStr"));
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
