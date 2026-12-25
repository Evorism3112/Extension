// Регрессия v2.45.0/v2.49.0/v2.49.1: кнопка «🔍 Услуга по адресу» в звонке открывает создание ТТ
// и ищет услугу как поиск по CMS: «Искать по: Адрес услуги/проекта» → поле поиска → «Найти».
// Адрес нормализуется в «город улица дом» — без запятых, без типа улицы (шоссе/ул.),
// без корпуса/строения и квартиры, ё→е.
// Проверка по исходнику + функциональный прогон нормализации. Запуск: node test/address-service-search.test.js
const fs = require('fs');
const path = require('path');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Функциональный прогон нормализации (хелперы и словари живут в shared.js — общие с окном)
const cityDict = shared.slice(shared.indexOf('const CITY_TO_REGION'), shared.indexOf('function callsFindRegionByCity'));
const regionDict = shared.slice(shared.indexOf('const REGION_TO_MRF_CODE'), shared.indexOf('// Полная подпись по коду'));
const fnSrc = shared.slice(shared.indexOf('function callsNormalizeAddressForSearch'), shared.indexOf('const TTM_CHANGELOG'));
let norm = null;
try { norm = new Function(cityDict + '\n' + regionDict + '\n' + fnSrc + '\nreturn callsNormalizeAddressForSearch;')(); } catch (e) { console.log('ошибка извлечения:', e.message); }
check('нормализация извлекается', !!norm);
if (norm) {
  const cases = [
    ['Москва, Щёлковское шоссе, 87к1', 'Москва Щелковское 87'],
    ['Москва щёлковское шосе 87', 'Москва щелковское 87'],
    ['г. Москва, ул. Тверская, д. 12 к2', 'Москва Тверская 12'],
    ['Санкт-Петербург, Невский проспект, 28 стр1', 'Санкт-Петербург Невский 28'],
    ['Москва, Щёлковское шоссе, 87к1с2', 'Москва Щелковское 87'],
    ['Москва, Тверская, 12 кв 5', 'Москва Тверская 12'],
    ['', ''],
    // оставляем только город+улица+дом — регион/область перед городом убираем
    ['Бурятия, Заиграево, ул. Серова, 24', 'Заиграево Серова 24'],
    ['Московская область, Подольск, ул. Ленина, 5', 'Подольск Ленина 5'],
    ['Республика Бурятия, Улан-Удэ, ул. Ленина, 10', 'Улан-Удэ Ленина 10'],
    ['Свердловская область, Екатеринбург, ул. Малышева, 3', 'Екатеринбург Малышева 3'],
    // v2.49.1: порядок частей любой — всегда собираем «город улица дом»
    ['87к1, Щёлковское шоссе, Москва', 'Москва Щелковское 87'],
    ['д. 12, ул. Тверская, г. Москва', 'Москва Тверская 12'],
    ['ул. Серова, 24, Заиграево', 'Заиграево Серова 24'],
    ['24, Серова, Заиграево, Бурятия', 'Заиграево Серова 24'],
    ['12 Ленина Подольск', 'Подольск Ленина 12'],
    ['дом 5 улица Ленина город Подольск', 'Подольск Ленина 5'],
    ['5 Ленина Городок', 'Городок Ленина 5'],
    ['Городок Ленина 5', 'Городок Ленина 5'],
    ['Аксайский район, г. Аксай, ул. Объездная, 9', 'Аксай Объездная 9'],
    // буква дома отдельно не уезжает в улицу: «дом 5 а» → «5а», а не «а 5»
    ['г. Москва, ул. Тверская, д. 5 а', 'Москва Тверская 5а'],
    ['дом 5 а улица Ленина город Подольск', 'Подольск Ленина 5а'],
    ['5а Ленина Подольск', 'Подольск Ленина 5а'],
    // дробь дома не разъезжается: «4/1» и «1 / 4» остаются домом в конце
    ['Москва, Тверская, 4/1', 'Москва Тверская 4/1'],
    ['Москва, Тверская, 1 / 4', 'Москва Тверская 1/4'],
    ['4/1 Серова Заиграево', 'Заиграево Серова 4/1']
  ];
  for (const [inp, exp] of cases) {
    check('нормализация: ' + JSON.stringify(inp) + ' → ' + JSON.stringify(exp), norm(inp) === exp);
  }
}

// Кнопки и обработчик
check('кнопка 🔍 у трёх полей адреса', content.includes('cf-addr-service" data-addr="cf-address"') && content.includes('cf-addr-service" data-addr="cf-address2"') && content.includes('cf-addr-service" data-addr="cf-address3"'));
check('клик кладёт pendingAddressSearch с нормализованным адресом', content.includes('pendingAddressSearch: { address: addr, at: Date.now() }') && content.includes('callsNormalizeAddressForSearch(raw)'));
check('клик открывает создание ТТ', content.includes("openTicketTab(origin + '/#/tickets/createticket')"));
check('пустой адрес — предупреждение, не открывает', content.includes("if (!raw) { callsShowStatus('Сначала впиши адрес', 'warn'); return; }"));

// Watcher на странице создания ТТ — тот же поиск, что по CMS (шаг 1, а не поле «Адрес» шага 2)
const watcherSrc = content.slice(content.indexOf('// ============ Отложенное заполнение адреса из звонка'), content.indexOf('// ============ «Причина обращения»'));
check('watcher найден в исходнике', watcherSrc.length > 0);
check('watcher только на createticket', watcherSrc.includes('#\\/tickets\\/createticket/.test(location.hash)'));
check('задание протухает через минуту', watcherSrc.includes('> 60000'));
check('после подхвата задание удаляется', watcherSrc.includes("chrome.storage.local.remove('pendingAddressSearch')"));
check('watcher выбирает «Адрес услуги/проекта» в «Искать по»', watcherSrc.includes("ttmSelectMatOption(TTM_SEL_CMS_ATTR, { match: ['Адрес услуги/проекта', 'Адрес услуги', 'Адрес']"));
check('watcher ждёт и заполняет поле поиска шага 1 (как CMS)', watcherSrc.includes('TTM_SEL_CMS_INPUT') && watcherSrc.includes('ttmMacroFillControl(field, address)'));
check('watcher нажимает «Найти»', watcherSrc.includes('TTM_SEL_CMS_BTN') && watcherSrc.includes('btn.click();'));
check('watcher запускается по hashchange и при загрузке', watcherSrc.includes("window.addEventListener('hashchange', () => checkPendingAddressSearch())") && watcherSrc.includes('checkPendingAddressSearch();'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);