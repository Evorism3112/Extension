// Регрессия v2.45.0: кнопка «🔍 Услуга по адресу» в звонке открывает создание ТТ и вписывает
// адрес в поле «Адрес» (order-address-input) в формате «город улица дом» — без запятых,
// без типа улицы (шоссе/ул.), без корпуса/строения и квартиры, ё→е.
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
    ['Свердловская область, Екатеринбург, ул. Малышева, 3', 'Екатеринбург Малышева 3']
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

// Watcher на странице создания ТТ
check('watcher заполняет order-address-input проверенным способом', content.includes("ttmFillFormInputVerified('order-address-input', p.address)"));
check('watcher только на createticket', content.includes("if (!/createticket/i.test(location.hash || location.href)) return;"));
check('задание протухает через 3 минуты', content.includes('3 * 60 * 1000'));
check('после заполнения задание удаляется', content.includes("chrome.storage.local.remove('pendingAddressSearch')"));
check('watcher запускается по hashchange и при загрузке', content.includes("window.addEventListener('hashchange', () => checkPendingAddressSearch())") && content.includes('checkPendingAddressSearch();'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);