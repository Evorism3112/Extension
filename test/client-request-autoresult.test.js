// Регрессия v2.40.0: при открытии задания «Запрос клиента» расширение сразу выбирает
// «Результат» = «Завершить задание» — по клику оператора, без постоянного опроса DOM.
// Проверка по исходнику, без зависимостей. Запуск: node test/client-request-autoresult.test.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');

let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else failed++; console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name); };

// Флаг и пункт настроек
check('флаг clientRequestAutoResult включён по умолчанию', src.includes('clientRequestAutoResult: true'));
check('тумблер в настройках', src.includes("{ key: 'clientRequestAutoResult'"));

// Обработчик клика и функция автовыбора
const start = src.indexOf('// «Запрос клиента»: при открытии задания');
const end = src.indexOf('// Положить файлы в input[type=file]');
const block = src.slice(start, end);
check('блок автовыбора существует', start !== -1 && end > start);
check('только доверенный клик + флаг + сайт ТТМ', block.includes('e.isTrusted') && block.includes('FEATURE_FLAGS.clientRequestAutoResult') && block.includes('isTtmSite()'));
check('клик запускает разовую проверку с задержкой (debounce)', block.includes('clearTimeout(ttmCrAutoResultTimer)') && block.includes('setTimeout'));
check('нет постоянного опроса: ни MutationObserver, ни setInterval', !/MutationObserver|setInterval/.test(block));
check('клики по своим панелям и оверлеям сайта игнорируются', block.includes('TTM_OWN_UI_SEL') && block.includes('.cdk-overlay-container'));
check('карточка узнаётся по типу «Запрос клиента»', block.includes('-header-type-name') && block.includes('/запрос клиента/i'));
check('обработанная карточка помечается и не трогается повторно', block.includes('dataset.ttmCrResultDone'));
check('уже выбранный результат не перезаписывается', block.includes('.mat-select-value-text, .mat-mdc-select-value-text'));
check('открытый оператором список не перехватывается', block.includes("aria-expanded") && block.includes("'true'"));
check('выбирается «Завершить задание» общим механизмом селектов', block.includes("ttmSelectMatOption(sel, { match: ['Завершить задание'], search: 'Завершить задание'"));
check('пока макрос «Обращение клиента» ведёт карточку — автовыбор молчит', block.includes('ttmMacroClientRequestBusy'));
check('ожидание формы разовое и ограниченное (4 с)', block.includes('}, 4000);'));

// «Вход» → «Запрос клиента» тоже выбирает результат явно (сайт больше не подставляет сам)
const eStart = src.indexOf('async function callsEntryToClientRequest');
const eEnd = src.indexOf('\nfunction callsFind()', eStart);
const eBody = src.slice(eStart, eEnd);
check('«Вход» передаёт resultOption «Завершить задание»', eBody.includes("resultOption: 'Завершить задание'") && eBody.includes("resultSearchText: 'Завершить задание'"));
check('старый resultOption: null в «Входе» убран', !eBody.includes('resultOption: null'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);