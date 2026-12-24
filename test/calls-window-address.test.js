// Регрессия v2.47.0: отдельное окно calls.html получило адресные функции как в панели —
// регион/МРФ под каждым адресом, 🗺 Яндекс.Карты, исправление опечаток (Яндекс suggest-geo),
// 🔍 «Услуга по адресу». Чистые хелперы (словари, нормализация) перенесены в shared.js — общие.
// Проверка по исходнику. Запуск: node test/calls-window-address.test.js
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'calls.html'), 'utf8');
const calls = fs.readFileSync(path.join(__dirname, '..', 'calls.js'), 'utf8');
const shared = fs.readFileSync(path.join(__dirname, '..', 'shared.js'), 'utf8');
const content = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Хелперы — в shared.js (общие для панели и окна), в content.js больше не объявляются
check('словари городов/регионов в shared.js', shared.includes('const CITY_TO_REGION') && shared.includes('const REGION_TO_MRF_CODE'));
check('нормализация адреса в shared.js', shared.includes('function callsNormalizeAddressForSearch'));
check('в content.js нет повторного объявления словарей (не будет конфликта)', !content.includes('const CITY_TO_REGION') && !content.includes('const REGION_TO_MRF_CODE'));

// Разметка окна: кнопки и подсказки у трёх адресов
check('окно: 🗺 и 🔍 у трёх адресов', html.includes('class="addr-map" data-addr="f-address"') && html.includes('class="addr-service" data-addr="f-address2"') && html.includes('class="addr-service" data-addr="f-address3"'));
check('окно: подсказки региона под тремя адресами', html.includes('id="f-region-hint"') && html.includes('id="f-region-hint2"') && html.includes('id="f-region-hint3"'));
check('окно: контейнеры исправлений опечаток', html.includes('id="f-addr-suggest1"') && html.includes('id="f-addr-suggest2"') && html.includes('id="f-addr-suggest3"'));

// Логика окна
check('окно: регион навешан на 3 поля', calls.includes("wireAddressRegion('f-address', 'f-region-hint')") && calls.includes("wireAddressRegion('f-address3', 'f-region-hint3')"));
check('окно: исправления навешаны на 3 поля', calls.includes("wireAddressSuggest('f-address', 'f-addr-suggest1')") && calls.includes("wireAddressSuggest('f-address3', 'f-addr-suggest3')"));
check('окно: 🗺 открывает Яндекс.Карты', calls.includes("window.open('https://yandex.ru/maps/?text='"));
check('окно: 🔍 кладёт pendingAddressSearch и открывает создание ТТ', calls.includes('pendingAddressSearch: { address: addr, at: Date.now() }') && calls.includes("openTicketTab('https://www.ttm.rt.ru/#/tickets/createticket')"));
check('окно: 🔍 нормализует адрес общим хелпером', calls.includes('callsNormalizeAddressForSearch(raw)'));
check('окно: уважает флаг regionLookup', calls.includes('regionLookupOn') && calls.includes('d.featureFlags.regionLookup === false'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);